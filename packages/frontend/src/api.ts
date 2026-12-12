const TOKEN_KEY = "mo.adminToken";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(t: string | null) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token && path.startsWith("/admin") ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401 && path.startsWith("/admin") && path !== "/admin/login") {
    setToken(null);
    window.dispatchEvent(new Event("mo:logout"));
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `エラー (${res.status})`);
  return data as T;
}

export function imageUrl(key?: string) {
  return key ? `/images/${key}` : undefined;
}

export function yen(n: number) {
  return `¥${n.toLocaleString("ja-JP")}`;
}
