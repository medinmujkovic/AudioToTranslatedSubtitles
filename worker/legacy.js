// Subtitle Studio, the handlers kept from v29 (speech recognition, model files, the old sync key API).
// worker/index.ts imports them; see docs/ARCHITECTURE.md.
// One Worker serves the page (the files in ./public, which Cloudflare answers before this code runs) and a small API:
//   GET  /api/health   : {ok, hasAI}, used by the page to find out that the API is here
//   POST /api/asr      : speech recognition with Workers AI (Whisper large v3 turbo); GET on the same path is a health check too
//   GET  /api/hf/...   : only the Whisper model files from Hugging Face (the browser may not download them directly)
//   /api/sync          : saved projects in a Cloudflare D1 database (binding DB), under a personal sync key (see syncApi)
// Only the page of this same address may call the API. That keeps other sites from spending the free daily allowance,
// but it is not a lock: a program outside a browser can send any Origin header.

const MODEL = "@cf/openai/whisper-large-v3-turbo";
const MAX_CHARS = 6 * 1024 * 1024;   // about 4.5 MB of audio per request (the page sends pieces of 40 seconds)
const HF_ALLOWED = /^\/onnx-community\/whisper-(tiny|base|small)_timestamped\/resolve\/main\/[A-Za-z0-9_.\-\/]+$/;
const LIMIT_RE = /neuron|quota|allocation|limit|429/i;

export const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), {
  status,
  headers: { ...headers, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
});
export const fail = (status, message) => json({ error: { message } }, status);

// true when the request comes from the page of this same address
export function fromThisSite(req, url) {
  const origin = req.headers.get("Origin");
  if (origin) return origin === url.origin;
  return req.headers.get("Sec-Fetch-Site") === "same-origin";
}

export async function recognise(req, url, env) {
  if (!fromThisSite(req, url)) return fail(403, "This address is not allowed.");
  if (!env.AI) return fail(500, "The Workers AI binding is missing (variable name AI).");
  if (Number(req.headers.get("Content-Length") || 0) > MAX_CHARS) return fail(413, "The audio piece is too large.");
  // the body is the audio as base64 text (the page sends a WAV file), passed on as it is: no work for the Worker's processor
  const audio = (await req.text()).trim();
  if (!audio) return fail(400, "No audio.");
  if (audio.length > MAX_CHARS) return fail(413, "The audio piece is too large.");
  const lang = url.searchParams.get("language") || "";
  const input = { audio, task: "transcribe" };
  if (/^[a-z]{2,3}$/.test(lang)) input.language = lang;
  // a short list of names and terms that helps the model to spell them right (optional)
  const prompt = (url.searchParams.get("prompt") || "").slice(0, 400);
  if (prompt) input.initial_prompt = prompt;
  try {
    let out;
    try { out = await env.AI.run(MODEL, input); }
    catch (e) {
      // if the model does not accept the list of terms, try once more without it
      if (!prompt || LIMIT_RE.test(String((e && e.message) || e))) throw e;
      delete input.initial_prompt;
      out = await env.AI.run(MODEL, input);
    }
    return json(out);
  } catch (e) {
    const msg = String((e && e.message) || e);
    // when the free daily allowance is used up, the error says so: report it as "too many requests"
    return fail(LIMIT_RE.test(msg) ? 429 : 502, msg.slice(0, 300));
  }
}

export async function modelFile(req, url) {
  if (req.method !== "GET" && req.method !== "HEAD") return fail(405, "Method not allowed.");
  const path = url.pathname.slice("/api/hf".length);
  if (!HF_ALLOWED.test(path) || path.includes("..")) return fail(403, "Not allowed.");
  const headers = new Headers();
  const range = req.headers.get("Range");
  if (range) headers.set("Range", range);
  const r = await fetch("https://huggingface.co" + path, { method: req.method, headers, redirect: "follow" });
  const out = new Headers(r.headers);
  out.delete("set-cookie");
  out.set("Cache-Control", "public, max-age=86400");
  return new Response(r.body, { status: r.status, headers: out });
}

