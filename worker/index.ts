// Subtitle Studio, the Cloudflare Worker: the API under /api, and the page files (./dist) for everything else.
// The routes are listed in docs/ARCHITECTURE.md. Accounts are "zero knowledge": the browser derives the password check and
// the project key itself, so the server never sees a password and can never read a project.
import { Hono, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { recognise, modelFile, syncApi, fromThisSite } from "./legacy.js";
import { ensureSchema, today, sha256hex, randomToken, sameHex } from "./db";
import { getConfig, setConfig, userPlan, type Config } from "./plans";

export type Env = { AI?: any; DB?: D1Database; ASSETS?: Fetcher; ADMIN_EMAIL?: string; SECRET?: string };
type User = { id: string; email: string; role: string; plan: string; limits: string | null; blocked: number };
type Vars = { user: User | null; cfg: Config };
type C = Context<{ Bindings: Env; Variables: Vars }>;

const COOKIE = "ss_session", DAY = 86400e3, SESSION_DAYS = 30, MAX_PROJECT = 600 * 1024, MAX_META = 4096;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/, HEX64 = /^[0-9a-f]{64}$/, B64 = /^[A-Za-z0-9+/=_-]+$/;
const ITERS = 310000;

const app = new Hono<{ Bindings: Env; Variables: Vars }>();
const err = (c: C, status: number, message: string, code = "") => c.json({ error: { message, code } }, status as any);

// every /api request: the database, the settings and the signed-in user (if any)
app.use("/api/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.set("user", null);
  if (c.env.DB) {
    await ensureSchema(c.env.DB);
    c.set("cfg", await getConfig(c.env.DB));
    const tok = getCookie(c, COOKIE);
    if (tok) {
      const u = await c.env.DB.prepare("SELECT u.id, u.email, u.role, u.plan, u.limits, u.blocked FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ?")
        .bind(await sha256hex(tok), Date.now()).first<User>();
      if (u && !u.blocked) c.set("user", u);
    }
  }
  // changes come only from the page of this same address (with the SameSite cookie this blocks other sites)
  if (c.req.method !== "GET" && c.req.method !== "HEAD" && !fromThisSite(c.req.raw, new URL(c.req.url))) return err(c, 403, "This address is not allowed.");
  await next();
});
const needDb = (c: C) => (c.env.DB ? null : err(c, 501, "Accounts are not set up (no D1 database bound as DB).", "no-db"));
const needUser = (c: C) => needDb(c) || (c.get("user") ? null : err(c, 401, "Please sign in.", "auth"));
const needAdmin = (c: C) => needUser(c) || (c.get("user")!.role === "admin" ? null : err(c, 403, "Administrators only.", "admin"));

/* ---------- health, config ---------- */
app.get("/api/health", c => c.json({ ok: true, hasAI: !!c.env.AI, accounts: !!c.env.DB }));
app.get("/api/config", c => {
  const cfg = c.get("cfg");
  return c.json(cfg ? { free: cfg.free, pro: cfg.pro, proEnabled: cfg.proEnabled, guestMin: cfg.guestMin, guestAi: cfg.guestAi, registrationOpen: cfg.registrationOpen } : { accounts: false });
});

