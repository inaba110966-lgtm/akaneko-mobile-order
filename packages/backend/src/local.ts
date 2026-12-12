/**
 * ローカル開発用サーバー（AWS 不要）
 *   ANTHROPIC_API_KEY=... ADMIN_PASSWORD=admin npm run dev:api
 * データは .data/ 以下に保存されます。
 */
import crypto from "node:crypto";
import path from "node:path";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { createApp } from "./app.js";
import type { AppContext } from "./context.js";
import { processJob } from "./jobs.js";
import { ClaudeMenuReader } from "./llm.js";
import { MockMenuReader } from "./mock-reader.js";
import { MemoryRepo } from "./repo.js";
import { LocalStorage } from "./storage.js";

const dataDir = path.resolve(process.env.DATA_DIR ?? path.join(process.cwd(), "../../.data"));
const adminPassword = process.env.ADMIN_PASSWORD ?? "admin";
const storage = new LocalStorage(path.join(dataDir, "images"));

const mock = process.env.MOCK_LLM === "1";
if (mock) console.log("MOCK_LLM=1: 写真読み取りはダミー結果を返します");
else if (!process.env.ANTHROPIC_API_KEY) console.warn("⚠ ANTHROPIC_API_KEY が未設定です。写真読み取りは失敗します（MOCK_LLM=1 で試せます）。");

const ctx: AppContext = {
  repo: new MemoryRepo(path.join(dataDir, "db.json")),
  storage,
  reader: mock ? new MockMenuReader() : new ClaudeMenuReader(),
  adminPassword,
  tokenSecret: crypto.createHash("sha256").update(`mo-token:${adminPassword}`).digest("hex"),
  async dispatchJob(jobId) {
    setImmediate(() => void processJob(ctx, jobId));
  },
};

const root = new Hono();
// 本番では CloudFront が /images/* を S3 から配信する
root.get("/images/*", async (c) => {
  const key = decodeURIComponent(c.req.path.slice("/images/".length));
  try {
    const { data, contentType } = await storage.get(key);
    return c.body(new Uint8Array(data), 200, { "content-type": contentType });
  } catch {
    return c.notFound();
  }
});
root.route("/", createApp(ctx));

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: root.fetch, port }, () => {
  console.log(`API: http://localhost:${port}/api  (data: ${dataDir}, admin password: ${adminPassword === "admin" ? "admin" : "****"})`);
});