/* ---------- saved projects on the server ----------
   A project is the work only (captions, translations, look, times), never the video. It is kept under a personal sync
   key that the page makes (32 random letters and digits); whoever has the key can open those projects, so it works
   like a password. The server keeps only a SHA-256 hash of the key. Without the D1 binding "DB" the API answers 501.
   GET    /api/sync            : the list of the key's projects (name, size, time)
   GET    /api/sync?p=<id>     : one project
   PUT    /api/sync?p=<id>     : saves one project (JSON, at most 400 KB; at most 200 projects per key)
   DELETE /api/sync?p=<id>     : deletes one project
   The key goes in the header X-Sync-Key. */
const SYNC_MAX = 400 * 1024, SYNC_PER_KEY = 200, KEY_RE = /^[A-Za-z0-9]{32}$/, PID_RE = /^[A-Za-z0-9:._\- ]{1,200}$/;
async function sha256(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}
let syncReady = false;
async function syncTable(db) {
  if (syncReady) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS projects (owner TEXT NOT NULL, pid TEXT NOT NULL, name TEXT, body TEXT NOT NULL, size INTEGER, updated INTEGER, PRIMARY KEY (owner, pid))").run();
  syncReady = true;
}
export async function syncApi(req, url, env) {
  if (!env.DB) return fail(501, "Saving on the server is not set up (no D1 database bound as DB).");
  const key = req.headers.get("X-Sync-Key") || "";
  if (!KEY_RE.test(key)) return fail(401, "A valid sync key is needed.");
  const owner = await sha256("subtitle-studio:" + key), pid = url.searchParams.get("p");
  await syncTable(env.DB);
  if (req.method === "GET" && !pid) {
    const r = await env.DB.prepare("SELECT pid, name, size, updated FROM projects WHERE owner = ? ORDER BY updated DESC LIMIT ?").bind(owner, SYNC_PER_KEY).all();
    return json({ ok: true, projects: r.results || [] });
  }
  if (!pid || !PID_RE.test(pid)) return fail(400, "A project id is needed.");
  if (req.method === "GET") {
    const row = await env.DB.prepare("SELECT body, updated FROM projects WHERE owner = ? AND pid = ?").bind(owner, pid).first();
    return row ? new Response(row.body, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } }) : fail(404, "No such project.");
  }
  if (req.method === "DELETE") { await env.DB.prepare("DELETE FROM projects WHERE owner = ? AND pid = ?").bind(owner, pid).run(); return json({ ok: true }); }
  if (req.method === "PUT") {
    const body = await req.text();
    if (body.length > SYNC_MAX) return fail(413, "The project is too big to save on the server.");
    let name = "";
    try { const j = JSON.parse(body); name = String((j && j.name) || "").slice(0, 120); } catch (e) { return fail(400, "The project is not valid JSON."); }
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner = ? AND pid <> ?").bind(owner, pid).first();
    if (n && n.n >= SYNC_PER_KEY) return fail(409, "This key already has the most projects allowed.");
    await env.DB.prepare("INSERT INTO projects (owner, pid, name, body, size, updated) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(owner, pid) DO UPDATE SET name = excluded.name, body = excluded.body, size = excluded.size, updated = excluded.updated")
      .bind(owner, pid, name, body, body.length, Date.now()).run();
    return json({ ok: true });
  }
  return fail(405, "Method not allowed.");
}

// v30: the routes are in worker/index.ts; this object stays for the old tests
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (p === "/api/health") return json({ ok: true, hasAI: !!env.AI });
    if (p === "/api/asr") {
      if (req.method === "GET") return json({ ok: true, hasAI: !!env.AI });
      if (req.method === "POST") return recognise(req, url, env);
      return fail(405, "Method not allowed.");
    }
    if (p.startsWith("/api/hf/")) return modelFile(req, url);
    if (p === "/api/sync") { if (!fromThisSite(req, url)) return fail(403, "This address is not allowed."); return syncApi(req, url, env); }
    if (p.startsWith("/api/")) return fail(404, "Not found.");
    // anything else is a page file; Cloudflare normally answers those before this code runs
    return env.ASSETS ? env.ASSETS.fetch(req) : new Response("Not found", { status: 404 });
  },
};