/* ---------- accounts ---------- */
const cleanEmail = (e: unknown) => String(e || "").trim().toLowerCase();
async function fakeSalt(c: C, email: string) { return (await sha256hex((c.env.SECRET || "subtitle-studio") + ":salt:" + email)).slice(0, 32); }
// too many failed tries from one key (an e-mail or a network address) in 15 minutes
async function tooMany(db: D1Database, k: string, add: boolean) {
  const now = Date.now(), r = await db.prepare("SELECT n, since FROM attempts WHERE k = ?").bind(k).first<{ n: number; since: number }>();
  const fresh = !r || now - r.since > 15 * 60e3;
  if (add) await db.prepare("INSERT INTO attempts (k, n, since) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN ? THEN 1 ELSE n + 1 END, since = CASE WHEN ? THEN ? ELSE since END")
    .bind(k, now, fresh ? 1 : 0, fresh ? 1 : 0, now).run();
  return !fresh && r!.n >= 8;
}
const ipKey = async (c: C) => "ip:" + (await sha256hex((c.env.SECRET || "ss") + (c.req.header("CF-Connecting-IP") || "local"))).slice(0, 32);
async function startSession(c: C, userId: string) {
  const tok = randomToken(), now = Date.now();
  await c.env.DB!.prepare("INSERT INTO sessions (token_hash, user_id, created, expires) VALUES (?, ?, ?, ?)").bind(await sha256hex(tok), userId, now, now + SESSION_DAYS * DAY).run();
  await c.env.DB!.prepare("UPDATE users SET last_seen = ? WHERE id = ?").bind(now, userId).run();
  setCookie(c, COOKIE, tok, { httpOnly: true, secure: new URL(c.req.url).protocol === "https:", sameSite: "Lax", path: "/", maxAge: SESSION_DAYS * 86400 });
}
const okB64 = (s: unknown, max: number) => typeof s === "string" && s.length > 10 && s.length <= max && B64.test(s);

// the salt and the number of rounds for an e-mail (a made-up salt for an unknown e-mail, so the answer does not tell who has an account)
app.get("/api/auth/salt", async c => {
  const bad = needDb(c); if (bad) return bad;
  const email = cleanEmail(c.req.query("email"));
  if (!EMAIL_RE.test(email)) return err(c, 400, "Invalid e-mail.");
  const u = await c.env.DB!.prepare("SELECT salt, iters FROM users WHERE email = ?").bind(email).first<{ salt: string; iters: number }>();
  return c.json(u ? { salt: u.salt, iters: u.iters } : { salt: await fakeSalt(c, email), iters: ITERS });
});

app.post("/api/auth/register", async c => {
  const bad = needDb(c); if (bad) return bad;
  const cfg = c.get("cfg"), b = await c.req.json().catch(() => ({} as any)), email = cleanEmail(b.email);
  if (!cfg.registrationOpen) return err(c, 403, "Registration is closed.", "closed");
  if (!EMAIL_RE.test(email)) return err(c, 400, "Invalid e-mail.", "email");
  if (!/^[0-9a-f]{32}$/.test(b.salt || "") || !HEX64.test(b.auth || "") || !HEX64.test(b.recAuth || "") || !okB64(b.wrap, 200) || !okB64(b.rwrap, 200))
    return err(c, 400, "Invalid registration data.");
  if (await tooMany(c.env.DB!, await ipKey(c), true)) return err(c, 429, "Too many tries. Wait 15 minutes.", "slow");
  const exists = await c.env.DB!.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first();
  if (exists) return err(c, 409, "An account with this e-mail already exists.", "exists");
  const first = !(await c.env.DB!.prepare("SELECT 1 FROM users LIMIT 1").first());
  const admin = c.env.ADMIN_EMAIL ? cleanEmail(c.env.ADMIN_EMAIL) === email : first;
  const id = crypto.randomUUID();
  await c.env.DB!.prepare("INSERT INTO users (id, email, salt, iters, auth_hash, wrap, rwrap, rec_hash, role, plan, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, email, b.salt, ITERS, await sha256hex(b.auth), b.wrap, b.rwrap, await sha256hex(b.recAuth), admin ? "admin" : "user", admin ? "pro" : "free", Date.now()).run();
  await startSession(c, id);
  return c.json({ ok: true });
});

app.post("/api/auth/login", async c => {
  const bad = needDb(c); if (bad) return bad;
  const b = await c.req.json().catch(() => ({} as any)), email = cleanEmail(b.email);
  if (!EMAIL_RE.test(email) || !HEX64.test(b.auth || "")) return err(c, 400, "Invalid sign-in data.");
  if (await tooMany(c.env.DB!, "e:" + email, false)) return err(c, 429, "Too many tries. Wait 15 minutes.", "slow");
  const u = await c.env.DB!.prepare("SELECT id, auth_hash, blocked, wrap FROM users WHERE email = ?").bind(email).first<any>();
  if (!u || !sameHex(u.auth_hash, await sha256hex(b.auth))) { await tooMany(c.env.DB!, "e:" + email, true); return err(c, 401, "Wrong e-mail or password.", "wrong"); }
  if (u.blocked) return err(c, 403, "This account is blocked.", "blocked");
  await startSession(c, u.id);
  return c.json({ ok: true, wrap: u.wrap });
});

app.post("/api/auth/logout", async c => {
  const tok = getCookie(c, COOKIE);
  if (tok && c.env.DB) await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256hex(tok)).run();
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({ ok: true });
});

