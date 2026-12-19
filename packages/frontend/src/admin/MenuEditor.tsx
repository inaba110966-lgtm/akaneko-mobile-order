import { useCallback, useEffect, useState } from "react";
import type { Category, ImportJob, MenuItem } from "@mo/shared";
import { api, imageUrl, yen } from "../api";
import { resizeImage } from "../image";
import { useToast } from "./hooks";

interface AdminMenu {
  categories: Category[];
  items: MenuItem[];
}

export function MenuEditor() {
  const [menu, setMenu] = useState<AdminMenu>();
  const [cat, setCat] = useState<string>("all");
  const [editing, setEditing] = useState<Partial<MenuItem> | null>(null);
  const { toast, toastEl } = useToast();

  const load = useCallback(async () => setMenu(await api<AdminMenu>("GET", "/admin/menu")), []);
  useEffect(() => void load(), [load]);

  if (!menu) return <div className="spinner" />;

  const items = menu.items.filter((i) => cat === "all" || (cat === "rec" ? i.recommended : i.categoryId === cat));
  const catName = (id: string) => menu.categories.find((c) => c.id === id)?.name ?? "-";

  const patch = async (item: MenuItem, p: Partial<MenuItem>) => {
    await api("PUT", `/admin/items/${item.id}`, p);
    await load();
  };

  const addCategory = async () => {
    const name = prompt("カテゴリ名");
    if (!name) return;
    await api("POST", "/admin/categories", { name });
    await load();
  };

  const editCategory = async (c: Category) => {
    const name = prompt("カテゴリ名（空にすると削除）", c.name);
    if (name === null) return;
    try {
      if (name.trim() === "") await api("DELETE", `/admin/categories/${c.id}`);
      else await api("PUT", `/admin/categories/${c.id}`, { name, sortOrder: c.sortOrder });
      await load();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  };

  const moveCategory = async (c: Category, dir: -1 | 1) => {
    const list = [...menu.categories];
    const idx = list.findIndex((x) => x.id === c.id);
    const swap = list[idx + dir];
    if (!swap) return;
    list[idx] = swap;
    list[idx + dir] = c;
    await Promise.all(list.map((x, i) => api("PUT", `/admin/categories/${x.id}`, { name: x.name, sortOrder: i })));
    await load();
  };

  return (
    <>
      <div className="a-title">
        <h1>メニュー</h1>
        <span className="spacer" />
        <button className="btn" onClick={addCategory}>
          ＋ カテゴリ
        </button>
        <button
          className="btn primary"
          disabled={menu.categories.length === 0}
          onClick={() =>
            setEditing({ categoryId: cat !== "all" && cat !== "rec" ? cat : menu.categories[0]?.id, price: 0, description: "" })
          }
        >
          ＋ 商品を追加
        </button>
      </div>
      {menu.categories.length === 0 && (
        <p className="notice">まだメニューがありません。「写真から登録」でメニュー表の写真を読み込むと一括登録できます。</p>
      )}
      <div className="cat-chips">
        <button className={`chip ${cat === "all" ? "active" : ""}`} onClick={() => setCat("all")}>
          すべて ({menu.items.length})
        </button>
        <button className={`chip ${cat === "rec" ? "active" : ""}`} onClick={() => setCat("rec")}>
          ⭐ おすすめ ({menu.items.filter((i) => i.recommended).length})
        </button>
        {menu.categories.map((c) => (
          <button
            key={c.id}
            className={`chip ${cat === c.id ? "active" : ""}`}
            onClick={() => setCat(c.id)}
            onDoubleClick={() => editCategory(c)}
            title="ダブルクリックで名前変更"
          >
            {c.name} ({menu.items.filter((i) => i.categoryId === c.id).length})
          </button>
        ))}
      </div>
      {cat !== "all" && cat !== "rec" && (
        <div className="row" style={{ marginBottom: 12 }}>
          <button className="btn small" onClick={() => editCategory(menu.categories.find((c) => c.id === cat)!)}>
            カテゴリ名を変更 / 削除
          </button>
          <button className="btn small" onClick={() => moveCategory(menu.categories.find((c) => c.id === cat)!, -1)}>
            ← 前へ
          </button>
          <button className="btn small" onClick={() => moveCategory(menu.categories.find((c) => c.id === cat)!, 1)}>
            後へ →
          </button>
        </div>
      )}

      <table className="table-list">
        <thead>
          <tr>
            <th style={{ width: 60 }}></th>
            <th>商品名</th>
            <th>カテゴリ</th>
            <th className="num">価格</th>
            <th>品切れ</th>
            <th>表示</th>
            <th>おすすめ</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id}>
              <td>{i.imageKey ? <img className="thumb" src={imageUrl(i.imageKey)} alt="" /> : <div className="thumb ph">🍽</div>}</td>
              <td>
                <b>{i.name}</b>
                {i.recommendComment && <div className="muted">⭐ {i.recommendComment}</div>}
              </td>
              <td className="muted">{catName(i.categoryId)}</td>
              <td className="num">{yen(i.price)}</td>
              <td>
                <input type="checkbox" checked={i.soldOut} onChange={(e) => patch(i, { soldOut: e.target.checked })} />
              </td>
              <td>
                <input type="checkbox" checked={!i.hidden} onChange={(e) => patch(i, { hidden: !e.target.checked })} />
              </td>
              <td>
                <input type="checkbox" checked={i.recommended} onChange={(e) => patch(i, { recommended: e.target.checked })} />
              </td>
              <td>
                <button className="btn small" onClick={() => setEditing(i)}>
                  編集
                </button>
              </td>
            </tr>
          ))}
          {items.length === 0 && (
            <tr>
              <td colSpan={8} className="muted">
                商品がありません
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {editing && (
        <ItemDialog
          item={editing}
          categories={menu.categories}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
            toast("保存しました");
          }}
        />
      )}
      {toastEl}
    </>
  );
}

