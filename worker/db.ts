// The D1 database: tables are made on first use, so no command has to be run by hand after a deploy.
// The same statements are in migrations/0001_v30.sql for reference and for `wrangler d1 execute`.

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
     id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, iters INTEGER NOT NULL,
     auth_hash TEXT NOT NULL, wrap TEXT NOT NULL, rwrap TEXT NOT NULL, rec_hash TEXT NOT NULL,
     role TEXT NOT NULL DEFAULT 'user', plan TEXT NOT NULL DEFAULT 'free', limits TEXT, blocked INTEGER NOT NULL DEFAULT 0,
     created INTEGER NOT NULL, last_seen INTEGER)`,
  `CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS vault (user_id TEXT NOT NULL, id TEXT NOT NULL, meta TEXT NOT NULL, body TEXT NOT NULL, size INTEGER NOT NULL,
     updated INTEGER NOT NULL, PRIMARY KEY (user_id, id))`,
  `CREATE TABLE IF NOT EXISTS usage_daily (owner TEXT NOT NULL, day TEXT NOT NULL, asr_sec REAL NOT NULL DEFAULT 0, exports INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (owner, day))`,
  `CREATE TABLE IF NOT EXISTS attempts (k TEXT PRIMARY KEY, n INTEGER NOT NULL, since INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ai_daily (owner TEXT NOT NULL, day TEXT NOT NULL, calls INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (owner, day))`,
];

let ready = false;
export async function ensureSchema(db: D1Database) {
  if (ready) return;
  await db.batch(SCHEMA.map(s => db.prepare(s)));
  ready = true;
}

// today's date in UTC, the day the daily limits count in
export const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

export async function sha256hex(text: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export function randomToken(bytes = 32) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// equal-time comparison of two strings of hex digits
export function sameHex(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
