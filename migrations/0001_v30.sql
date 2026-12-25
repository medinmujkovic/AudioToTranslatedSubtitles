-- Subtitle Studio v30 tables. The Worker makes them by itself on first use (worker/db.ts);
-- this file is the same schema for reference or for: npx wrangler d1 execute subtitle-studio --remote --file migrations/0001_v30.sql

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, iters INTEGER NOT NULL,
  auth_hash TEXT NOT NULL, wrap TEXT NOT NULL, rwrap TEXT NOT NULL, rec_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user', plan TEXT NOT NULL DEFAULT 'free', limits TEXT, blocked INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL, last_seen INTEGER);

CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL);

CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS vault (user_id TEXT NOT NULL, id TEXT NOT NULL, meta TEXT NOT NULL, body TEXT NOT NULL, size INTEGER NOT NULL,
  updated INTEGER NOT NULL, PRIMARY KEY (user_id, id));

CREATE TABLE IF NOT EXISTS usage_daily (owner TEXT NOT NULL, day TEXT NOT NULL, asr_sec REAL NOT NULL DEFAULT 0, exports INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner, day));

CREATE TABLE IF NOT EXISTS attempts (k TEXT PRIMARY KEY, n INTEGER NOT NULL, since INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS ai_daily (owner TEXT NOT NULL, day TEXT NOT NULL, calls INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (owner, day));