// who is signed in, with the plan, today's use and what is needed to unlock the projects again after a reload
app.get("/api/auth/me", async c => {
  const u = c.get("user");
  if (!u) return c.json({ user: null, accounts: !!c.env.DB });
  const cfg = c.get("cfg"), plan = userPlan(cfg, u.plan, u.limits);
  const row = await c.env.DB!.prepare("SELECT salt, iters, wrap FROM users WHERE id = ?").bind(u.id).first<any>();
  const use = await c.env.DB!.prepare("SELECT asr_sec FROM usage_daily WHERE owner = ? AND day = ?").bind(u.id, today()).first<{ asr_sec: number }>();
  const n = await c.env.DB!.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS b FROM vault WHERE user_id = ?").bind(u.id).first<{ n: number; b: number }>();
  return c.json({ user: { id: u.id, email: u.email, role: u.role, plan: u.plan }, limits: plan, usage: { day: today(), asrSec: use ? use.asr_sec : 0, projects: n!.n, bytes: n!.b },
    unlock: { salt: row.salt, iters: row.iters, wrap: row.wrap } });
});

// a new password while signed in: the old one is checked again
app.post("/api/auth/password", async c => {
  const bad = needUser(c); if (bad) return bad;
  const b = await c.req.json().catch(() => ({} as any)), u = c.get("user")!;
  if (!HEX64.test(b.oldAuth || "") || !/^[0-9a-f]{32}$/.test(b.salt || "") || !HEX64.test(b.auth || "") || !okB64(b.wrap, 200)) return err(c, 400, "Invalid data.");
  const r = await c.env.DB!.prepare("SELECT auth_hash FROM users WHERE id = ?").bind(u.id).first<any>();
  if (!sameHex(r.auth_hash, await sha256hex(b.oldAuth))) return err(c, 401, "The current password is wrong.", "wrong");
  await c.env.DB!.prepare("UPDATE users SET salt = ?, auth_hash = ?, wrap = ? WHERE id = ?").bind(b.salt, await sha256hex(b.auth), b.wrap, u.id).run();
  await c.env.DB!.prepare("DELETE FROM sessions WHERE user_id = ?").bind(u.id).run();
  await startSession(c, u.id);
  return c.json({ ok: true });
});

