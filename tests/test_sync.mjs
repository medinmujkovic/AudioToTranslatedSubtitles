// Tests of sync.js on synthetic audio: bursts of "speech" (harmonics with a syllable rhythm) at known times, over a noise floor.
import * as Y from "../public/legacy/js/sync.js";
let fails = 0;
const ok = (name, cond, extra) => { if (!cond) { fails++; console.log("FAIL", name, extra ?? ""); } };
const SR = 16000;
let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
function audio(total, bursts, noise = 0.01) {
  const x = new Float32Array(Math.round(total * SR));
  for (let i = 0; i < x.length; i++) x[i] = (rnd() - 0.5) * 2 * noise;
  for (const [a, b] of bursts) {
    for (let i = Math.round(a * SR); i < Math.min(x.length, Math.round(b * SR)); i++) {
      const t = i / SR, syl = 0.55 + 0.45 * Math.abs(Math.sin(Math.PI * 4 * t));        // syllables, 4 per second
      x[i] += 0.3 * syl * (Math.sin(2 * Math.PI * 140 * t) + 0.5 * Math.sin(2 * Math.PI * 280 * t) + 0.3 * Math.sin(2 * Math.PI * 560 * t));
    }
  }
  return x;
}
const TRUE = [[1.0, 2.5], [3.2, 4.5], [6.0, 9.0], [9.6, 11.0]];
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const mk = (list, d = 0) => list.map(([s, e]) => ({ s: s + d, e: e + d, src: "x", tr: "y" }));

// 1. the mask finds the starts and ends of the bursts
{
  const x = audio(12, TRUE), sp = Y.speechMask(Y.envelope(x, SR));
  ok("mask: speech found", sp.ok, JSON.stringify(sp.share));
  const on = [], off = [];
  sp.mask.forEach((v, i) => { if (v && !sp.mask[i - 1]) on.push(i * Y.HOP); if (v && !sp.mask[i + 1]) off.push((i + 1) * Y.HOP); });
  ok("mask: four bursts", on.length === 4 && off.length === 4, JSON.stringify([on, off]));
  TRUE.forEach(([a, b], i) => { ok("mask start " + i, near(on[i], a, 0.08), on[i] + " vs " + a); ok("mask end " + i, near(off[i], b, 0.08), off[i] + " vs " + b); });
}
// 2. captions late by 0.4 s: the shift is found and the times come back
for (const d of [0.4, -0.3, 0.8]) {
  const x = audio(12, TRUE), segs = mk(TRUE, d), r = Y.alignToAudio(segs, x, SR);
  ok("shift " + d + ": ok", r.ok, JSON.stringify(r));
  ok("shift " + d + ": found", near(r.shift, -d, 0.05), JSON.stringify(r));
  segs.forEach((g, i) => { ok("shift " + d + " start " + i, near(g.s, TRUE[i][0], 0.1), g.s + " vs " + TRUE[i][0]); ok("shift " + d + " end " + i, near(g.e, TRUE[i][1], 0.2), g.e + " vs " + TRUE[i][1]); });
}
// 3. captions already right: nothing moves more than a little
{
  const x = audio(12, TRUE), segs = mk(TRUE), r = Y.alignToAudio(segs, x, SR);
  ok("exact: ok", r.ok && r.shift === 0, JSON.stringify(r));
  segs.forEach((g, i) => ok("exact " + i, near(g.s, TRUE[i][0], 0.1) && near(g.e, TRUE[i][1], 0.2), JSON.stringify(g)));
}
// 4. start and end each off by a different amount (a start too early, an end too late): the boundaries are pulled to the speech
{
  const x = audio(12, TRUE), segs = [{ s: 0.75, e: 2.8 }, { s: 3.35, e: 4.3 }, { s: 5.8, e: 9.25 }, { s: 9.45, e: 11.2 }].map(g => ({ ...g, src: "x", tr: "y" })), r = Y.alignToAudio(segs, x, SR);
  ok("jitter: ok", r.ok, JSON.stringify(r));
  segs.forEach((g, i) => { ok("jitter start " + i, near(g.s, TRUE[i][0], 0.1), g.s + " vs " + TRUE[i][0]); ok("jitter end " + i, near(g.e, TRUE[i][1], 0.2), g.e + " vs " + TRUE[i][1]); });
}
// 5. background noise (about 12 dB below the speech)
{
  const x = audio(12, TRUE, 0.05), segs = mk(TRUE, 0.5), r = Y.alignToAudio(segs, x, SR);
  ok("noisy: found the shift", r.ok && near(r.shift, -0.5, 0.06), JSON.stringify(r));
}
// 6. no speech to go by: nothing changes, and it says so
{
  const quiet = audio(12, [], 0.01), segs = mk(TRUE, 0.3), before = JSON.stringify(segs), r = Y.alignToAudio(segs, quiet, SR);
  ok("silence: not ok", !r.ok, JSON.stringify(r)); ok("silence: unchanged", JSON.stringify(segs) === before);
  const loud = audio(12, [[0, 12]], 0.01), segs2 = mk(TRUE, 0.3), r2 = Y.alignToAudio(segs2, loud, SR);
  ok("speech everywhere: not ok", !r2.ok, JSON.stringify(r2));
}
// 7. rules: no overlap, start before end, nothing before zero
{
  const x = audio(12, TRUE), segs = [{ s: 0.1, e: 1.4 }, { s: 1.45, e: 3.0 }, { s: 3.0, e: 6.2 }, { s: 6.3, e: 10 }].map(g => ({ ...g, src: "x", tr: "y" }));
  Y.alignToAudio(segs, x, SR);
  ok("rules: order", segs.every((g, i) => g.e > g.s && g.s >= 0 && (i === 0 || g.s >= segs[i - 1].e - 1e-6)), JSON.stringify(segs));
}
// 8. a long recording is processed without trouble (10 minutes in well under a few seconds)
{
  const long = []; for (let k = 0; k < 120; k++) long.push([k * 5 + 0.5, k * 5 + 3.5]);
  const x = audio(600, long), segs = mk(long, 0.35), t0 = Date.now(), r = Y.alignToAudio(segs, x, SR), ms = Date.now() - t0;
  ok("long: ok and found", r.ok && near(r.shift, -0.35, 0.05), JSON.stringify(r));
  ok("long: fast enough", ms < 8000, ms + " ms");
}
console.log(fails ? fails + " FAILED" : "sync tests passed");
process.exit(fails ? 1 : 0);
