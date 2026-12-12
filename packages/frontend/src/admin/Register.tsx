import { useEffect, useState } from "react";
import type { Order, Table } from "@mo/shared";
import { api, yen } from "../api";
import { useToast } from "./hooks";

export function Register({ orders, reload }: { orders: Order[]; reload: () => Promise<void> }) {
  const [tables, setTables] = useState<Table[]>([]);
  const [selected, setSelected] = useState<string>();
  const { toast, toastEl } = useToast();

  useEffect(() => {
    api<Table[]>("GET", "/admin/tables").then(setTables).catch(() => {});
  }, []);

  const unpaid = orders.filter((o) => !o.paid && o.status !== "cancelled");
  const byTable = (id: string) => unpaid.filter((o) => o.tableId === id);
  const todayPaid = orders.filter((o) => o.paid && o.status !== "cancelled" && sameJstDay(o.createdAt));
  const sales = todayPaid.reduce((s, o) => s + o.total, 0);

  // 削除済みテーブルに未会計の注文が残っている場合も表示する
  const known = new Set(tables.map((t) => t.id));
  const orphan = [...new Set(unpaid.filter((o) => !known.has(o.tableId)).map((o) => o.tableId))].map((id) => ({
    id,
    name: unpaid.find((o) => o.tableId === id)!.tableName,
    sortOrder: 999,
  }));
  const allTables = [...tables, ...orphan];

  if (selected) {
    const table = allTables.find((t) => t.id === selected);
    return (
      <>
        <Checkout
          tableName={table?.name ?? ""}
          orders={byTable(selected)}
          onBack={() => setSelected(undefined)}
          onDone={async (total) => {
            await api("POST", `/admin/tables/${selected}/checkout`);
            await reload();
            setSelected(undefined);
            toast(`${table?.name} のお会計（${yen(total)}）を完了しました`);
          }}
        />
        {toastEl}
      </>
    );
  }

  return (
    <>
      <div className="a-title">
        <h1>会計</h1>
        <span className="spacer" />
        <span className="muted">
          本日の売上 <b style={{ fontSize: "1.2rem", color: "var(--text)" }}>{yen(sales)}</b>（{todayPaid.length}件）
        </span>
      </div>
      {allTables.length === 0 && <p className="muted">テーブルがありません。「テーブル・QR」から追加してください。</p>}
      <div className="tables-grid">
        {allTables.map((t) => {
          const list = byTable(t.id);
          const total = list.reduce((s, o) => s + o.total, 0);
          return (
            <div key={t.id} className={`table-tile ${list.length ? "busy" : ""}`} onClick={() => list.length && setSelected(t.id)}>
              <div className="tname">{t.name}</div>
              <div className="muted">{list.length ? `${list.length}件の注文` : "空席"}</div>
              <div className="amount">{list.length ? yen(total) : "—"}</div>
            </div>
          );
        })}
      </div>
      {toastEl}
    </>
  );
}

function sameJstDay(iso: string) {
  const f = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
  return f(new Date(iso)) === f(new Date());
}

function Checkout({
  tableName,
  orders,
  onBack,
  onDone,
}: {
  tableName: string;
  orders: Order[];
  onBack: () => void;
  onDone: (total: number) => Promise<void>;
}) {
  const [received, setReceived] = useState("");
  const [busy, setBusy] = useState(false);
  const total = orders.reduce((s, o) => s + o.total, 0);
  const recv = Number(received || 0);
  const change = recv - total;

  // 同じ商品をまとめて表示
  const lines = new Map<string, { name: string; price: number; qty: number }>();
  for (const o of orders)
    for (const l of o.lines) {
      const k = `${l.itemId}:${l.price}`;
      const cur = lines.get(k) ?? { name: l.name, price: l.price, qty: 0 };
      cur.qty += l.qty;
      lines.set(k, cur);
    }

  const press = (k: string) => {
    if (k === "C") setReceived("");
    else if (k === "⌫") setReceived((r) => r.slice(0, -1));
    else setReceived((r) => (r + k).replace(/^0+/, "").slice(0, 7));
  };

  return (
    <>
      <div className="a-title">
        <button className="btn" onClick={onBack}>
          ← 戻る
        </button>
        <h1>{tableName} のお会計</h1>
      </div>
      <div className="register">
        <div className="card">
          {[...lines.values()].map((l, i) => (
            <div className="line" key={i}>
              <span className="name">{l.name}</span>
              <span className="muted">{yen(l.price)}</span>
              <span>×{l.qty}</span>
              <span style={{ width: 80, textAlign: "right" }}>{yen(l.price * l.qty)}</span>
            </div>
          ))}
          <div className="total-row">
            <span>合計（税込）</span>
            <span>{yen(total)}</span>
          </div>
        </div>
        <div className="card stack">
          <div>
            <div className="muted">お預かり</div>
            <div className="big-amount">{yen(recv)}</div>
          </div>
          <div className="row wrap">
            <button className="btn small" onClick={() => setReceived(String(total))}>
              ちょうど
            </button>
            {[1000, 5000, 10000].map((v) => (
              <button key={v} className="btn small" onClick={() => setReceived(String(recv + v))}>
                +{yen(v)}
              </button>
            ))}
          </div>
          <div className="keypad">
            {["7", "8", "9", "4", "5", "6", "1", "2", "3", "C", "0", "⌫"].map((k) => (
              <button key={k} onClick={() => press(k)}>
                {k}
              </button>
            ))}
          </div>
          <div>
            <div className="muted">おつり</div>
            <div className="change" style={{ color: change < 0 ? "var(--danger)" : undefined }}>
              {received ? (change < 0 ? `不足 ${yen(-change)}` : yen(change)) : "—"}
            </div>
          </div>
          <button
            className="btn primary large block"
            disabled={busy || (received !== "" && change < 0)}
            onClick={async () => {
              setBusy(true);
              try {
                await onDone(total);
              } finally {
                setBusy(false);
              }
            }}
          >
            会計を完了する
          </button>
        </div>
      </div>
    </>
  );
}