function ItemDialog({
  item,
  categories,
  onClose,
  onSaved,
}: {
  item: Partial<MenuItem>;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState<Partial<MenuItem>>(item);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (p: Partial<MenuItem>) => setF((x) => ({ ...x, ...p }));
  const [gen, setGen] = useState<{ phase: "idle" | "drawing" | "preview"; key?: string; error?: string }>({ phase: "idle" });

  const draw = async () => {
    setGen({ phase: "drawing" });
    try {
      let job = await api<ImportJob>("POST", "/admin/illustration-jobs", {
        name: f.name,
        description: f.description ?? "",
        categoryName: categories.find((c) => c.id === f.categoryId)?.name ?? "",
      });
      while (job.status === "queued" || job.status === "running") {
        await new Promise((r) => setTimeout(r, 2000));
        job = await api<ImportJob>("GET", `/admin/import-jobs/${job.id}`);
      }
      if (job.status === "error" || !job.illustrationKey) throw new Error(job.error ?? "イラストを作れませんでした");
      setGen({ phase: "preview", key: job.illustrationKey });
    } catch (e) {
      setGen({ phase: "idle", error: e instanceof Error ? e.message : String(e) });
    }
  };

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const dataUrl = await resizeImage(file, 1000, 0.82);
      const { key } = await api<{ key: string }>("POST", "/admin/images", { dataUrl });
      set({ imageKey: key });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setError("");
    const payload = {
      categoryId: f.categoryId,
      name: f.name ?? "",
      price: Number(f.price ?? 0),
      description: f.description ?? "",
      imageKey: f.imageKey,
      soldOut: !!f.soldOut,
      hidden: !!f.hidden,
      recommended: !!f.recommended,
      recommendComment: f.recommendComment || undefined,
      sortOrder: f.sortOrder ?? 0,
    };
    try {
      if (f.id) await api("PUT", `/admin/items/${f.id}`, payload);
      else await api("POST", "/admin/items", payload);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!f.id || !confirm(`「${f.name}」を削除しますか？`)) return;
    await api("DELETE", `/admin/items/${f.id}`);
    onSaved();
  };

  return (
    <div className="sheet-backdrop" onClick={onClose} style={{ alignItems: "center" }}>
      <div className="sheet stack" style={{ borderRadius: 12, maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <h2>{f.id ? "商品を編集" : "商品を追加"}</h2>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <label style={{ cursor: "pointer" }}>
            {f.imageKey ? (
              <img className="thumb" style={{ width: 96, height: 96 }} src={imageUrl(f.imageKey)} alt="" />
            ) : (
              <div className="thumb ph" style={{ width: 96, height: 96 }}>
                📷
              </div>
            )}
            <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            <div className="muted" style={{ textAlign: "center" }}>
              写真を選ぶ
            </div>
          </label>
          <div className="stack" style={{ flex: 1 }}>
            <label className="field">
              商品名
              <input type="text" value={f.name ?? ""} onChange={(e) => set({ name: e.target.value })} />
            </label>
            <div className="row">
              <label className="field" style={{ flex: 1 }}>
                価格（税込）
                <input type="number" min={0} value={f.price ?? 0} onChange={(e) => set({ price: Number(e.target.value) })} />
              </label>
              <label className="field" style={{ flex: 1 }}>
                カテゴリ
                <select value={f.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </div>
        <div className="stack" style={{ gap: 8 }}>
          {gen.phase === "preview" ? (
            <div className="row" style={{ alignItems: "flex-start" }}>
              <img className="thumb" style={{ width: 128, height: 128 }} src={imageUrl(gen.key)} alt="生成されたイラスト" />
              <div className="stack" style={{ gap: 6 }}>
                <b>イラストができました</b>
                <button
                  className="btn primary small"
                  onClick={() => (set({ imageKey: gen.key }), setGen({ phase: "idle" }))}
                >
                  この絵を使う
                </button>
                <button className="btn small" onClick={draw}>
                  描き直す
                </button>
                <button className="btn ghost small" onClick={() => setGen({ phase: "idle" })}>
                  やめる
                </button>
              </div>
            </div>
          ) : (
            <div className="row">
              <button className="btn small" disabled={!f.name?.trim() || gen.phase === "drawing" || busy} onClick={draw}>
                ✨ {f.imageKey ? "イラストを作り直す" : "写真がないので、イラストを作る"}
              </button>
              {gen.phase === "drawing" && (
                <>
                  <div className="spinner" />
                  <span className="muted">描いています（30秒ほど）…</span>
                </>
              )}
            </div>
          )}
          {gen.error && <p className="error" style={{ margin: 0 }}>{gen.error}</p>}
        </div>
        <label className="field">
          説明
          <textarea rows={2} value={f.description ?? ""} onChange={(e) => set({ description: e.target.value })} />
        </label>
        <div className="row wrap">
          <label className="toggle">
            <input type="checkbox" checked={!!f.soldOut} onChange={(e) => set({ soldOut: e.target.checked })} />
            品切れ
          </label>
          <label className="toggle">
            <input type="checkbox" checked={!!f.hidden} onChange={(e) => set({ hidden: e.target.checked })} />
            非表示
          </label>
          <label className="toggle">
            <input type="checkbox" checked={!!f.recommended} onChange={(e) => set({ recommended: e.target.checked })} />
            おすすめ
          </label>
        </div>
        {f.recommended && (
          <label className="field">
            おすすめコメント
            <input type="text" value={f.recommendComment ?? ""} maxLength={100} onChange={(e) => set({ recommendComment: e.target.value })} />
          </label>
        )}
        {error && <p className="error">{error}</p>}
        <div className="row">
          {f.id && (
            <button className="btn danger" onClick={remove}>
              削除
            </button>
          )}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            キャンセル
          </button>
          <button className="btn primary" disabled={busy || !f.name || !f.categoryId} onClick={save}>
            保存
          </button>
        </div>
      </div>
    </div>
  );
}
