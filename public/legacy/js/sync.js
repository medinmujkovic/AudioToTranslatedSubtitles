// Aligning caption times with the sound. Pure functions (no DOM), so the tests run them in Node on synthetic audio.
//
//   samples (16 kHz) -> envelope (one value per 10 ms) -> speech mask (1 = someone is speaking)
//   caption times    -> one common shift that puts most of the captions over speech
//                    -> every start and end moves to the nearest onset / end of speech (within 0.4 s)
//
// The recognizer gives the times of the words; they are usually good, but they can be late or early by a fraction of a second.
// This does not know what is said, it only knows when there is speech. When the sound has no clear speech (music, noise, almost silence)
// the result says so (ok: false) and nothing is changed.

export const HOP = 0.01;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d = 0) => { const f = parseFloat(v); return Number.isFinite(f) ? f : d; };

// Root mean square of the sound in a 25 ms window, every `hop` seconds.
export function envelope(x, sr = 16000, hop = HOP, win = 0.025) {
  const h = Math.max(1, Math.round(sr * hop)), w = Math.max(h, Math.round(sr * win)), n = Math.floor(x.length / h);
  const env = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, k * h - (w >> 1)), b = Math.min(x.length, a + w);
    let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i];
    env[k] = Math.sqrt(s / Math.max(1, b - a));
  }
  return env;
}

function smooth(env, r) {
  const out = new Float32Array(env.length);
  for (let i = 0; i < env.length; i++) {
    const a = Math.max(0, i - r), b = Math.min(env.length - 1, i + r);
    let s = 0; for (let k = a; k <= b; k++) s += env[k];
    out[i] = s / (b - a + 1);
  }
  return out;
}

// 1 where there is speech. Two thresholds (on and off) between the quiet level and the loud level of this very recording, so it works for a
// quiet room and for a noisy one. Gaps shorter than 0.15 s inside speech are closed (a stop consonant), sounds shorter than 0.06 s are dropped.
export function speechMask(env, hop = HOP) {
  const n = env.length;
  if (n < 20) return { mask: new Uint8Array(n), ok: false, share: 0 };
  const sm = smooth(env, 2), sorted = Float32Array.from(sm).sort();
  const q = p => sorted[Math.min(n - 1, Math.floor(p * (n - 1)))];
  const floor = q(0.1), hi = q(0.92);
  if (!(hi > 0.003) || hi < floor * 2.5) return { mask: new Uint8Array(n), ok: false, share: 0 };   // no clear difference between speech and the rest
  const on = floor + 0.28 * (hi - floor), off = floor + 0.16 * (hi - floor);
  const mask = new Uint8Array(n);
  let state = 0;
  for (let i = 0; i < n; i++) { if (!state && sm[i] >= on) state = 1; else if (state && sm[i] < off) state = 0; mask[i] = state; }
  const runs = (val, fn) => {                       // calls fn(start, end) for every run of `val`
    let i = 0;
    while (i < n) { if (mask[i] !== val) { i++; continue; } let j = i; while (j < n && mask[j] === val) j++; fn(i, j); i = j; }
  };
  const gap = Math.round(0.15 / hop), blip = Math.round(0.06 / hop);
  runs(0, (a, b) => { if (a > 0 && b < n && b - a <= gap) mask.fill(1, a, b); });
  runs(1, (a, b) => { if (b - a < blip) mask.fill(0, a, b); });
  let c = 0; for (let i = 0; i < n; i++) c += mask[i];
  const share = c / n;
  return { mask, ok: share > 0.08 && share < 0.97, share };
}

function prefix(mask) {
  const p = new Int32Array(mask.length + 1);
  for (let i = 0; i < mask.length; i++) p[i + 1] = p[i] + mask[i];
  return p;
}
const inside = (p, a, b, n) => { a = clamp(Math.round(a), 0, n); b = clamp(Math.round(b), 0, n); return b > a ? p[b] - p[a] : 0; };