// a forgotten password: the recovery key proves who it is, and unlocks the project key; the projects stay readable
app.post("/api/auth/recover/start", async c => {
  const bad = needDb(c); if (bad) return bad;
  const b = await c.req.json().catch(() => ({} as any)), email = cleanEmail(b.email);
  if (!EMAIL_RE.test(email) || !HEX64.test(b.recAuth || "")) return err(c, 400, "Invalid data.");
  if (await tooMany(c.env.DB!, "r:" + email, false)) return err(c, 429, "Too many tries. Wait 15 minutes.", "slow");
  const u = await c.env.DB!.prepare("SELECT rec_hash, rwrap FROM users WHERE email = ?").bind(email).first<any>();
  if (!u || !sameHex(u.rec_hash, await sha256hex(b.recAuth))) { await tooMany(c.env.DB!, "r:" + email, true); return err(c, 401, "The e-mail or the recovery key is wrong.", "wrong"); }
  return c.json({ rwrap: u.rwrap });
});
app.post("/api/auth/recover/finish", async c => {
  const bad = needDb(c); if (bad) return bad;
  const b = await c.req.json().catch(() => ({} as any)), email = cleanEmail(b.email);
  if (!EMAIL_RE.test(email) || !HEX64.test(b.recAuth || "") || !/^[0-9a-f]{32}$/.test(b.salt || "") || !HEX64.test(b.auth || "") || !okB64(b.wrap, 200)) return err(c, 400, "Invalid data.");
  const u = await c.env.DB!.prepare("SELECT id, rec_hash, blocked FROM users WHERE email = ?").bind(email).first<any>();
  if (!u || !sameHex(u.rec_hash, await sha256hex(b.recAuth))) return err(c, 401, "The e-mail or the recovery key is wrong.", "wrong");
  if (u.blocked) return err(c, 403, "This account is blocked.", "blocked");
  await c.env.DB!.prepare("UPDATE users SET salt = ?, auth_hash = ?, wrap = ? WHERE id = ?").bind(b.salt, await sha256hex(b.auth), b.wrap, u.id).run();
  await c.env.DB!.prepare("DELETE FROM sessions WHERE user_id = ?").bind(u.id).run();
  await startSession(c, u.id);
  return c.json({ ok: true });
});

// the person deletes their own account and all their projects
app.post("/api/auth/delete", async c => {
  const bad = needUser(c); if (bad) return bad;
  const b = await c.req.json().catch(() => ({} as any)), u = c.get("user")!;
  const r = await c.env.DB!.prepare("SELECT auth_hash FROM users WHERE id = ?").bind(u.id).first<any>();
  if (!HEX64.test(b.auth || "") || !sameHex(r.auth_hash, await sha256hex(b.auth))) return err(c, 401, "The password is wrong.", "wrong");
  await deleteUser(c.env.DB!, u.id);
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({ ok: true });
});
async function deleteUser(db: D1Database, id: string) {
  await db.batch([db.prepare("DELETE FROM vault WHERE user_id = ?").bind(id), db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
    db.prepare("DELETE FROM usage_daily WHERE owner = ?").bind(id), db.prepare("DELETE FROM ai_daily WHERE owner = ?").bind(id), db.prepare("DELETE FROM users WHERE id = ?").bind(id)]);
}

/* ---------- projects (encrypted in the browser; the server keeps only ciphertext) ---------- */
app.get("/api/projects", async c => {
  const bad = needUser(c); if (bad) return bad;
  const r = await c.env.DB!.prepare("SELECT id, meta, size, updated FROM vault WHERE user_id = ? ORDER BY updated DESC").bind(c.get("user")!.id).all();
  return c.json({ projects: r.results || [] });
});
app.get("/api/projects/:id", async c => {
  const bad = needUser(c); if (bad) return bad;
  const id = c.req.param("id"); if (!HEX64.test(id)) return err(c, 400, "Invalid id.");
  const r = await c.env.DB!.prepare("SELECT meta, body, updated FROM vault WHERE user_id = ? AND id = ?").bind(c.get("user")!.id, id).first();
  return r ? c.json(r) : err(c, 404, "No such project.");
});
app.put("/api/projects/:id", async c => {
  const bad = needUser(c); if (bad) return bad;
  const id = c.req.param("id"), u = c.get("user")!, plan = userPlan(c.get("cfg"), u.plan, u.limits);
  if (!HEX64.test(id)) return err(c, 400, "Invalid id.");
  const b = await c.req.json().catch(() => ({} as any));
  if (!okB64(b.meta, MAX_META) || !okB64(b.body, MAX_PROJECT)) return err(c, 413, "The project is too big to save on the server.", "size");
  const n = await c.env.DB!.prepare("SELECT COUNT(*) AS n FROM vault WHERE user_id = ? AND id <> ?").bind(u.id, id).first<{ n: number }>();
  if (plan.maxProjects !== null && n!.n >= plan.maxProjects) return err(c, 409, "Your plan's project limit is reached.", "limit");
  await c.env.DB!.prepare("INSERT INTO vault (user_id, id, meta, body, size, updated) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, id) DO UPDATE SET meta = excluded.meta, body = excluded.body, size = excluded.size, updated = excluded.updated")
    .bind(u.id, id, b.meta, b.body, b.body.length + b.meta.length, Date.now()).run();
  return c.json({ ok: true });
});
app.delete("/api/projects/:id", async c => {
  const bad = needUser(c); if (bad) return bad;
  await c.env.DB!.prepare("DELETE FROM vault WHERE user_id = ? AND id = ?").bind(c.get("user")!.id, c.req.param("id")).run();
  return c.json({ ok: true });
});

