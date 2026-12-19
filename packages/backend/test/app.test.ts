import assert from "node:assert/strict";
import { test } from "node:test";
import type { DraftItem, ImportJob, MenuItem, Order, PublicMenu, RecommendResultItem, Table } from "@mo/shared";
import { sanitizeSvg } from "../src/svg.js";
import { createApp } from "../src/app.js";
import type { AppContext } from "../src/context.js";
import { processJob } from "../src/jobs.js";
import type { MenuReader } from "../src/llm.js";
import { MemoryRepo } from "../src/repo.js";
import type { Storage } from "../src/storage.js";

class FakeStorage implements Storage {
  files = new Map<string, Buffer>();
  async put(key: string, data: Buffer) {
    this.files.set(key, data);
  }
  async get(key: string) {
    return { data: this.files.get(key)!, contentType: "image/jpeg" };
  }
}

function setup(reader: Partial<MenuReader> = {}) {
  const ctx: AppContext = {
    repo: new MemoryRepo(),
    storage: new FakeStorage(),
    reader: {
      readMenu: async () => [],
      readRecommend: async () => [],
      drawIllustration: async () => "",
      ...reader,
    },
    adminPassword: "pw",
    tokenSecret: "secret",
    dispatchJob: async (id) => processJob(ctx, id),
  };
  const app = createApp(ctx);
  let token = "";
  const call = async <T = unknown>(method: string, path: string, body?: unknown, auth = true) => {
    const res = await app.request(`/api${path}`, {
      method,
      headers: { "content-type": "application/json", ...(auth && token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, json: (text ? JSON.parse(text) : undefined) as T };
  };
  const login = async () => {
    token = (await call<{ token: string }>("POST", "/admin/login", { password: "pw" })).json.token;
  };
  return { ctx, call, login };
}

const GOOD_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="999"><defs><radialGradient id="g"><stop offset="0" stop-color="#fa0"/></radialGradient></defs><g><circle cx="200" cy="200" r="150" fill="url(#g)" stroke="#432" stroke-width="8"/><path d="M50 50 L350 350 Q200 100 50 50 Z" fill="#c33"/><rect x="10" y="10" width="40" height="40" fill="#eee"/></g></svg>';

const JPEG = `data:image/jpeg;base64,${Buffer.from("fake").toString("base64")}`;

test("管理APIは認証が必要", async () => {
  const { call } = setup();
  assert.equal((await call("GET", "/admin/menu")).status, 401);
  assert.equal((await call("POST", "/admin/login", { password: "x" })).status, 401);
});

test("写真からメニュー登録 → 注文 → 会計", async () => {
  const drafts: DraftItem[] = [
    { name: "生ビール", price: 600, description: "", categoryName: "ドリンク" },
    { name: "ねぎま", price: 180, description: "塩・タレ", categoryName: "焼き鳥" },
    { name: "時価の刺身", price: null, description: "", categoryName: "一品" },
  ];
  const { call, login } = setup({ readMenu: async () => drafts });
  await login();

  const img = await call<{ key: string }>("POST", "/admin/images", { dataUrl: JPEG });
  assert.equal(img.status, 201);
  const job = await call<ImportJob>("POST", "/admin/import-jobs", { type: "menu", imageKeys: [img.json.key] });
  assert.equal(job.status, 202);
  const done = await call<ImportJob>("GET", `/admin/import-jobs/${job.json.id}`);
  assert.equal(done.json.status, "done");
  assert.equal(done.json.draftItems?.length, 3);

  const commit = await call<{ created: number }>("POST", "/admin/menu/commit", { items: done.json.draftItems });
  assert.equal(commit.json.created, 3);

  const menu = (await call<PublicMenu>("GET", "/menu", undefined, false)).json;
  // 価格不明の品目は非表示
  assert.deepEqual(menu.items.map((i) => i.name).sort(), ["ねぎま", "生ビール"].sort());
  assert.equal(menu.categories.length, 2);

  const table = (await call<Table>("POST", "/admin/tables", { name: "カウンター1" })).json;
  const beer = menu.items.find((i) => i.name === "生ビール")!;
  const negima = menu.items.find((i) => i.name === "ねぎま")!;
  const order = await call<Order>(
    "POST",
    "/orders",
    { tableId: table.id, lines: [{ itemId: beer.id, qty: 2 }, { itemId: negima.id, qty: 3 }], note: "" },
    false,
  );
  assert.equal(order.status, 201);
  assert.equal(order.json.total, 600 * 2 + 180 * 3);

  // 品切れは注文不可
  await call("PUT", `/admin/items/${beer.id}`, { soldOut: true });
  const ng = await call("POST", "/orders", { tableId: table.id, lines: [{ itemId: beer.id, qty: 1 }] }, false);
  assert.equal(ng.status, 409);

  await call("PATCH", `/admin/orders/${order.json.id}`, { status: "served" });
  const checkout = await call<{ total: number; count: number }>("POST", `/admin/tables/${table.id}/checkout`);
  assert.deepEqual(checkout.json, { total: 1740, count: 1 });
  const left = await call<Order[]>("GET", `/tables/${table.id}/orders`, undefined, false);
  assert.equal(left.json.length, 0);
});

test("おすすめ写真で既存品目をおすすめにし、新規品目を作り、前回分を入れ替える", async () => {
  let recs: RecommendResultItem[] = [];
  const { ctx, call, login } = setup({ readRecommend: async () => recs });
  await login();
  const cat = (await call<{ id: string }>("POST", "/admin/categories", { name: "一品" })).json;
  const tamago = (
    await call<MenuItem>("POST", "/admin/items", { categoryId: cat.id, name: "だし巻き玉子", price: 480 })
  ).json;
  const kara = (await call<MenuItem>("POST", "/admin/items", { categoryId: cat.id, name: "唐揚げ", price: 550 })).json;

  recs = [
    { name: "だし巻き", price: 480, comment: "ふわふわ", matchedItemId: tamago.id },
    { name: "秋刀魚の塩焼き", price: 780, comment: "旬！", matchedItemId: null },
  ];
  const img = (await call<{ key: string }>("POST", "/admin/images", { dataUrl: JPEG })).json;
  const job = (await call<ImportJob>("POST", "/admin/import-jobs", { type: "recommend", imageKeys: [img.key] })).json;
  const done = (await call<ImportJob>("GET", `/admin/import-jobs/${job.id}`)).json;
  assert.equal(done.applied, true);

  let items = await ctx.repo.listItems();
  const rec = items.filter((i) => i.recommended).map((i) => i.name).sort();
  assert.deepEqual(rec, ["だし巻き玉子", "秋刀魚の塩焼き"].sort());
  const sanma = items.find((i) => i.name === "秋刀魚の塩焼き")!;
  assert.equal(sanma.createdByRecommend, true);
  assert.equal(sanma.price, 780);
  assert.equal(items.find((i) => i.id === tamago.id)!.recommendComment, "ふわふわ");

  // 翌日: 唐揚げだけがおすすめ
  recs = [{ name: "唐揚げ", price: null, comment: "", matchedItemId: kara.id }];
  const job2 = (await call<ImportJob>("POST", "/admin/import-jobs", { type: "recommend", imageKeys: [img.key] })).json;
  assert.equal((await call<ImportJob>("GET", `/admin/import-jobs/${job2.id}`)).json.status, "done");
  items = await ctx.repo.listItems();
  assert.deepEqual(items.filter((i) => i.recommended).map((i) => i.name), ["唐揚げ"]);
  assert.equal(items.find((i) => i.name === "秋刀魚の塩焼き"), undefined, "前回自動作成した品目は削除");
  assert.equal(items.find((i) => i.id === tamago.id)!.price, 480, "既存品目は残る");
});

test("自動反映オフのときは確認後に反映", async () => {
  const { ctx, call, login } = setup({
    readRecommend: async () => [{ name: "おでん", price: 500, comment: "", matchedItemId: null }],
  });
  await login();
  await call("PUT", "/admin/settings", { storeName: "テスト", ordersPaused: false, autoApplyRecommend: false });
  const img = (await call<{ key: string }>("POST", "/admin/images", { dataUrl: JPEG })).json;
  const job = (await call<ImportJob>("POST", "/admin/import-jobs", { type: "recommend", imageKeys: [img.key] })).json;
  const done = (await call<ImportJob>("GET", `/admin/import-jobs/${job.id}`)).json;
  assert.equal(done.applied, false);
  assert.equal((await ctx.repo.listItems()).length, 0);
  await call("POST", "/admin/recommend/apply", { items: done.recommendItems, jobId: job.id });
  assert.equal((await ctx.repo.listItems())[0]!.name, "おでん");
});

test("SVGサニタイズ: スクリプト・外部参照・イベント属性を取り除く", () => {
  const evil = GOOD_SVG.replace(
    "<g>",
    `<g onclick="alert(1)"><script>alert(1)</script><image href="https://evil.example/x.png"/><foreignObject><div>x</div></foreignObject><text>hi</text><use href="#g"/><circle cx="1" cy="1" r="1" fill="url(https://evil.example/a)" style="x:y"/>`,
  );
  const out = sanitizeSvg(`前置き\n\`\`\`svg\n${evil}\n\`\`\``);
  assert.match(out, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  for (const bad of ["script", "onclick", "image", "foreignObject", "<text", "<use", "evil.example", "style=", 'width="999"', "hi"]) {
    assert.equal(out.includes(bad), false, `${bad} が残っている`);
  }
  assert.ok(out.includes('fill="url(#g)"'), "内部参照の url(#id) は残す");
  assert.ok(out.endsWith("</svg>"));
  assert.throws(() => sanitizeSvg("<p>no svg</p>"));
  assert.throws(() => sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'));
});

test("写真のない商品のイラスト生成（画風サンプルをLLMに渡す）", async () => {
  let seen: { styles: number; note: string; name: string } | undefined;
  const { ctx, call, login } = setup({
    drawIllustration: async (req, styles, note) => {
      seen = { styles: styles.length, note, name: req.name };
      return GOOD_SVG;
    },
  });
  await login();
  const sample = (await call<{ key: string }>("POST", "/admin/images", { dataUrl: JPEG })).json;
  const saved = await call("PUT", "/admin/settings", {
    storeName: "テスト",
    ordersPaused: false,
    autoApplyRecommend: true,
    illustrationStyleKeys: [sample.key],
    illustrationStyleNote: "水彩風",
  });
  assert.equal(saved.status, 200);

  const job = (await call<ImportJob>("POST", "/admin/illustration-jobs", { name: "親子丼", description: "", categoryName: "ご飯" })).json;
  const done = (await call<ImportJob>("GET", `/admin/import-jobs/${job.id}`)).json;
  assert.equal(done.status, "done");
  assert.deepEqual(seen, { styles: 1, note: "水彩風", name: "親子丼" });
  assert.match(done.illustrationKey!, /^illustrations\/\d{8}\/\w+\.svg$/);
  const stored = await ctx.storage.get(done.illustrationKey!);
  assert.ok(stored.data.toString().startsWith("<svg"));

  // LLM が SVG でないものを返したらジョブはエラー
  ctx.reader.drawIllustration = async () => "すみません、描けません";
  const bad = (await call<ImportJob>("POST", "/admin/illustration-jobs", { name: "x" })).json;
  assert.equal((await call<ImportJob>("GET", `/admin/import-jobs/${bad.id}`)).json.status, "error");
});
