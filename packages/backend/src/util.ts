import crypto from "node:crypto";

export function newId(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** JST の日付 YYYYMMDD（offsetDays で前後にずらす） */
export function jstDay(offsetDays = 0, base = new Date()): string {
  const d = new Date(base.getTime() + 9 * 3600_000 + offsetDays * 86400_000);
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

/** 注文ID: YYYYMMDD-HHMMSS-xxxx（JST、時系列順に並ぶ） */
export function newOrderId(base = new Date()): string {
  const jst = new Date(base.getTime() + 9 * 3600_000).toISOString();
  const day = jst.slice(0, 10).replace(/-/g, "");
  const time = jst.slice(11, 19).replace(/:/g, "");
  return `${day}-${time}-${crypto.randomBytes(2).toString("hex")}`;
}

export function signToken(secret: string, ttlSec = 60 * 60 * 24 * 7): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const sig = crypto.createHmac("sha256", secret).update(String(exp)).digest("base64url");
  return `${exp}.${sig}`;
}

export function verifyToken(secret: string, token: string | undefined): boolean {
  if (!token) return false;
  const [expStr, sig] = token.split(".");
  if (!expStr || !sig) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now() / 1000) return false;
  const expected = crypto.createHmac("sha256", secret).update(expStr).digest("base64url");
  return safeEqual(sig, expected);
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

export function bySort<T extends { sortOrder: number; name?: string }>(a: T, b: T): number {
  return a.sortOrder - b.sortOrder || (a.name ?? "").localeCompare(b.name ?? "", "ja");
}

/** 品名比較用の正規化（全角半角・空白・記号の揺れを吸収） */
export function normalizeName(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[\s・･\-ー〜~（）()「」【】]/g, "")
    .toLowerCase();
}
