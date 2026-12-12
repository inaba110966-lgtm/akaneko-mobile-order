import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import type { Table } from "@mo/shared";
import { api } from "../api";

export function TablesQR() {
  const [tables, setTables] = useState<Table[]>([]);
  const [qr, setQr] = useState<Record<string, string>>({});

  const load = useCallback(async () => setTables(await api<Table[]>("GET", "/admin/tables")), []);
  useEffect(() => void load(), [load]);

  useEffect(() => {
    void Promise.all(
      tables.map(async (t) => [t.id, await QRCode.toDataURL(urlOf(t), { width: 320, margin: 1 })] as const),
    ).then((pairs) => setQr(Object.fromEntries(pairs)));
  }, [tables]);

  const add = async () => {
    const name = prompt("テーブル名（例: カウンター1、テーブルA）", `テーブル${tables.length + 1}`);
    if (!name) return;
    await api("POST", "/admin/tables", { name });
    await load();
  };

  const addMany = async () => {
    const n = Number(prompt("まとめて追加する数", "5"));
    if (!n || n < 1 || n > 50) return;
    for (let i = 1; i <= n; i++) await api("POST", "/admin/tables", { name: `テーブル${tables.length + i}` });
    await load();
  };

  const rename = async (t: Table) => {
    const name = prompt("テーブル名", t.name);
    if (!name) return;
    await api("PUT", `/admin/tables/${t.id}`, { name, sortOrder: t.sortOrder });
    await load();
  };

  const remove = async (t: Table) => {
    if (!confirm(`「${t.name}」を削除しますか？（印刷済みのQRコードは使えなくなります）`)) return;
    await api("DELETE", `/admin/tables/${t.id}`);
    await load();
  };

  return (
    <>
      <div className="a-title no-print">
        <h1>テーブル・QRコード</h1>
        <span className="spacer" />
        <button className="btn" onClick={addMany}>
          まとめて追加
        </button>
        <button className="btn" onClick={add}>
          ＋ テーブル
        </button>
        <button className="btn primary" onClick={() => window.print()} disabled={!tables.length}>
          🖨 QRを印刷
        </button>
      </div>
      <p className="muted no-print">QRコードを印刷して各テーブルに置いてください。お客様が読み取るとそのテーブルの注文画面が開きます。</p>
      <div className="qr-sheet">
        {tables.map((t) => (
          <div key={t.id} className="qr-card">
            <div className="tname">{t.name}</div>
            {qr[t.id] && <img src={qr[t.id]} alt={`${t.name} のQRコード`} />}
            <div className="muted">スマホで読み取ってご注文ください</div>
            <div className="row no-print" style={{ justifyContent: "center", marginTop: 8 }}>
              <a className="btn small" href={urlOf(t)} target="_blank" rel="noreferrer">
                開く
              </a>
              <button className="btn small" onClick={() => rename(t)}>
                名前変更
              </button>
              <button className="btn small danger" onClick={() => remove(t)}>
                削除
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function urlOf(t: Table) {
  return `${location.origin}/t/${t.id}`;
}
