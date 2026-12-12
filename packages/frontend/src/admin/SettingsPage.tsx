import { useEffect, useState } from "react";
import type { StoreSettings } from "@mo/shared";
import { api } from "../api";
import { useToast } from "./hooks";

export function SettingsPage({ onSaved }: { onSaved: (s: StoreSettings) => void }) {
  const [s, setS] = useState<StoreSettings>();
  const { toast, toastEl } = useToast();

  useEffect(() => {
    api<StoreSettings>("GET", "/admin/settings").then(setS).catch(() => {});
  }, []);

  if (!s) return <div className="spinner" />;

  const save = async () => {
    const saved = await api<StoreSettings>("PUT", "/admin/settings", s);
    onSaved(saved);
    toast("保存しました");
  };

  return (
    <>
      <div className="a-title">
        <h1>設定</h1>
      </div>
      <div className="card stack" style={{ maxWidth: 520 }}>
        <label className="field">
          店名
          <input type="text" value={s.storeName} onChange={(e) => setS({ ...s, storeName: e.target.value })} />
        </label>
        <label className="toggle">
          <input type="checkbox" checked={s.ordersPaused} onChange={(e) => setS({ ...s, ordersPaused: e.target.checked })} />
          モバイルオーダーの受付を一時停止する（ラストオーダー後など）
        </label>
        <label className="toggle">
          <input
            type="checkbox"
            checked={s.autoApplyRecommend}
            onChange={(e) => setS({ ...s, autoApplyRecommend: e.target.checked })}
          />
          おすすめ写真の読み取り結果を確認なしで即反映する
        </label>
        <div>
          <button className="btn primary" onClick={save}>
            保存
          </button>
        </div>
      </div>
      {toastEl}
    </>
  );
}
