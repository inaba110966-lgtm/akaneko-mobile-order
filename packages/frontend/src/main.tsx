import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { OrderPage } from "./customer/OrderPage";
import { AdminApp } from "./admin/AdminApp";
import "./styles.css";

function Home() {
  return (
    <div className="center-page">
      <div className="card narrow">
        <h1>モバイルオーダー</h1>
        <p className="muted">お客様はテーブルのQRコードを読み取ってください。</p>
        <Link className="btn primary block" to="/admin">
          お店の管理画面へ
        </Link>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/t/:tableId" element={<OrderPage />} />
        <Route path="/admin/*" element={<AdminApp />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
);
