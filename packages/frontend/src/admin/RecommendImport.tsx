import { useCallback, useEffect, useState } from "react";
import type { MenuItem, RecommendResultItem } from "@mo/shared";
import { api, yen } from "../api";
import { PhotoPicker, usePhotoJob } from "./photo-job";
import { useToast } from "./hooks";

export function RecommendImport() {
  const ctl = usePhotoJob("recommend");
  const [items, setItems] = useState<MenuItem[]>([]);
  const [rows, setRows] = useState<RecommendResultItem[]>([]);
  const { toast, toastEl } = useToast();

  const load = useCallback(async () => {
    setItems((await api<{ items: MenuItem[] }>("GET", "/admin/menu")).items);
  }, []);
  useEffect(() => void load(), [load]);

  useEffect(() => {
    if (ctl.phase === "done" && ctl.job?.recommendItems) {
      setRows(ctl.job.recommendItems);
      void load();
    }
  }, [ctl.phase, ctl.job, load]);

  const current = items.filter((i) => i.recommended);
  const regular = items.filter((i) => !i.createdByRecommend);
  const applied = ctl.job?.applied;

  const apply = async (list: RecommendResultItem[]) => {
    await api("POST", "/admin/recommend/apply", { items: list, jobId: ctl.job?.id });
    toast(list.length ? "おすすめに反映しました" : "おすすめを解除しました");
    setRows([]);
    ctl.reset();
    await load();
  };

  const set = (i: number, p: Partial<RecommendResultItem>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));

  return (
    <>
      <div className="a-title">
        <h1>おすすめ登録</h1>
      </div>
      <p className="muted">
        「本日のおすすめ」の黒板やPOPを撮影すると、AIが読み取ってお客様画面のおすすめ欄を入れ替えます。
        既存メニューにある品はそのままおすすめ表示に、ない品は「本日のおすすめ」カテゴリに追加されます。
      </p>

      {rows.length === 0 && <PhotoPicker ctl={ctl} hint="おすすめ黒板・手書きPOP・メモなど" startLabel="読み取っておすすめに反映" />}

      {rows.length > 0 && (
        <div className="card stack">
          <div className="row">
            <h2 style={{ margin: 0 }}>読み取り結果</h2>
            {applied ? <span className="badge served">反映済み</span> : <span className="badge cooking">未反映</span>}
            <span className="spacer" />
            <button className="btn" onClick={() => (setRows([]), ctl.reset())}>
              閉じる
            </button>
            <button className="btn primary" onClick={() => apply(rows)}>
              {applied ? "修正を反映" : "おすすめに反映"}
            </button>
          </div>
          <table className="table-list">
            <thead>
              <tr>
                <th>品名</th>
                <th style={{ width: 110 }}>価格</th>
                <th>コメント</th>
                <th>既存メニューとの対応</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>
                    <input type="text" value={r.name} onChange={(e) => set(i, { name: e.target.value })} />
                  </td>
                  <td>
                    <input
                      type="number"
                      value={r.price ?? ""}
                      placeholder="未読取"
                      style={{ width: "100%" }}
                      onChange={(e) => set(i, { price: e.target.value === "" ? null : Number(e.target.value) })}
                    />
                  </td>
                  <td>
                    <input type="text" value={r.comment} onChange={(e) => set(i, { comment: e.target.value })} />
                  </td>
                  <td>
                    <select value={r.matchedItemId ?? ""} onChange={(e) => set(i, { matchedItemId: e.target.value || null })}>
                      <option value="">（新しい品として追加）</option>
                      {regular.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.name}（{yen(it.price)}）
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <button className="btn small danger" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                      除外
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card" style={{ marginTop: 16 }}>
        <div className="row">
          <h2 style={{ margin: 0 }}>現在のおすすめ（{current.length}件）</h2>
          <span className="spacer" />
          {current.length > 0 && (
            <button className="btn small danger" onClick={() => confirm("おすすめをすべて解除しますか？") && apply([])}>
              すべて解除
            </button>
          )}
        </div>
        {current.length === 0 ? (
          <p className="muted">おすすめはありません。</p>
        ) : (
          <ul>
            {current.map((i) => (
              <li key={i.id}>
                {i.name} {yen(i.price)} {i.recommendComment && <span className="muted">— {i.recommendComment}</span>}
                {i.hidden && <span className="badge hidden">非表示（価格未設定）</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {toastEl}
    </>
  );
}
