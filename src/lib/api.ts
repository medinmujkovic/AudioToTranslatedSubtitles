// A small client for the Worker's API. Errors come back as ApiError with the server's code (e.g. "wrong", "daily-limit").
export class ApiError extends Error { constructor(public status: number, message: string, public code = "") { super(message); } }

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(path, {
    method: opts.method || (opts.body !== undefined ? "POST" : "GET"),
    headers: opts.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    credentials: "same-origin",
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, (j && j.error && j.error.message) || r.statusText, (j && j.error && j.error.code) || "");
  return j as T;
}

export type Limits = { asrMin: number; maxProjects: number | null; maxHeight: number; watermark: boolean };
export type Me = { user: { id: string; email: string; role: "admin" | "user"; plan: "free" | "pro" } | null; accounts?: boolean; limits?: Limits;
  usage?: { day: string; asrSec: number; projects: number; bytes: number }; unlock?: { salt: string; iters: number; wrap: string } };
