import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import * as z from "zod/v4";
import type { Category, ImportJob, MenuItem, Order, PublicMenu, StoreSettings, Table } from "@mo/shared";
import type { AppContext } from "./context.js";
import { applyRecommend, commitDraftItems } from "./menu-service.js";
import { bySort, jstDay, newId, newOrderId, nowIso, safeEqual, signToken, verifyToken } from "./util.js";

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  const json = await c.req.json().catch(() => {
    throw new HTTPException(400, { message: "JSONが不正です" });
  });
  const r = schema.safeParse(json);
  if (!r.success) throw new HTTPException(400, { message: `入力が不正です: ${r.error.issues[0]?.message ?? ""}` });
  return r.data;
}

function notFound(what: string): never {
  throw new HTTPException(404, { message: `${what}が見つかりません` });
}

const ItemInput = z.object({
  categoryId: z.string(),
  name: z.string().trim().min(1).max(100),
  price: z.number().int().min(0).max(1_000_000),
  description: z.string().max(500).default(""),
  imageKey: z.string().optional(),
  soldOut: z.boolean().default(false),
  hidden: z.boolean().default(false),
  recommended: z.boolean().default(false),
  recommendComment: z.string().max(100).optional(),
  sortOrder: z.number().int().default(0),
});

const DraftItemInput = z.object({
  name: z.string(),
  price: z.number().int().nullable(),
  description: z.string().default(""),
  categoryName: z.string().default("その他"),
});

const RecommendItemInput = z.object({
  name: z.string(),
  price: z.number().int().nullable(),
  comment: z.string().default(""),
  matchedItemId: z.string().nullable(),
});