/* ---------- speech recognition with the daily limit ---------- */
// the owner of the minutes: the account, or for guests a hash of the network address
async function minutesOwner(c: C) { const u = c.get("user"); return u ? { owner: u.id, limitSec: userPlan(c.get("cfg"), u.plan, u.limits).asrMin * 60 } : { owner: await ipKey(c), limitSec: c.get("cfg").guestMin * 60 }; }
app.get("/api/usage", async c => {
  if (!c.env.DB) return c.json({ accounts: false });
  const { owner, limitSec } = await minutesOwner(c);
  // now and then, usage older than 90 days and old sign-in tries are removed (the privacy policy promises it)
  if (Math.random() < 0.02) await c.env.DB.batch([c.env.DB.prepare("DELETE FROM usage_daily WHERE day < ?").bind(today(Date.now() - 90 * DAY)),
    c.env.DB.prepare("DELETE FROM ai_daily WHERE day < ?").bind(today(Date.now() - 90 * DAY)),
    c.env.DB.prepare("DELETE FROM attempts WHERE since < ?").bind(Date.now() - DAY), c.env.DB.prepare("DELETE FROM sessions WHERE expires < ?").bind(Date.now())]);
  const r = await c.env.DB.prepare("SELECT asr_sec FROM usage_daily WHERE owner = ? AND day = ?").bind(owner, today()).first<{ asr_sec: number }>();
  return c.json({ day: today(), asrSec: r ? r.asr_sec : 0, limitSec, guest: !c.get("user") });
});
app.get("/api/asr", c => c.json({ ok: true, hasAI: !!c.env.AI }));
app.post("/api/asr", async c => {
  const url = new URL(c.req.url);
  if (!c.env.DB) return recognise(c.req.raw, url, c.env);
  const { owner, limitSec } = await minutesOwner(c), day = today();
  const r = await c.env.DB.prepare("SELECT asr_sec FROM usage_daily WHERE owner = ? AND day = ?").bind(owner, day).first<{ asr_sec: number }>();
  if ((r ? r.asr_sec : 0) >= limitSec) return err(c, 429, "Today's free speech recognition minutes are used up. Use your own Groq or Gemini key, or the computer, or come back tomorrow.", "daily-limit");
  // the body is a 16 kHz, 16-bit mono WAV file as base64 text: 4 characters are 3 bytes, a second is 32000 bytes
  const req = c.req.raw.clone(), len = (await req.text()).trim().length, sec = Math.max(1, (len * 0.75 - 44) / 32000);
  const res = await recognise(c.req.raw, url, c.env);
  if (res.ok) await c.env.DB.prepare("INSERT INTO usage_daily (owner, day, asr_sec) VALUES (?, ?, ?) ON CONFLICT(owner, day) DO UPDATE SET asr_sec = asr_sec + excluded.asr_sec").bind(owner, day, sec).run();
  return res;
});
/* ---------- the language model for titles, descriptions, clip scores and text corrections, with a daily number of requests ---------- */
// Only the text the page sends (captions) reaches the model; nothing is kept apart from the count of requests.
const AI_MODELS = ["@cf/meta/llama-3.1-8b-instruct", "@cf/meta/llama-3.2-3b-instruct"];
app.post("/api/ai", async c => {
  if (!c.env.AI) return err(c, 501, "The server has no language model.", "no-ai");
  const body: any = await c.req.json().catch(() => null), prompt = String((body && body.prompt) || "").slice(0, 14000);
  if (!prompt.trim()) return err(c, 400, "Empty request.", "empty");
  const u = c.get("user"), day = today();
  let owner = "", limit = 0;
  if (c.env.DB) {
    owner = u ? u.id : await ipKey(c);
    limit = u ? userPlan(c.get("cfg"), u.plan, u.limits).aiDay : c.get("cfg").guestAi;
    const r = await c.env.DB.prepare("SELECT calls FROM ai_daily WHERE owner = ? AND day = ?").bind(owner, day).first<{ calls: number }>();
    if ((r ? r.calls : 0) >= limit) return err(c, 429, "Today's AI requests are used up.", "daily-limit");
  }
  let text = "", last = "";
  for (const model of AI_MODELS) {
    try {
      const r: any = await c.env.AI.run(model, { messages: [{ role: "system", content: "You help video creators. Follow the requested reply format exactly and write nothing else." }, { role: "user", content: prompt }], max_tokens: 1200, temperature: 0.4 });
      text = String((r && (r.response ?? r.result?.response)) || "").trim();
      if (text) break;
    } catch (e: any) { last = String(e && e.message || e); }
  }
  if (!text) return err(c, 502, "The language model did not answer. " + last.slice(0, 200), "ai-failed");
  if (c.env.DB) await c.env.DB.prepare("INSERT INTO ai_daily (owner, day, calls) VALUES (?, ?, 1) ON CONFLICT(owner, day) DO UPDATE SET calls = calls + 1").bind(owner, day).run();
  return c.json({ text });
});
/* ---------- free outside services that do not allow calls from a browser page (DeepL) or whose files need CORS (Pexels, Freesound) ----------
   Only these hosts, only from this site, and the person's own key passes through without being stored. */
