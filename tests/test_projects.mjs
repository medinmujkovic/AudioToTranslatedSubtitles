import assert from "node:assert/strict";
import * as P from "../public/legacy/js/features/projects.js";
// keys: the file name may hold colons, the length and the clip start come back as numbers
assert.deepEqual(P.parseKey("ss3:a:b.mp4:620:600"), { name: "a:b.mp4", full: 620, clipS: 60 });
assert.equal(P.parseKey("ss_set3"), null); assert.equal(P.parseKey("ss3:x"), null);
assert.equal(P.makeKey("p.mp4", 620.4, 60), "ss3:p.mp4:620:600");
// the list: newest first, broken entries skipped, what a card shows
const st = {
  "ss3:a.mp4:620:600": JSON.stringify({ segs: [{ src: "Dobar dan", tr: "Good day" }], scene: { format: "9:16" }, meta: { at: 1000, clipS: 60, clipE: 100, thumb: "data:image/jpeg;base64,xx" } }),
  "ss3:b.mp4:30:0": JSON.stringify({ segs: [], meta: { at: 5000 } }),
  "ss3:c.mp4:30:0": "{broken",
  "ss_style": "{}",
  "ss3:d.mp4:30:0": JSON.stringify({ segs: [], meta: { thumb: "javascript:alert(1)" } }),
};
const L = P.listProjects(Object.keys(st), k => st[k]);
assert.deepEqual(L.map(x => x.name), ["b.mp4", "a.mp4", "d.mp4"]);
assert.equal(L[1].first, "Good day"); assert.equal(L[1].n, 1); assert.equal(L[1].clipS, 60); assert.equal(L[1].format, "9:16");
assert.equal(L[2].thumb, "", "only picture data is used as a thumbnail");
// a project file goes out and comes back unchanged; other files are refused
const f = P.toFile("ss3:a.mp4:620:600", st["ss3:a.mp4:620:600"]);
const back = P.fromFile(f);
assert.equal(back.key, "ss3:a.mp4:620:600"); assert.deepEqual(JSON.parse(back.raw), JSON.parse(st["ss3:a.mp4:620:600"]));
assert.throws(() => P.fromFile("{}")); assert.throws(() => P.fromFile("not json"));
assert.throws(() => P.fromFile(JSON.stringify({ kind: P.FILE_KIND, key: "evil", data: { segs: [] } })));
assert.equal(P.ago(0, 5), ""); assert.equal(P.ago(1000, 1000 + 3 * 864e5), "prije 3 dana"); assert.equal(P.ago(1000, 1000 + 30e3, "en"), "just now");
console.log("PROJECTS tests passed");
