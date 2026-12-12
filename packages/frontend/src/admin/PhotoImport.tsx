import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { DraftItem } from "@mo/shared";
import { api } from "../api";
import { PhotoPicker, usePhotoJob } from "./photo-job";

type Row = DraftItem & { include: boolean };

export function PhotoImport() {
  const ctl = usePhotoJob("menu");
  const [rows, setRows] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ created: number; updated: number }>();

  useEffect(() => {
    if (ctl.phase === "done" && ctl.job?.draftItems) {
      setRows(ctl.job.draftItems.map((d) => ({ ...d, include: true })));
    }
  }, [ctl.phase, ctl.job]);

  const set = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));

  const commit = async () => {
    setSaving(true);
    try {
      const items = rows.filter((r) => r.include && r.name.trim()).map(({ include: _, ...d }) => d);
      setResult(await api("POST", "/admin/menu/commit", { items }));
      setRows([]);
      ctl.reset();
    } finally {
      setSaving(false);
    }
  };

  const categories = [...new Set(rows.map((r) => r.categoryName))];

  return (
    <>
      <div className="a-title">
        <h1>写真からメニュー登録</h1>
      </div>
      <p className="muted">
        メニュー表・お品書き・黒板の写真から、商品名・価格・カテゴリをAIが読み取ります。内容を確認してから登録できます。
        同じ名前の商品がすでにある場合は価格と説明が更新されます。
      </p>

      {result && (
        <div className="notice" style={{ marginBottom: 12 }}>
          {result.created}件を新規登録、{result.updated}件を更新しました。<Link to="/admin/menu">メニューを確認する →</Link>
        </div>
      )}

      {rows.length === 0 ? (
        <PhotoPicker ctl={ctl} hint="文字がはっきり写るように、1枚に収まらない場合は分けて撮影してください" startLabel="読み取る" />
      ) : (
        <div className="stack">
          <div className="row">
            <b>{rows.filter((r) => r.include).length}件</b>
            <span className="muted">/ 読み取り {rows.length}件・カテゴリ {categories.length}件</span>
            <span className="spacer" />
            <button className="btn" onClick={() => (setRows([]), ctl.reset())}>
              やり直す
            </button>
            <button className="btn primary" disabled={saving} onClick={commit}>
              この内容で登録する
            </button>
          </div>
          <datalist id="cat-list">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <table className="table-list">
            <thead>
              <tr>
                <th style={{ width: 40 }}>登録</th>
                <th>カテゴリ</th>
                <th>商品名</th>
                <th style={{ width: 120 }}>価格</th>
                <th>説明</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} style={{ opacity: r.include ? 1 : 0.45 }}>
                  <td>
                    <input type="checkbox" checked={r.include} onChange={(e) => set(i, { include: e.target.checked })} />
                  </td>
                  <td>
                    <input type="text" list="cat-list" value={r.categoryName} onChange={(e) => set(i, { categoryName: e.target.value })} />
                  </td>
                  <td>
                    <input type="text" value={r.name} onChange={(e) => set(i, { name: e.target.value })} style={{ width: "100%" }} />
                  </td>
                  <td>
                    <input
                      type="number"
                      value={r.price ?? ""}
                      placeholder="未読取"
                      onChange={(e) => set(i, { price: e.target.value === "" ? null : Number(e.target.value) })}
                      style={{ width: "100%", borderColor: r.price == null ? "var(--warn)" : undefined }}
                    />
                  </td>
                  <td>
                    <input type="text" value={r.description} onChange={(e) => set(i, { description: e.target.value })} style={{ width: "100%" }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">※ 価格が空欄の商品は「非表示」で登録されます。メニュー画面で価格を入れてから表示してください。</p>
        </div>
      )}
    </>
  );
}
