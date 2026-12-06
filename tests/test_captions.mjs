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

// ---- auto fix
import { autoFix, cutRange } from "../public/js/captions.js";
{
  const before = [
    { s: 0, e: 3, tr: "one two three" },                                  // overlaps the next
    { s: 2, e: 4, tr: "second caption text" },                           // fine after the cut
    { s: 4.1, e: 4.4, tr: "Too short" },                                 // short, free time after it
    { s: 9, e: 9.5, tr: "This sentence is much too long to read in half a second" }, // fast, free time before and after
    { s: 20, e: 21, tr: "" },                                            // empty stays
  ];
  const copy = JSON.stringify(before);
  const r = autoFix(before, 30);
  assert.equal(JSON.stringify(before), copy, "the input is not changed");
  assert.equal(r.segs.length, 5);
  for (let i = 0; i + 1 < r.segs.length; i++) assert.ok(r.segs[i].e <= r.segs[i + 1].s + 1e-6, "no overlaps left");
  assert.ok(r.segs[0].e <= 2.0001, "the earlier caption was cut where the next begins");
  assert.ok(r.segs[2].e - r.segs[2].s >= 0.7 - 1e-6, "short caption stretched");
  assert.ok(r.segs[3].e - r.segs[3].s >= r.segs[3].tr.length / 20 - 1e-6, "fast caption stretched");
  assert.ok(r.segs[3].s >= r.segs[2].e, "stretching before does not run into the previous caption");
  assert.equal(r.left, 0); assert.ok(r.total >= 3);
  assert.deepEqual(r.segs.map(g => g.tr), ["one two three", "second caption text", "Too short", "This sentence is much too long to read in half a second", ""], "words are never changed");
  assert.ok(warnings(r.segs).every(w => w.every(x => x === "empty")), "no warnings other than the empty one");
  // not fixable: no free time at all
  const jam = autoFix([{ s: 0, e: 0.2, tr: "A very long line of text that cannot fit" }, { s: 0.2, e: 0.4, tr: "Another long line of text, also too fast" }], 0.4);
  assert.equal(jam.left, 2); assert.equal(jam.segs[0].tr, "A very long line of text that cannot fit");
  // idempotent
  const again = autoFix(r.segs, 30); assert.equal(again.total, 0);
  // the end of the clip is a limit
  const lim = autoFix([{ s: 9.8, e: 9.9, tr: "short at the very end" }], 10);
  assert.ok(lim.segs[0].e <= 10 + 1e-9);
  // start never moves later than before (except an overlap against a tiny caption)
  assert.ok(r.segs.every((g, i) => g.s <= [...before].sort((a, b) => a.s - b.s)[i].s + 1e-9 || i === 1));
  assert.deepEqual(autoFix([], 10).segs, []);
}
// ---- cut to a range
{
  const c = cutRange([{ s: 1, e: 3, t: "a" }, { s: 4, e: 6, t: "b" }, { s: 8, e: 9, t: "c" }, { s: 0, e: 0.5, t: "d" }], 2, 5);
  assert.deepEqual(c.map(x => [x.t, x.s, x.e]), [["a", 0, 1], ["b", 2, 3]]);
  assert.deepEqual(cutRange([{ s: 5, e: 5.02, t: "x" }], 0, 10), [], "slivers are dropped");
}
console.log("CAPTIONS auto fix passed");
