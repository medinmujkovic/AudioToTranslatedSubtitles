import assert from "node:assert/strict";
import { cps, warnings, countMatches, replaceAll, shift, moveEdge, CPS_MAX } from "../public/js/captions.js";
import { peaks } from "../public/js/wave.js";

// reading speed
assert.equal(cps({ tr: "", s: 0, e: 2 }), 0);
assert.equal(cps({ tr: "abcd efgh", s: 0, e: 3 }), 3);
assert.equal(cps({ tr: "x", s: 1, e: 1 }), Infinity);
assert.equal(CPS_MAX, 20);

// warnings
const segs = [
  { s: 0, e: 2, tr: "Good day, everyone." },                                   // fine (19 chars in 2 s)
  { s: 2, e: 3, tr: "This line is far too long to read in one second." },       // fast
  { s: 3, e: 3.4, tr: "Hi" },                                                   // short
  { s: 4, e: 6, tr: "" },                                                       // empty
  { s: 5.5, e: 7, tr: "Overlaps the previous one." },                           // not itself overlapping, last
];
const w = warnings(segs);
assert.deepEqual(w[0], []);
assert.ok(w[1].includes("fast"));
assert.ok(w[2].includes("short"));
assert.deepEqual(w[3], ["empty"]);
assert.deepEqual(w[4], []);
// the 4th (empty) has e=6 and the 5th starts at 5.5 but empty ones do not warn about overlap, the 3rd one can:
const ov = warnings([{ s: 0, e: 3, tr: "one two three" }, { s: 2, e: 4, tr: "next caption here" }]);
assert.ok(ov[0].includes("overlap")); assert.deepEqual(ov[1], []);
// no text anywhere: no "empty" noise
assert.deepEqual(warnings([{ s: 0, e: 1, tr: "" }, { s: 1, e: 2, tr: "" }]), [[], []]);
// unsorted input keeps results aligned to the input order
const un = warnings([{ s: 5, e: 6, tr: "later" }, { s: 0, e: 6, tr: "early one long" }]);
assert.ok(un[1].includes("overlap")); assert.ok(!un[0].includes("overlap"));

// find and replace
const rs = [{ tr: "Marriage and marriage.", src: "brak" }, { tr: "No match", src: "Brak i brak" }];
assert.equal(countMatches(rs, "marriage"), 2);
assert.equal(countMatches(rs, "marriage", ["tr"], true), 1);
assert.equal(countMatches(rs, "brak", ["src"]), 3);
assert.equal(countMatches(rs, ""), 0);
assert.equal(replaceAll(rs, "marriage", "wedding"), 2);
assert.equal(rs[0].tr, "wedding and wedding.");
assert.equal(rs[1].tr, "No match");
assert.equal(replaceAll(rs, "a.b", "x"), 0);                 // special characters are literal
assert.equal(replaceAll([{ tr: "a.b" }], "a.b", "x"), 1);
assert.equal(replaceAll([{ tr: "cost $5" }], "$5", "$$"), 1); // "$" in the replacement stays as typed
assert.equal(replaceAll([{ tr: "cost $5" }], "$5", "$$") && true, true);
const dollar = [{ tr: "cost $5" }]; replaceAll(dollar, "$5", "$&"); assert.equal(dollar[0].tr, "cost $&");

// nudging and edges
assert.deepEqual(shift({ s: 1, e: 2 }, 0.5, 10), { s: 1.5, e: 2.5 });
assert.deepEqual(shift({ s: 0.2, e: 1.2 }, -1, 10), { s: 0, e: 1 });
assert.deepEqual(shift({ s: 8.5, e: 9.5 }, 3, 10), { s: 9, e: 10 });
assert.deepEqual(moveEdge({ s: 1, e: 3 }, "s", 5, 10), { s: 2.8, e: 3 });
assert.deepEqual(moveEdge({ s: 1, e: 3 }, "e", 0, 10), { s: 1, e: 1.2 });
assert.deepEqual(moveEdge({ s: 1, e: 3 }, "e", 99, 10), { s: 1, e: 10 });
assert.deepEqual(moveEdge({ s: 1, e: 3 }, "s", -4, 10), { s: 0, e: 3 });

// waveform
const sr = 16000, x = new Float32Array(sr * 4);
for (let i = 0; i < sr; i++) x[i] = 0.5 * Math.sin(i / 20);          // loud first second
for (let i = sr * 2; i < sr * 3; i++) x[i] = 0.05 * Math.sin(i / 20); // quiet third second
const p = peaks(x, sr, 0, 4, 8);
assert.equal(p.length, 8);
assert.ok(p[0] > 0.9 && p[1] > 0.9, "loud part fills the height");
assert.ok(p[2] === 0 && p[3] === 0, "silence stays flat");
assert.ok(p[4] > 0 && p[4] < 0.3, "quiet speech is visible but low");
assert.equal(peaks(null, sr, 0, 4, 5).length, 5);
assert.equal(peaks(x, sr, 10, 4, 5).every(v => v === 0), true);       // outside the audio
const win = peaks(x, sr, 2, 2, 4);                                      // window starting at 2 s
assert.ok(win[0] > 0 && win[2] === 0);
console.log("CAPTIONS ALL PASSED");
