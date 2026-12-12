import type { MenuReader } from "./llm.js";
import type { Repo } from "./repo.js";
import type { Storage } from "./storage.js";

export interface AppContext {
  repo: Repo;
  storage: Storage;
  reader: MenuReader;
  adminPassword: string;
  /** 管理画面トークンの署名鍵 */
  tokenSecret: string;
  /** 写真読み取りジョブを非同期で起動する */
  dispatchJob(jobId: string): Promise<void>;
}
