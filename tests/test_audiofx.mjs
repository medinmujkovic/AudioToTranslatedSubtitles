// The clip's sound settings: range, volume, fades, evening out, music with ducking under the captions.
import assert from "node:assert/strict";
import { cleanAv, gainAt, duckAt, processSound, normalize, isPlainAv } from "../public/legacy/js/features/audiofx.js";

const av = cleanAv({});
assert.ok(isPlainAv(av));
assert.equal(gainAt(5, av, [0, 10]), 1);
assert.equal(gainAt(11, av, [0, 10]), 0, "outside the clip there is no sound");
// own range and fades
const a2 = cleanAv({ aud: [2, 8], gain: 2, fin: 1, fout: 2 });
assert.equal(gainAt(1, a2, [0, 10]), 0);
assert.equal(gainAt(2.5, a2, [0, 10]), 1, "half way through the fade in, at volume 2");
assert.equal(gainAt(5, a2, [0, 10]), 2);
assert.equal(gainAt(7, a2, [0, 10]), 1, "half way through the fade out");
// bad values are cleaned
const bad = cleanAv({ aud: [5, 2], gain: 99, fin: -3, music: { gain: 7 } });
assert.equal(bad.aud, null); assert.equal(bad.gain, 3); assert.equal(bad.fin, 0); assert.equal(bad.music.gain, 1.5); assert.equal(bad.music.duck, true);
// ducking: low during a caption, full far from it, a ramp near it
assert.equal(duckAt(5, [[4, 6]]), 0.32);
assert.equal(duckAt(1, [[4, 6]]), 1);
assert.ok(duckAt(3.8, [[4, 6]]) > 0.32 && duckAt(3.8, [[4, 6]]) < 1);
assert.equal(duckAt(5, [[4, 6]], false), 1);
// normalize raises quiet sound to about -1 dB, at most 6 times
const l = Float32Array.from([0.1, -0.2, 0.05]), r = Float32Array.from([0.1, 0.1, 0.1]);
assert.ok(Math.abs(normalize(l, r) - 4.45) < 0.01); assert.ok(Math.abs(Math.abs(l[1]) - 0.89) < 1e-6);
const q = Float32Array.from([0.01]), q2 = Float32Array.from([0.01]); assert.equal(normalize(q, q2), 6);
// process: 1 s at 100 Hz sample rate (to keep it small), sound only from 0.5 s, music looped and ducked under a caption
const sr = 100, n = 100, L = new Float32Array(n).fill(0.5), R = new Float32Array(n).fill(0.5);
const mus = { l: new Float32Array(10).fill(0.2), r: new Float32Array(10).fill(0.2), n: 10 };
processSound(L, R, sr, i => i / sr, cleanAv({ aud: [0.5, 1], music: { gain: 1, duck: true } }), [0, 1], mus, [[0.6, 0.7]]);
assert.ok(Math.abs(L[20] - 0.2 * Math.min(1, 20 / sr)) < 1e-6, "before the sound range only the music (fading in) is heard");
assert.ok(Math.abs(L[65] - (0.5 + 0.2 * 0.32 * Math.min(1, 65 / sr, 35 / sr))) < 1e-6, "under the caption the music is lower");
assert.ok(L.every(x => Math.abs(x) <= 1), "never over full scale");
console.log("AUDIOFX tests passed");