// The shift (in seconds) that puts most caption time over speech, searched between -maxShift and +maxShift.
// Returns {shift, cover0, cover, gain}: cover = share of the caption time that lies over speech before and after the shift.
export function bestShift(segs, mask, hop = HOP, maxShift = 1.5, step = 0.02) {
  const n = mask.length, p = prefix(mask);
  const list = segs.filter(g => num(g.e) > num(g.s));
  const total = list.reduce((a, g) => a + (num(g.e) - num(g.s)) / hop, 0);
  if (!list.length || !total) return { shift: 0, cover0: 0, cover: 0, gain: 0 };
  const score = d => list.reduce((a, g) => a + inside(p, (num(g.s) + d) / hop, (num(g.e) + d) / hop, n), 0);
  const s0 = score(0);
  let best = 0, bs = s0;
  for (let d = -maxShift; d <= maxShift + 1e-9; d += step) {
    const sc = score(d) - Math.abs(d) * 0.4;        // a tiny preference for no shift when two are almost equal
    if (sc > bs + 1e-9) { bs = sc; best = +d.toFixed(3); }
  }
  const sb = score(best);
  return { shift: best, cover0: s0 / total, cover: sb / total, gain: (sb - s0) / total };
}

// Moves the start of every caption to the nearest start of speech, and the end to the nearest end of speech, within `win` seconds.
// A caption never moves into the one before it or the one after it, and never gets shorter than minDur. Returns how many times were changed.
export function snapBoundaries(segs, mask, hop = HOP, { win = 0.4, lead = 0.04, tail = 0.12, minDur = 0.3 } = {}) {
  const n = mask.length, W = Math.round(win / hop);
  const onsets = [], offsets = [];
  for (let i = 0; i < n; i++) {
    if (mask[i] && (i === 0 || !mask[i - 1])) onsets.push(i);
    if (mask[i] && (i === n - 1 || !mask[i + 1])) offsets.push(i + 1);
  }
  const nearest = (arr, at) => { let best = null, bd = W + 1; for (const v of arr) { const d = Math.abs(v - at); if (d < bd) { bd = d; best = v; } if (v > at + W) break; } return best; };
  segs.sort((a, b) => num(a.s) - num(b.s));
  let changed = 0;
  segs.forEach((g, i) => {
    let s = num(g.s), e = num(g.e); if (e <= s) return;
    const lo = i > 0 ? num(segs[i - 1].e) : 0, hiT = i + 1 < segs.length ? num(segs[i + 1].s) : Infinity;
    const on = nearest(onsets, s / hop), of = nearest(offsets, e / hop);
    let ns = on === null ? s : on * hop - lead, ne = of === null ? e : of * hop + tail;
    ns = clamp(ns, lo, hiT); ne = clamp(ne, lo, hiT);
    if (ne - ns < minDur) { ns = s; ne = e; }
    if (Math.abs(ns - s) > 0.005) { g.s = Math.round(ns * 100) / 100; changed++; }
    if (Math.abs(ne - e) > 0.005) { g.e = Math.round(ne * 100) / 100; changed++; }
  });
  return changed;
}

// The whole step. segs have times in seconds from the start of `samples`. Changes segs in place and tells what it did:
// { ok, reason, shift, snapped, cover0, cover }.
export function alignToAudio(segs, samples, sr = 16000, { maxShift = 1.5, minGain = 0.03, minCover = 0.55 } = {}) {
  const env = envelope(samples, sr), sp = speechMask(env);
  if (!sp.ok) return { ok: false, reason: "noSpeechMask", shift: 0, snapped: 0, cover0: 0, cover: 0 };
  if (!segs.length) return { ok: false, reason: "noCaptions", shift: 0, snapped: 0, cover0: 0, cover: 0 };
  const b = bestShift(segs, sp.mask, HOP, maxShift);
  if (b.cover < minCover) return { ok: false, reason: "lowCover", shift: 0, snapped: 0, cover0: b.cover0, cover: b.cover };
  let shift = 0;
  if (Math.abs(b.shift) >= 0.05 && b.gain >= minGain) { shift = b.shift; for (const g of segs) { g.s = Math.max(0, Math.round((num(g.s) + shift) * 100) / 100); g.e = Math.max(g.s + 0.05, Math.round((num(g.e) + shift) * 100) / 100); } }
  const snapped = snapBoundaries(segs, sp.mask);
  return { ok: true, reason: "", shift, snapped, cover0: b.cover0, cover: b.cover };
}