const EXT_HOSTS = new Set(["api-free.deepl.com", "api.deepl.com", "api.pexels.com", "images.pexels.com", "videos.pexels.com", "freesound.org", "cdn.freesound.org"]);
app.all("/api/ext/:host/*", async c => {
  const host = c.req.param("host"), u = new URL(c.req.url);
  if (!EXT_HOSTS.has(host)) return err(c, 404, "Unknown service.", "ext-host");
  if (!fromThisSite(c.req.raw, u)) return err(c, 403, "This address is not allowed.", "origin");
  if (!["GET", "POST"].includes(c.req.method)) return err(c, 405, "Method not allowed.", "method");
  const path = u.pathname.slice(("/api/ext/" + host).length) || "/";
  const target = "https://" + host + path + u.search, h = new Headers();
  const auth = c.req.header("X-Ext-Auth"); if (auth) h.set("Authorization", auth.slice(0, 300));
  const ct = c.req.header("Content-Type"); if (ct) h.set("Content-Type", ct);
  h.set("User-Agent", "SubtitleStudio/3.1");
  const r = await fetch(target, { method: c.req.method, headers: h, body: c.req.method === "POST" ? await c.req.arrayBuffer() : undefined, redirect: "follow" });
  // a redirect may only end on one of the same hosts (Pexels and Freesound send files from their own CDNs)
  if (!EXT_HOSTS.has(new URL(r.url).hostname)) return err(c, 502, "The service answered from an unexpected address.", "ext-redirect");
  const out = new Headers();
  for (const k of ["Content-Type", "Content-Length", "Cache-Control"]) { const v = r.headers.get(k); if (v) out.set(k, v); }
  out.set("X-Content-Type-Options", "nosniff");
  return new Response(r.body, { status: r.status, headers: out });
});
app.all("/api/hf/*", c => modelFile(c.req.raw, new URL(c.req.url)));
app.all("/api/sync", c => syncApi(c.req.raw, new URL(c.req.url), c.env));

