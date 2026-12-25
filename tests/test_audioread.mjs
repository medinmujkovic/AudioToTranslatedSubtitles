// The streaming resampler: chunked input gives the same result as one piece, and the rate change keeps the signal.
import assert from "node:assert/strict";
import { makeResampler } from "../public/legacy/js/features/audioread.js";

function run(src, srcRate, dstRate, chunk) {
  const n = Math.floor(src.length * dstRate / srcRate), out = [new Float32Array(n)];
  const rs = makeResampler(srcRate, dstRate, out, n);
  for (let i = 0; i < src.length; i += chunk) rs.push([src.subarray(i, i + chunk)]);
  rs.flush(); return out[0];
}
const sine = (rate, f, secs) => Float32Array.from({ length: rate * secs }, (_, i) => Math.sin(2 * Math.PI * f * i / rate));

// 48 kHz -> 16 kHz, a 200 Hz tone: chunk size does not change the output
const a = run(sine(48000, 200, 1), 48000, 16000, 1024), b = run(sine(48000, 200, 1), 48000, 16000, 333), c = run(sine(48000, 200, 1), 48000, 16000, 48000);
assert.equal(a.length, 16000);
for (let i = 0; i < a.length; i++) { assert.ok(Math.abs(a[i] - b[i]) < 1e-6); assert.ok(Math.abs(a[i] - c[i]) < 1e-6); }
// and the tone is still a 200 Hz tone at the new rate (compare with the ideal, skipping the very edges)
let err = 0; for (let i = 10; i < 15990; i++) err = Math.max(err, Math.abs(a[i] - Math.sin(2 * Math.PI * 200 * i / 16000)));
assert.ok(err < 0.01, "downsampled tone error " + err);
// 44.1 kHz -> 48 kHz (export of a 44.1 kHz file)
const u = run(sine(44100, 440, 1), 44100, 48000, 777);
let e2 = 0; for (let i = 10; i < 47900; i++) e2 = Math.max(e2, Math.abs(u[i] - Math.sin(2 * Math.PI * 440 * i / 48000)));
assert.ok(e2 < 0.02, "upsampled tone error " + e2);
// same rate: an exact copy
const s = sine(48000, 300, 1), same = run(s, 48000, 48000, 500);
for (let i = 0; i < 47999; i++) assert.ok(Math.abs(same[i] - s[i]) < 1e-6);
console.log("audioread ok");