export function createApp(ctx: AppContext) {
  const app = new Hono().basePath("/api");

  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
    console.error(err);
    return c.json({ error: "サーバーエラーが発生しました" }, 500);
  });

  // ---------- お客様向け ----------

  app.get("/menu", async (c) => {
    const [settings, cats, items] = await Promise.all([
      ctx.repo.getSettings(),
      ctx.repo.listCategories(),
      ctx.repo.listItems(),
    ]);
    const visible = items.filter((i) => !i.hidden).sort(bySort);
    const usedCats = new Set(visible.map((i) => i.categoryId));
    const menu: PublicMenu = {
      storeName: settings.storeName,
      ordersPaused: settings.ordersPaused,
      categories: cats.filter((cat) => usedCats.has(cat.id)).sort(bySort),
      items: visible,
    };
    return c.json(menu);
  });

  app.get("/tables/:id", async (c) => {
    const t = await ctx.repo.getTable(c.req.param("id"));
    if (!t) notFound("テーブル");
    return c.json(t);
  });

  app.get("/tables/:id/orders", async (c) => {
    const id = c.req.param("id");
    const orders = await ctx.repo.listOrders([jstDay(-1), jstDay()]);
    return c.json(
      orders.filter((o) => o.tableId === id && !o.paid).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    );
  });

  app.post("/orders", async (c) => {
    const input = await body(
      c,
      z.object({
        tableId: z.string(),
        lines: z.array(z.object({ itemId: z.string(), qty: z.number().int().min(1).max(99) })).min(1).max(50),
        note: z.string().max(200).default(""),
      }),
    );
    const settings = await ctx.repo.getSettings();
    if (settings.ordersPaused) throw new HTTPException(409, { message: "ただいま注文を受け付けていません" });
    const table = await ctx.repo.getTable(input.tableId);
    if (!table) notFound("テーブル");

    const lines: Order["lines"] = [];
    for (const l of input.lines) {
      const item = await ctx.repo.getItem(l.itemId);
      if (!item || item.hidden) throw new HTTPException(409, { message: "メニューが変更されました。再読み込みしてください" });
      if (item.soldOut) throw new HTTPException(409, { message: `「${item.name}」は品切れです` });
      const same = lines.find((x) => x.itemId === item.id);
      if (same) same.qty += l.qty;
      else lines.push({ itemId: item.id, name: item.name, price: item.price, qty: l.qty });
    }
    const now = nowIso();
    const order: Order = {
      id: newOrderId(),
      tableId: table.id,
      tableName: table.name,
      lines,
      note: input.note,
      total: lines.reduce((s, l) => s + l.price * l.qty, 0),
      status: "new",
      paid: false,
      createdAt: now,
      updatedAt: now,
    };
    await ctx.repo.putOrder(order);
    return c.json(order, 201);
  });

  app.get("/orders/:id", async (c) => {
    const o = await ctx.repo.getOrder(c.req.param("id"));
    if (!o) notFound("注文");
    return c.json(o);
  });

  // ---------- 管理画面 ----------

  app.post("/admin/login", async (c) => {
    const { password } = await body(c, z.object({ password: z.string() }));
    if (!safeEqual(password, ctx.adminPassword)) {
      throw new HTTPException(401, { message: "パスワードが違います" });
    }
    return c.json({ token: signToken(ctx.tokenSecret) });
  });

  app.use("/admin/*", async (c, next) => {
    if (c.req.path === "/api/admin/login") return next();
    const auth = c.req.header("authorization");
    const token = auth?.startsWith("Bearer ") ? auth.slice(7) : undefined;
    if (!verifyToken(ctx.tokenSecret, token)) throw new HTTPException(401, { message: "ログインしてください" });
    return next();
  });

  app.get("/admin/settings", async (c) => c.json(await ctx.repo.getSettings()));

  app.put("/admin/settings", async (c) => {
    const input = await body(
      c,
      z.object({
        storeName: z.string().trim().min(1).max(50),
        ordersPaused: z.boolean(),
        autoApplyRecommend: z.boolean(),
        illustrationStyleKeys: z.array(z.string()).max(3).default([]),
        illustrationStyleNote: z.string().max(200).default(""),
      }),
    );
    const s: StoreSettings = input;
    await ctx.repo.putSettings(s);
    return c.json(s);
  });

  app.get("/admin/menu", async (c) => {
    const [cats, items] = await Promise.all([ctx.repo.listCategories(), ctx.repo.listItems()]);
    return c.json({ categories: cats.sort(bySort), items: items.sort(bySort) });
  });

  // カテゴリ
  app.post("/admin/categories", async (c) => {
    const input = await body(c, z.object({ name: z.string().trim().min(1).max(50), sortOrder: z.number().int().optional() }));
    const cats = await ctx.repo.listCategories();
    const cat: Category = {
      id: newId(),
      name: input.name,
      sortOrder: input.sortOrder ?? (cats.length ? Math.max(...cats.map((x) => x.sortOrder)) + 1 : 0),
    };
    await ctx.repo.putCategory(cat);
    return c.json(cat, 201);
  });

  app.put("/admin/categories/:id", async (c) => {
    const input = await body(c, z.object({ name: z.string().trim().min(1).max(50), sortOrder: z.number().int() }));
    const cat: Category = { id: c.req.param("id"), ...input };
    await ctx.repo.putCategory(cat);
    return c.json(cat);
  });

  app.delete("/admin/categories/:id", async (c) => {
    const id = c.req.param("id");
    const items = await ctx.repo.listItems();
    if (items.some((i) => i.categoryId === id)) {
      throw new HTTPException(409, { message: "商品が残っているカテゴリは削除できません" });
    }
    await ctx.repo.deleteCategory(id);
    return c.body(null, 204);
  });

  // 商品
  app.post("/admin/items", async (c) => {
    const input = await body(c, ItemInput);
    const item: MenuItem = { id: newId(), ...input, updatedAt: nowIso() };
    await ctx.repo.putItem(item);
    return c.json(item, 201);
  });

  app.put("/admin/items/:id", async (c) => {
    const id = c.req.param("id");
    const current = await ctx.repo.getItem(id);
    if (!current) notFound("商品");
    const input = await body(c, ItemInput.partial());
    const item: MenuItem = { ...current, ...input, id, updatedAt: nowIso() };
    // 手で編集されたおすすめ自動作成品目は、通常の商品として残す
    if (current.createdByRecommend && (input.name !== undefined || input.categoryId !== undefined)) {
      item.createdByRecommend = false;
    }
    await ctx.repo.putItem(item);
    return c.json(item);
  });

  app.delete("/admin/items/:id", async (c) => {
    await ctx.repo.deleteItem(c.req.param("id"));
    return c.body(null, 204);
  });

  // 画像アップロード（ブラウザ側で縮小した data URL を受け取る）
  app.post("/admin/images", async (c) => {
    const { dataUrl } = await body(c, z.object({ dataUrl: z.string() }));
    const m = /^data:(image\/(jpeg|png|webp|gif));base64,(.+)$/.exec(dataUrl);
    if (!m) throw new HTTPException(400, { message: "画像形式が不正です（JPEG/PNG/WebP/GIF）" });
    const data = Buffer.from(m[3]!, "base64");
    if (data.length > MAX_IMAGE_BYTES) throw new HTTPException(413, { message: "画像が大きすぎます" });
    const ext = m[2] === "jpeg" ? "jpg" : m[2];
    const key = `uploads/${jstDay()}/${newId()}.${ext}`;
    await ctx.storage.put(key, data, m[1]!);
    return c.json({ key }, 201);
  });

  // 写真読み取りジョブ
  app.post("/admin/import-jobs", async (c) => {
    const input = await body(
      c,
      z.object({ type: z.enum(["menu", "recommend"]), imageKeys: z.array(z.string()).min(1).max(5) }),
    );
    const now = nowIso();
    const job: ImportJob = {
      id: newId(),
      type: input.type,
      imageKeys: input.imageKeys,
      status: "queued",
      createdAt: now,
      updatedAt: now,
      ttl: Math.floor(Date.now() / 1000) + 7 * 86400,
    };
    await ctx.repo.putJob(job);
    await ctx.dispatchJob(job.id);
    return c.json(job, 202);
  });

  // イラスト生成（写真のない商品用）
  app.post("/admin/illustration-jobs", async (c) => {
    const input = await body(
      c,
      z.object({
        name: z.string().trim().min(1).max(100),
        description: z.string().max(500).default(""),
        categoryName: z.string().max(50).default(""),
      }),
    );
    const now = nowIso();
    const job: ImportJob = {
      id: newId(),
      type: "illustration",
      imageKeys: [],
      illustrationRequest: input,
      status: "queued",
      createdAt: now,
      updatedAt: now,
      ttl: Math.floor(Date.now() / 1000) + 7 * 86400,
    };
    await ctx.repo.putJob(job);
    await ctx.dispatchJob(job.id);
    return c.json(job, 202);
  });

  app.get("/admin/import-jobs/:id", async (c) => {
    const job = await ctx.repo.getJob(c.req.param("id"));
    if (!job) notFound("ジョブ");
    return c.json(job);
  });

  app.post("/admin/menu/commit", async (c) => {
    const { items } = await body(c, z.object({ items: z.array(DraftItemInput).min(1).max(500) }));
    return c.json(await commitDraftItems(ctx, items));
  });

  app.post("/admin/recommend/apply", async (c) => {
    const { items, jobId } = await body(
      c,
      z.object({ items: z.array(RecommendItemInput).max(100), jobId: z.string().optional() }),
    );
    const result = await applyRecommend(ctx, items);
    if (jobId) {
      const job = await ctx.repo.getJob(jobId);
      if (job) await ctx.repo.putJob({ ...job, recommendItems: items, applied: true, updatedAt: nowIso() });
    }
    return c.json(result);
  });

  // 注文
  app.get("/admin/orders", async (c) => {
    const orders = await ctx.repo.listOrders([jstDay(-1), jstDay()]);
    return c.json(orders.sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
  });

  app.patch("/admin/orders/:id", async (c) => {
    const input = await body(
      c,
      z.object({ status: z.enum(["new", "cooking", "served", "cancelled"]).optional(), paid: z.boolean().optional() }),
    );
    const o = await ctx.repo.getOrder(c.req.param("id"));
    if (!o) notFound("注文");
    const updated: Order = { ...o, ...input, updatedAt: nowIso() };
    await ctx.repo.putOrder(updated);
    return c.json(updated);
  });

  // テーブル
  app.get("/admin/tables", async (c) => c.json((await ctx.repo.listTables()).sort(bySort)));

  app.post("/admin/tables", async (c) => {
    const input = await body(c, z.object({ name: z.string().trim().min(1).max(30) }));
    const tables = await ctx.repo.listTables();
    const t: Table = {
      id: newId(),
      name: input.name,
      sortOrder: tables.length ? Math.max(...tables.map((x) => x.sortOrder)) + 1 : 0,
    };
    await ctx.repo.putTable(t);
    return c.json(t, 201);
  });

  app.put("/admin/tables/:id", async (c) => {
    const input = await body(c, z.object({ name: z.string().trim().min(1).max(30), sortOrder: z.number().int() }));
    const t: Table = { id: c.req.param("id"), ...input };
    await ctx.repo.putTable(t);
    return c.json(t);
  });

  app.delete("/admin/tables/:id", async (c) => {
    await ctx.repo.deleteTable(c.req.param("id"));
    return c.body(null, 204);
  });

  /** 会計: テーブルの未会計注文をすべて会計済みにする */
  app.post("/admin/tables/:id/checkout", async (c) => {
    const id = c.req.param("id");
    const orders = await ctx.repo.listOrders([jstDay(-1), jstDay()]);
    const targets = orders.filter((o) => o.tableId === id && !o.paid && o.status !== "cancelled");
    const now = nowIso();
    for (const o of targets) await ctx.repo.putOrder({ ...o, paid: true, updatedAt: now });
    return c.json({ count: targets.length, total: targets.reduce((s, o) => s + o.total, 0) });
  });

  return app;
}