/* ---------- administration: users, plans, limits; never the content of projects ---------- */
app.get("/api/admin/stats", async c => {
  const bad = needAdmin(c); if (bad) return bad;
  const db = c.env.DB!, d = today();
  const [u, act, asr, pr] = await db.batch([
    db.prepare("SELECT COUNT(*) AS n, SUM(plan = 'pro') AS pro, SUM(blocked) AS blocked FROM users"),
    db.prepare("SELECT COUNT(*) AS n FROM users WHERE last_seen > ?").bind(Date.now() - DAY),
    db.prepare("SELECT COALESCE(SUM(asr_sec), 0) AS s, SUM(owner LIKE 'ip:%') AS guests FROM usage_daily WHERE day = ?").bind(d),
    db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS b FROM vault"),
  ]);
  return c.json({ users: u.results[0], activeToday: (act.results[0] as any).n, asr: asr.results[0], projects: pr.results[0], config: c.get("cfg") });
});
app.get("/api/admin/users", async c => {
  const bad = needAdmin(c); if (bad) return bad;
  const q = "%" + (c.req.query("q") || "").toLowerCase().slice(0, 80) + "%";
  const r = await c.env.DB!.prepare(`SELECT u.id, u.email, u.role, u.plan, u.limits, u.blocked, u.created, u.last_seen,
      (SELECT COUNT(*) FROM vault v WHERE v.user_id = u.id) AS projects, (SELECT COALESCE(SUM(size), 0) FROM vault v WHERE v.user_id = u.id) AS bytes,
      (SELECT asr_sec FROM usage_daily d WHERE d.owner = u.id AND d.day = ?) AS asr_today
    FROM users u WHERE u.email LIKE ? ORDER BY u.created DESC LIMIT 500`).bind(today(), q).all();
  return c.json({ users: r.results || [] });
});
app.patch("/api/admin/users/:id", async c => {
  const bad = needAdmin(c); if (bad) return bad;
  const id = c.req.param("id"), b = await c.req.json().catch(() => ({} as any)), me = c.get("user")!;
  const sets: string[] = [], vals: any[] = [];
  if (b.plan === "free" || b.plan === "pro") { sets.push("plan = ?"); vals.push(b.plan); }
  if (typeof b.blocked === "boolean") { if (id === me.id && b.blocked) return err(c, 400, "You cannot block yourself."); sets.push("blocked = ?"); vals.push(b.blocked ? 1 : 0); }
  if (b.role === "admin" || b.role === "user") { if (id === me.id && b.role === "user") return err(c, 400, "You cannot take away your own administrator role."); sets.push("role = ?"); vals.push(b.role); }
  if ("limits" in b) {
    const l = b.limits && typeof b.limits === "object" ? { ...(Number.isFinite(+b.limits.asrMin) ? { asrMin: +b.limits.asrMin } : {}), ...("maxProjects" in b.limits ? { maxProjects: b.limits.maxProjects === null ? null : +b.limits.maxProjects } : {}) } : null;
    sets.push("limits = ?"); vals.push(l && Object.keys(l).length ? JSON.stringify(l) : null);
  }
  if (!sets.length) return err(c, 400, "Nothing to change.");
  await c.env.DB!.prepare(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`).bind(...vals, id).run();
  if (b.blocked === true) await c.env.DB!.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id).run();
  return c.json({ ok: true });
});
app.delete("/api/admin/users/:id", async c => {
  const bad = needAdmin(c); if (bad) return bad;
  if (c.req.param("id") === c.get("user")!.id) return err(c, 400, "Delete your own account from your account page.");
  await deleteUser(c.env.DB!, c.req.param("id"));
  return c.json({ ok: true });
});
app.get("/api/admin/settings", c => needAdmin(c) || c.json(c.get("cfg")));
app.put("/api/admin/settings", async c => {
  const bad = needAdmin(c); if (bad) return bad;
  return c.json(await setConfig(c.env.DB!, await c.req.json().catch(() => ({}))));
});

app.all("/api/*", c => err(c, 404, "Not found."));
// everything else is the page; addresses like /editor or /admin get index.html (the app routes them in the browser)
app.all("*", c => (c.env.ASSETS ? c.env.ASSETS.fetch(c.req.raw) : new Response("Not found", { status: 404 })));

export default app;
