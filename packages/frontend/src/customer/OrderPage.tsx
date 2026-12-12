import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import type { MenuItem, Order, PublicMenu, Table } from "@mo/shared";
import { api, imageUrl, yen } from "../api";

type Cart = Record<string, number>;

const STATUS_LABEL: Record<Order["status"], string> = {
  new: "受付済み",
  cooking: "調理中",
  served: "提供済み",
  cancelled: "キャンセル",
};

function ItemImage({ item, className }: { item: MenuItem; className?: string }) {
  const url = imageUrl(item.imageKey);
  return url ? (
    <img className={`ph ${className ?? ""}`} src={url} alt="" loading="lazy" />
  ) : (
    <div className={`ph ${className ?? ""}`}>🍽</div>
  );
}

export function OrderPage() {
  const { tableId = "" } = useParams();
  const cartKey = `mo.cart.${tableId}`;
  const [menu, setMenu] = useState<PublicMenu>();
  const [table, setTable] = useState<Table>();
  const [error, setError] = useState("");
  const [cart, setCart] = useState<Cart>(() => JSON.parse(sessionStorage.getItem(cartKey) ?? "{}"));
  const [note, setNote] = useState("");
  const [detail, setDetail] = useState<MenuItem>();
  const [sheet, setSheet] = useState<"cart" | "history" | "done" | null>(null);
  const [sending, setSending] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [activeCat, setActiveCat] = useState("");
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  const load = useCallback(async () => {
    try {
      const [m, t] = await Promise.all([api<PublicMenu>("GET", "/menu"), api<Table>("GET", `/tables/${tableId}`)]);
      setMenu(m);
      setTable(t);
      document.title = `${m.storeName} | モバイルオーダー`;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [tableId]);

  const loadOrders = useCallback(async () => {
    setOrders(await api<Order[]>("GET", `/tables/${tableId}/orders`).catch(() => []));
  }, [tableId]);

  useEffect(() => {
    void load();
    void loadOrders();
  }, [load, loadOrders]);

  useEffect(() => {
    if (sheet !== "history") return;
    const t = setInterval(loadOrders, 10_000);
    return () => clearInterval(t);
  }, [sheet, loadOrders]);

  useEffect(() => {
    sessionStorage.setItem(cartKey, JSON.stringify(cart));
  }, [cart, cartKey]);

  const itemsById = useMemo(() => new Map(menu?.items.map((i) => [i.id, i]) ?? []), [menu]);
  const recommended = useMemo(() => menu?.items.filter((i) => i.recommended) ?? [], [menu]);
  // おすすめ写真から自動作成された品目だけのカテゴリは、おすすめ欄と重複するので出さない
  const categories = useMemo(
    () =>
      menu?.categories.filter((c) => {
        const inCat = menu.items.filter((i) => i.categoryId === c.id);
        return inCat.length > 0 && !inCat.every((i) => i.createdByRecommend && i.recommended);
      }) ?? [],
    [menu],
  );
  const cartLines = Object.entries(cart)
    .map(([id, qty]) => ({ item: itemsById.get(id), qty }))
    .filter((l): l is { item: MenuItem; qty: number } => !!l.item && l.qty > 0);
  const cartCount = cartLines.reduce((s, l) => s + l.qty, 0);
  const cartTotal = cartLines.reduce((s, l) => s + l.qty * l.item.price, 0);
  const historyTotal = orders.filter((o) => o.status !== "cancelled").reduce((s, o) => s + o.total, 0);

  const setQty = (id: string, qty: number) =>
    setCart((c) => {
      const next = { ...c };
      if (qty <= 0) delete next[id];
      else next[id] = Math.min(qty, 99);
      return next;
    });

  const submit = async () => {
    setSending(true);
    setError("");
    try {
      await api<Order>("POST", "/orders", {
        tableId,
        note,
        lines: cartLines.map((l) => ({ itemId: l.item.id, qty: l.qty })),
      });
      setCart({});
      setNote("");
      setSheet("done");
      void loadOrders();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      void load();
    } finally {
      setSending(false);
    }
  };

  const scrollTo = (id: string) => {
    setActiveCat(id);
    sectionRefs.current[id]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (!menu || !table) {
    return (
      <div className="center-page">
        {error ? (
          <div className="card narrow">
            <h2>ページを表示できません</h2>
            <p className="error">{error}</p>
            <p className="muted">お手数ですがスタッフにお声がけください。</p>
          </div>
        ) : (
          <div className="spinner" />
        )}
      </div>
    );
  }

  return (
    <>
      <header className="c-header">
        <span className="store">{menu.storeName}</span>
        <span className="table">{table.name}</span>
      </header>
      <nav className="c-tabs">
        {recommended.length > 0 && (
          <button className={activeCat === "rec" ? "active" : ""} onClick={() => scrollTo("rec")}>
            ⭐ おすすめ
          </button>
        )}
        {categories.map((c) => (
          <button key={c.id} className={activeCat === c.id ? "active" : ""} onClick={() => scrollTo(c.id)}>
            {c.name}
          </button>
        ))}
      </nav>

      <main className="c-main">
        {menu.ordersPaused && <div className="notice">ただいまモバイルオーダーの受付を停止しています。</div>}

        {recommended.length > 0 && (
          <section className="c-section" ref={(el) => void (sectionRefs.current.rec = el)}>
            <h2>本日のおすすめ</h2>
            <div className="c-rec-scroll">
              {recommended.map((i) => (
                <div key={i.id} className={`c-rec-card ${i.soldOut ? "soldout" : ""}`} onClick={() => !i.soldOut && setDetail(i)}>
                  <ItemImage item={i} />
                  <div className="body">
                    <div className="name">{i.name}</div>
                    {i.recommendComment && <div className="comment">{i.recommendComment}</div>}
                    <div className="row" style={{ marginTop: 6 }}>
                      <b>{yen(i.price)}</b>
                      {i.soldOut && <span className="badge soldout">品切れ</span>}
                      <span className="spacer" />
                      {cart[i.id] ? <span className="qty-pill" style={pill}>{cart[i.id]}</span> : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {categories.map((c) => (
          <section key={c.id} className="c-section" ref={(el) => void (sectionRefs.current[c.id] = el)}>
            <h2>{c.name}</h2>
            <div className="c-items">
              {menu.items
                .filter((i) => i.categoryId === c.id)
                .map((i) => (
                  <div
                    key={i.id}
                    className={`c-item ${i.soldOut ? "soldout" : ""}`}
                    onClick={() => !i.soldOut && setDetail(i)}
                  >
                    <ItemImage item={i} />
                    <div className="info">
                      <div className="name">
                        {i.name} {i.recommended && <span className="badge rec">おすすめ</span>}
                      </div>
                      {i.description && <div className="desc">{i.description}</div>}
                      <div className="price">
                        {yen(i.price)} {i.soldOut && <span className="badge soldout">品切れ</span>}
                      </div>
                    </div>
                    {cart[i.id] ? <span className="qty-pill">{cart[i.id]}</span> : null}
                  </div>
                ))}
            </div>
          </section>
        ))}
      </main>

      <div className="c-bottom">
        <button className="btn large" onClick={() => (loadOrders(), setSheet("history"))}>
          注文履歴
        </button>
        <button className="btn primary large" disabled={cartCount === 0} onClick={() => setSheet("cart")}>
          カートを見る <span className="cart-count">{cartCount}</span> {cartCount > 0 && yen(cartTotal)}
        </button>
      </div>

      {detail && (
        <ItemSheet
          item={detail}
          initialQty={cart[detail.id] ?? 0}
          onClose={() => setDetail(undefined)}
          onSave={(q) => {
            setQty(detail.id, q);
            setDetail(undefined);
          }}
        />
      )}

      {sheet === "cart" && (
        <Sheet title="カート" onClose={() => setSheet(null)}>
          {cartLines.length === 0 && <p className="muted">カートは空です。</p>}
          {cartLines.map(({ item, qty }) => (
            <div className="line" key={item.id}>
              <div className="name">
                {item.name}
                <div className="muted">{yen(item.price)}</div>
              </div>
              <Stepper value={qty} onChange={(q) => setQty(item.id, q)} />
            </div>
          ))}
          <label className="field" style={{ marginTop: 12 }}>
            ご要望（任意）
            <input type="text" value={note} maxLength={200} placeholder="例: 取り皿2枚" onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="total-row">
            <span>合計</span>
            <span>{yen(cartTotal)}</span>
          </div>
          {error && <p className="error">{error}</p>}
          <button
            className="btn primary large block"
            disabled={sending || cartLines.length === 0 || menu.ordersPaused}
            onClick={submit}
          >
            {sending ? "送信中…" : "注文を確定する"}
          </button>
          <p className="muted" style={{ textAlign: "center" }}>お会計はお帰りの際にレジでお願いします。</p>
        </Sheet>
      )}

      {sheet === "done" && (
        <Sheet title="" onClose={() => setSheet(null)}>
          <div style={{ textAlign: "center" }}>
            <div className="done-check">✓</div>
            <h2>ご注文を承りました</h2>
            <p className="muted">お料理ができるまで少々お待ちください。</p>
            <div className="row" style={{ marginTop: 16 }}>
              <button className="btn large" style={{ flex: 1 }} onClick={() => setSheet("history")}>
                注文履歴
              </button>
              <button className="btn primary large" style={{ flex: 1 }} onClick={() => setSheet(null)}>
                メニューに戻る
              </button>
            </div>
          </div>
        </Sheet>
      )}

      {sheet === "history" && (
        <Sheet title="注文履歴" onClose={() => setSheet(null)}>
          {orders.length === 0 && <p className="muted">まだ注文はありません。</p>}
          {orders.map((o) => (
            <div key={o.id} style={{ marginBottom: 12 }}>
              <div className="row">
                <span className="muted">{new Date(o.createdAt).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })}</span>
                <span className={`badge ${o.status}`}>{STATUS_LABEL[o.status]}</span>
              </div>
              {o.lines.map((l) => (
                <div className="line" key={l.itemId}>
                  <span className="name">{l.name}</span>
                  <span>×{l.qty}</span>
                  <span style={{ width: 70, textAlign: "right" }}>{yen(l.price * l.qty)}</span>
                </div>
              ))}
            </div>
          ))}
          <div className="total-row">
            <span>ご注文合計</span>
            <span>{yen(historyTotal)}</span>
          </div>
        </Sheet>
      )}
    </>
  );
}

const pill = { minWidth: 24, height: 24 };

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <span className="spacer" />
          <button className="btn ghost" onClick={onClose} aria-label="閉じる">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Stepper({ value, onChange, min = 0 }: { value: number; onChange: (v: number) => void; min?: number }) {
  return (
    <span className="stepper">
      <button onClick={() => onChange(Math.max(min, value - 1))} aria-label="減らす">
        −
      </button>
      <span>{value}</span>
      <button onClick={() => onChange(Math.min(99, value + 1))} aria-label="増やす">
        ＋
      </button>
    </span>
  );
}

function ItemSheet({
  item,
  initialQty,
  onClose,
  onSave,
}: {
  item: MenuItem;
  initialQty: number;
  onClose: () => void;
  onSave: (qty: number) => void;
}) {
  const [qty, setQty] = useState(initialQty || 1);
  return (
    <Sheet title={item.name} onClose={onClose}>
      {item.imageKey && <ItemImage item={item} className="detail-img" />}
      {item.recommendComment && <p style={{ color: "var(--accent)", fontWeight: 700 }}>⭐ {item.recommendComment}</p>}
      {item.description && <p className="muted">{item.description}</p>}
      <div className="row" style={{ margin: "16px 0" }}>
        <b style={{ fontSize: "1.2rem" }}>{yen(item.price)}</b>
        <span className="spacer" />
        <Stepper value={qty} min={initialQty ? 0 : 1} onChange={setQty} />
      </div>
      <button className="btn primary large block" onClick={() => onSave(qty)}>
        {qty === 0 ? "カートから削除" : initialQty ? `数量を変更（${yen(item.price * qty)}）` : `カートに追加（${yen(item.price * qty)}）`}
      </button>
    </Sheet>
  );
}
