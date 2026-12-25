// Clip finder: scans only the audio level (no speech recognition) and ranks lively stretches
// that start and end at natural pauses. Port of job_find_clips from app3.py. It does not understand meaning.

export const FR = 0.1; // seconds per frame

// Loudness in dB for every 0.1 s of mono audio
export function dbFrames(audio, sr = 16000) {
  const FS = Math.round(sr * FR), nf = Math.floor(audio.length / FS);
  const db = new Float32Array(nf);
  for (let f = 0; f < nf; f++) {
    let s = 0;
    const a = f * FS;
    for (let i = a; i < a + FS; i++) s += audio[i] * audio[i];
    db[f] = 20 * Math.log10(Math.sqrt(s / FS) + 1e-5);
  }
  return db;
}

// numpy.percentile with linear interpolation
function percentile(arr, ps) {
  const a = Float32Array.from(arr).sort();
  return ps.map(p => {
    const k = (a.length - 1) * p / 100, f = Math.floor(k), c = Math.min(f + 1, a.length - 1);
    return a[f] + (a[c] - a[f]) * (k - f);
  });
}

function pauseCenters(voiced, pmin) {
  const n = voiced.length, out = [];
  let i = 0;
  while (i < n) {
    if (voiced[i]) { i++; continue; }
    let j = i;
    while (j < n && !voiced[j]) j++;
    // the signal is padded with voiced frames on both sides, so pauses at the edges count too
    if (j - i >= pmin) out.push((i + j) >> 1);
    i = j;
  }
  return out;
}

function lowerBound(arr, x) { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < x) lo = m + 1; else hi = m; } return lo; }
function upperBound(arr, x) { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= x) lo = m + 1; else hi = m; } return lo; }

function zscore(x) {
  const n = x.length;
  let m = 0; for (let i = 0; i < n; i++) m += x[i]; m /= n;
  let v = 0; for (let i = 0; i < n; i++) v += (x[i] - m) * (x[i] - m);
  let s = Math.sqrt(v / n); if (!(s > 1e-9)) s = 1;
  return x.map(a => (a - m) / s);
}

function rankWindows(c, voiced, lo, hi, n, pminS) {
  const { cv, cd, cd2, gmean } = c, nfr = voiced.length;
  const pmin = Math.max(2, Math.round(pminS / FR));
  const pts = [0];
  let last = 0;
  for (const p of pauseCenters(voiced, pmin)) if (p - last >= 30) { pts.push(p); last = p; }
  if (nfr - last >= 30) pts.push(nfr);
  const loF = Math.floor(lo / FR), hiF = Math.floor(hi / FR);
  const I0 = [], I1 = [];
  for (let ii = 0; ii < pts.length; ii++) {
    const jl = lowerBound(pts, pts[ii] + loF), jr = upperBound(pts, pts[ii] + hiF);
    for (let j = jl; j < jr; j++) { I0.push(pts[ii]); I1.push(pts[j]); }
  }
  const idx = [];
  for (let k = 0; k < I0.length; k++) {
    const ln = I1[k] - I0[k], nv = cv[I1[k]] - cv[I0[k]];
    if (nv / ln >= 0.5 && nv >= 20 / FR) idx.push(k);
  }
  if (!idx.length) return [];
  const ratio = [], std = [], loud = [], lengthS = [], s0 = [], s1 = [];
  for (const k of idx) {
    const a = I0[k], b = I1[k], ln = b - a, nv = cv[b] - cv[a];
    const mean = (cd[b] - cd[a]) / nv;
    const variance = (cd2[b] - cd2[a]) / nv - mean * mean;
    ratio.push(nv / ln); std.push(Math.sqrt(Math.max(variance, 0))); loud.push(mean - gmean);
    lengthS.push(ln * FR); s0.push(a * FR); s1.push(b * FR);
  }
  const zr = zscore(ratio), zs = zscore(std), zl = zscore(loud);
  const ideal = lo + 0.45 * (hi - lo);
  const score = zr.map((_, i) => 0.40 * zr[i] + 0.30 * zs[i] + 0.30 * zl[i] - 0.5 * Math.abs(lengthS[i] - ideal) / Math.max(hi - lo, 1));
  const order = score.map((v, i) => i).sort((a, b) => score[b] - score[a]);
  const picked = [];
  for (const k of order) {
    const s = s0[k], e = s1[k];
    if (picked.every(([ps, pe]) => e + 5 <= ps || s >= pe + 5)) {
      picked.push([s, e]);
      if (picked.length >= n) break;
    }
  }
  const r1 = x => Math.round(x * 10) / 10;
  return picked.map(([s, e]) => ({ s: r1(s), e: r1(e) }));
}

// db: result of dbFrames. Returns [{rank, s, e}], best first.
export function findClips(db, { n = 10, min = 45, max = 150 } = {}) {
  n = Math.min(Math.max(Math.round(n) || 10, 1), 40);
  const lo = Math.max(15, min), hi = Math.max(lo + 15, max);
  if (db.length < 50) return [];
  const [p10, p90] = percentile(db, [10, 90]);
  const thr = p10 + 0.30 * (p90 - p10);
  const N = db.length;
  const voiced = new Uint8Array(N);
  const cv = new Float64Array(N + 1), cd = new Float64Array(N + 1), cd2 = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) {
    const v = db[i] > thr ? 1 : 0;
    voiced[i] = v;
    const d = v ? db[i] : 0;
    cv[i + 1] = cv[i] + v; cd[i + 1] = cd[i] + d; cd2[i + 1] = cd2[i] + d * d;
  }
  const gmean = cd[N] / Math.max(cv[N], 1);
  const ctx = { cv, cd, cd2, gmean };
  let best = [];
  for (const pmin of [0.7, 0.45, 0.3]) {
    const res = rankWindows(ctx, voiced, lo, hi, n, pmin);
    if (res.length > best.length) best = res;
    if (best.length >= n) break;
  }
  return best.map((c, i) => ({ rank: i + 1, s: c.s, e: c.e }));
}
