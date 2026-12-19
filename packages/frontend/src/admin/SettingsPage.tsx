import { useEffect, useState } from "react";
import type { StoreSettings } from "@mo/shared";
import { api, imageUrl } from "../api";
import { resizeImage } from "../image";
import { useToast } from "./hooks";

export function SettingsPage({ onSaved }: { onSaved: (s: StoreSettings) => void }) {
  const [s, setS] = useState<StoreSettings>();
  const { toast, toastEl } = useToast();

  useEffect(() => {
    api<StoreSettings>("GET", "/admin/settings").then(setS).catch(() => {});
  }, []);

  if (!s) return <div className="spinner" />;

  const addSamples = async (files: FileList | null) => {
    if (!files || !s) return;
    const room = 3 - s.illustrationStyleKeys.length;
    const keys: string[] = [];
    for (const f of [...files].slice(0, room)) {
      const dataUrl = await resizeImage(f, 800, 0.85);
      keys.push((await api<{ key: string }>("POST", "/admin/images", { dataUrl })).key);
    }
    setS({ ...s, illustrationStyleKeys: [...s.illustrationStyleKeys, ...keys] });
  };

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
        <div className="stack" style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
          <h2 style={{ margin: 0 }}>イラストの画風サンプル</h2>
          <p className="muted" style={{ margin: 0 }}>
            写真のない商品のイラストを作るとき、ここの画像の画風（線・色・タッチ）に寄せて描きます。最大3枚。
          </p>
          <div className="previews" style={{ marginTop: 0 }}>
            {s.illustrationStyleKeys.map((k) => (
              <div key={k} style={{ position: "relative" }}>
                <img src={imageUrl(k)} alt="" />
                <button
                  className="btn small"
                  style={{ position: "absolute", top: 4, right: 4, minHeight: 24, padding: "0 6px" }}
                  onClick={() => setS({ ...s, illustrationStyleKeys: s.illustrationStyleKeys.filter((x) => x !== k) })}
                >
                  ✕
                </button>
              </div>
            ))}
            {s.illustrationStyleKeys.length < 3 && (
              <label className="dropzone" style={{ width: 96, height: 96, padding: 8, display: "grid", placeItems: "center" }}>
                ＋ 追加
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={(e) => {
                    void addSamples(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>
            )}
          </div>
          <label className="field">
            画風の補足（任意）
            <input
              type="text"
              value={s.illustrationStyleNote}
              maxLength={200}
              placeholder="例: やわらかい水彩風、線は細め"
              onChange={(e) => setS({ ...s, illustrationStyleNote: e.target.value })}
            />
          </label>
          <p className="muted" style={{ margin: 0 }}>変更したら下の「保存」を押してください。</p>
        </div>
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
