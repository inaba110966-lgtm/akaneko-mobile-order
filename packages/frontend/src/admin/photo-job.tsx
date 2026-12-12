import { useEffect, useRef, useState } from "react";
import type { ImportJob, JobType } from "@mo/shared";
import { api } from "../api";
import { resizeImage } from "../image";

/** 写真を選んでアップロードし、読み取りジョブの完了を待つ */
export function usePhotoJob(type: JobType) {
  const [previews, setPreviews] = useState<string[]>([]);
  const [job, setJob] = useState<ImportJob>();
  const [phase, setPhase] = useState<"idle" | "uploading" | "reading" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const addFiles = async (files: FileList | null) => {
    if (!files) return;
    const urls = await Promise.all([...files].slice(0, 5).map((f) => resizeImage(f)));
    setPreviews((p) => [...p, ...urls].slice(0, 5));
  };

  const poll = (id: string) => {
    timer.current = setTimeout(async () => {
      try {
        const j = await api<ImportJob>("GET", `/admin/import-jobs/${id}`);
        setJob(j);
        if (j.status === "done") setPhase("done");
        else if (j.status === "error") {
          setPhase("error");
          setError(j.error ?? "読み取りに失敗しました");
        } else poll(id);
      } catch {
        poll(id);
      }
    }, 2000);
  };

  const start = async () => {
    setError("");
    setPhase("uploading");
    try {
      const keys: string[] = [];
      for (const dataUrl of previews) {
        keys.push((await api<{ key: string }>("POST", "/admin/images", { dataUrl })).key);
      }
      const j = await api<ImportJob>("POST", "/admin/import-jobs", { type, imageKeys: keys });
      setJob(j);
      setPhase("reading");
      poll(j.id);
    } catch (e) {
      setPhase("error");
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const reset = () => {
    clearTimeout(timer.current);
    setPreviews([]);
    setJob(undefined);
    setPhase("idle");
    setError("");
  };

  return { previews, setPreviews, addFiles, start, reset, job, phase, error };
}

export function PhotoPicker({
  ctl,
  hint,
  startLabel,
}: {
  ctl: ReturnType<typeof usePhotoJob>;
  hint: string;
  startLabel: string;
}) {
  const busy = ctl.phase === "uploading" || ctl.phase === "reading";
  return (
    <div className="card stack">
      <label className="dropzone">
        <div className="big">📷</div>
        <div>
          <b>写真を撮る / 選ぶ</b>（最大5枚）
        </div>
        <div className="muted">{hint}</div>
        <input
          type="file"
          accept="image/*"
          multiple
          hidden
          disabled={busy}
          onChange={(e) => {
            void ctl.addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {ctl.previews.length > 0 && (
        <div className="previews">
          {ctl.previews.map((p, i) => (
            <div key={i} style={{ position: "relative" }}>
              <img src={p} alt="" />
              {!busy && (
                <button
                  className="btn small"
                  style={{ position: "absolute", top: 4, right: 4, minHeight: 24, padding: "0 6px" }}
                  onClick={() => ctl.setPreviews(ctl.previews.filter((_, j) => j !== i))}
                >
                  ✕
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="row">
        <button className="btn primary large" disabled={busy || ctl.previews.length === 0} onClick={ctl.start}>
          {startLabel}
        </button>
        {busy && (
          <>
            <div className="spinner" />
            <span className="muted">
              {ctl.phase === "uploading" ? "アップロード中…" : "AIが写真を読み取っています（30秒〜1分ほど）…"}
            </span>
          </>
        )}
      </div>
      {ctl.error && <p className="error">{ctl.error}</p>}
    </div>
  );
}
