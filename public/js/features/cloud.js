/* Saved projects on the server (Cloudflare D1 through /api/sync): only the work, never the video.
   The sync key is made in this browser and kept here; the same key on another computer shows the same projects.
   Whoever has the key can open the projects, so it is shown to the person as something to keep private. */
const KEY_RE = /^[A-Za-z0-9]{32}$/;
export function makeKey(rand = n => crypto.getRandomValues(new Uint8Array(n))) {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789", b = rand(32);
  let k = ""; for (let i = 0; i < 32; i++) k += abc[b[i] % abc.length];
  return k;
}
export const validKey = k => KEY_RE.test(String(k || "").replace(/[\s-]/g, ""));
export const cleanKey = k => String(k || "").replace(/[\s-]/g, "");
// shown in groups of four so it is easier to copy by hand
export const showKey = k => cleanKey(k).replace(/(.{4})(?=.)/g, "$1-");
// a project id the server accepts (the local project key, without characters it does not allow)
export const pidFor = key => String(key).replace(/[^A-Za-z0-9:._\- ]/g, "_").slice(0, 200);

async function call(key, method, pid, body) {
  const r = await fetch("/api/sync" + (pid ? "?p=" + encodeURIComponent(pid) : ""), {
    method, body, headers: { "X-Sync-Key": cleanKey(key), ...(body ? { "Content-Type": "application/json" } : {}) },
  });
  if (r.status === 501) { const e = new Error("not set up"); e.code = 501; throw e; }
  if (!r.ok) { let m = "HTTP " + r.status; try { m = (await r.json()).error.message || m; } catch (e) {} const er = new Error(m); er.code = r.status; throw er; }
  return r;
}
export const list = async key => (await (await call(key, "GET")).json()).projects || [];
export const get = async (key, pid) => (await call(key, "GET", pid)).text();
export const put = (key, pid, text) => call(key, "PUT", pid, text);
export const remove = (key, pid) => call(key, "DELETE", pid);

// the Worker's limits per key (worker/index.js SYNC_PER_KEY and SYNC_MAX)
export const PER_KEY = 200, MAX_BYTES = 400 * 1024;
