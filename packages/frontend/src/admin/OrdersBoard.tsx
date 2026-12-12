import { useEffect, useRef, useState } from "react";
import type { Order, OrderStatus } from "@mo/shared";
import { api, yen } from "../api";
import { beep } from "./hooks";

const COLUMNS: { status: OrderStatus; label: string; next?: OrderStatus; nextLabel?: string }[] = [
  { status: "new", label: "新規", next: "cooking", nextLabel: "調理開始" },
  { status: "cooking", label: "調理中", next: "served", nextLabel: "提供済みにする" },
  { status: "served", label: "提供済み" },
];

function elapsedMin(iso: string, now: number) {
  return Math.floor((now - new Date(iso).getTime()) / 60000);
}

export function OrdersBoard({ orders, reload }: { orders: Order[]; reload: () => Promise<void> }) {
  const [now, setNow] = useState(Date.now());
  const [sound, setSound] = useState(() => localStorage.getItem("mo.sound") !== "off");
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const ids = new Set(orders.map((o) => o.id));
    if (seen.current && sound && orders.some((o) => o.status === "new" && !seen.current!.has(o.id))) beep();
    seen.current = ids;
  }, [orders, sound]);

  const update = async (id: string, patch: Partial<Pick<Order, "status">>) => {
    await api("PATCH", `/admin/orders/${id}`, patch);
    await reload();
  };

  const active = orders.filter((o) => !o.paid || o.status !== "served");

  return (
    <>
      <div className="a-title">
        <h1>注文</h1>
        <span className="spacer" />
        <label className="toggle">
          <input
            type="checkbox"
            checked={sound}
            onChange={(e) => {
              setSound(e.target.checked);
              localStorage.setItem("mo.sound", e.target.checked ? "on" : "off");
              if (e.target.checked) beep();
            }}
          />
          通知音
        </label>
      </div>
      <div className="board">
        {COLUMNS.map((col) => {
          const list = active.filter((o) => o.status === col.status);
          const shown = col.status === "served" ? list.slice(-15).reverse() : list;
          return (
            <section key={col.status} className="board-col">
              <h2>
                {col.label} <span className={`badge ${col.status}`}>{list.length}</span>
              </h2>
              {shown.map((o) => {
                const min = elapsedMin(o.createdAt, now);
                return (
                  <div key={o.id} className={`ticket ${o.status}`}>
                    <div className="t-head">
                      <span className="t-table">{o.tableName}</span>
                      <span className="t-time">
                        {new Date(o.createdAt).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })}
                      </span>
                      {col.status !== "served" && (
                        <span className={`t-time t-elapsed ${min >= 15 ? "late" : ""}`}>{min}分経過</span>
                      )}
                      <span className="spacer" />
                      <span className="t-time">{yen(o.total)}</span>
                    </div>
                    <ul>
                      {o.lines.map((l) => (
                        <li key={l.itemId}>
                          <span>{l.name}</span>
                          <b>×{l.qty}</b>
                        </li>
                      ))}
                    </ul>
                    {o.note && <div className="note">📝 {o.note}</div>}
                    <div className="row">
                      {col.next && (
                        <button className="btn primary small" onClick={() => update(o.id, { status: col.next })}>
                          {col.nextLabel}
                        </button>
                      )}
                      {col.status === "served" && (
                        <button className="btn small" onClick={() => update(o.id, { status: "cooking" })}>
                          戻す
                        </button>
                      )}
                      <span className="spacer" />
                      {col.status !== "served" && (
                        <button
                          className="btn danger small"
                          onClick={() => confirm(`${o.tableName} の注文を取り消しますか？`) && update(o.id, { status: "cancelled" })}
                        >
                          取消
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {list.length === 0 && <p className="muted" style={{ padding: 6 }}>なし</p>}
            </section>
          );
        })}
      </div>
    </>
  );
}
