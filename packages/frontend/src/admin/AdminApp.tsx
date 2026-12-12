import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import type { Order, StoreSettings } from "@mo/shared";
import { api, getToken, setToken } from "../api";
import { OrdersBoard } from "./OrdersBoard";
import { MenuEditor } from "./MenuEditor";
import { PhotoImport } from "./PhotoImport";
import { RecommendImport } from "./RecommendImport";
import { Register } from "./Register";
import { TablesQR } from "./TablesQR";
import { SettingsPage } from "./SettingsPage";
import { usePolling } from "./hooks";

export function AdminApp() {
  const [authed, setAuthed] = useState(!!getToken());
  useEffect(() => {
    const onLogout = () => setAuthed(false);
    window.addEventListener("mo:logout", onLogout);
    return () => window.removeEventListener("mo:logout", onLogout);
  }, []);
  if (!authed) return <Login onLogin={() => setAuthed(true)} />;
  return <Shell onLogout={() => (setToken(null), setAuthed(false))} />;
}

function Login({ onLogin }: { onLogin: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const r = await api<{ token: string }>("POST", "/admin/login", { password });
      setToken(r.token);
      onLogin();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <div className="center-page">
      <form className="card narrow stack" onSubmit={submit}>
        <h1>管理画面ログイン</h1>
        <label className="field">
          パスワード
          <input type="password" value={password} autoFocus onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary large">ログイン</button>
      </form>
    </div>
  );
}

function Shell({ onLogout }: { onLogout: () => void }) {
  const [settings, setSettings] = useState<StoreSettings>();
  const orders = usePolling(() => api<Order[]>("GET", "/admin/orders"), 5000);
  const newCount = orders.data?.filter((o) => o.status === "new").length ?? 0;

  useEffect(() => {
    api<StoreSettings>("GET", "/admin/settings").then(setSettings).catch(() => {});
  }, []);

  const nav = [
    { to: "orders", ico: "🧾", label: "注文", count: newCount },
    { to: "register", ico: "💴", label: "会計" },
    { to: "menu", ico: "📋", label: "メニュー" },
    { to: "import", ico: "📷", label: "写真から登録" },
    { to: "recommend", ico: "⭐", label: "おすすめ登録" },
    { to: "tables", ico: "🔲", label: "テーブル・QR" },
    { to: "settings", ico: "⚙", label: "設定" },
  ];

  return (
    <div className="a-shell">
      <aside className="a-side">
        <div className="a-brand">
          {settings?.storeName ?? "…"}
          <small>モバイルオーダー管理</small>
        </div>
        <nav className="a-nav">
          {nav.map((n) => (
            <NavLink key={n.to} to={`/admin/${n.to}`}>
              <span className="ico">{n.ico}</span>
              {n.label}
              {n.count ? <span className="count">{n.count}</span> : null}
            </NavLink>
          ))}
          <a href="#" className="logout" onClick={(e) => (e.preventDefault(), onLogout())}>
            <span className="ico">↩</span>ログアウト
          </a>
        </nav>
      </aside>
      <main className="a-main">
        <Routes>
          <Route index element={<Navigate to="orders" replace />} />
          <Route path="orders" element={<OrdersBoard orders={orders.data ?? []} reload={orders.reload} />} />
          <Route path="register" element={<Register orders={orders.data ?? []} reload={orders.reload} />} />
          <Route path="menu" element={<MenuEditor />} />
          <Route path="import" element={<PhotoImport />} />
          <Route path="recommend" element={<RecommendImport />} />
          <Route path="tables" element={<TablesQR />} />
          <Route path="settings" element={<SettingsPage onSaved={setSettings} />} />
        </Routes>
      </main>
    </div>
  );
}
