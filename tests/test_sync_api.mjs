// The project sync API with a small in-memory stand-in for D1
import assert from "node:assert/strict";
import { syncApi } from "../worker/legacy.js";

function fakeDB() {
  const rows = new Map();
  const stmt = sql => ({ bind: (...a) => ({
    run: async () => { if (/^INSERT/.test(sql)) rows.set(a[0] + "|" + a[1], { owner: a[0], pid: a[1], name: a[2], body: a[3], size: a[4], updated: a[5] }); if (/^DELETE/.test(sql)) rows.delete(a[0] + "|" + a[1]); return {}; },
    first: async () => { if (/COUNT/.test(sql)) return { n: [...rows.values()].filter(r => r.owner === a[0] && r.pid !== a[1]).length }; return rows.get(a[0] + "|" + a[1]) || null; },
    all: async () => ({ results: [...rows.values()].filter(r => r.owner === a[0]).map(({ pid, name, size, updated }) => ({ pid, name, size, updated })) }),
  }), run: async () => ({}) });
  return { prepare: stmt, rows };
}
const env = { DB: fakeDB() }, KEY = "A".repeat(32), base = "https://x.dev/api/sync";
const call = (method, q = "", body, key = KEY) => syncApi(new Request(base + q, { method, body, headers: { "X-Sync-Key": key } }), new URL(base + q), env);

assert.equal((await syncApi(new Request(base), new URL(base), {})).status, 501, "no database: not set up");
assert.equal((await call("GET", "", undefined, "short")).status, 401, "a bad key is refused");
assert.equal((await call("PUT", "?p=a1", JSON.stringify({ name: "Predavanje 1", segs: [] }))).status, 200);
let list = await (await call("GET")).json();
assert.equal(list.projects.length, 1); assert.equal(list.projects[0].name, "Predavanje 1");
assert.ok(![...env.DB.rows.values()][0].owner.includes(KEY), "the key itself is not stored");
assert.equal(JSON.parse(await (await call("GET", "?p=a1")).text()).name, "Predavanje 1");
assert.equal((await call("GET", "", undefined, "B".repeat(32)).then(r => r.json())).projects.length, 0, "another key sees nothing");
assert.equal((await call("PUT", "?p=a2", "not json")).status, 400);
assert.equal((await call("PUT", "?p=a3", JSON.stringify({ x: "y".repeat(500 * 1024) }))).status, 413);
assert.equal((await call("DELETE", "?p=a1")).status, 200);
assert.equal((await call("GET", "?p=a1")).status, 404);
console.log("SYNC API tests passed");
