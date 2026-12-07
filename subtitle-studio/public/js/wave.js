// Waveform for the timeline: the loudest sample in each bin, scaled so that normal speech fills the height.

export function peaks(samples, sr, t0, dur, bins) {
  const out = new Float32Array(Math.max(1, bins | 0));
  if (!samples || !samples.length || !(dur > 0)) return out;
  const a = Math.max(0, Math.floor(t0 * sr)), b = Math.min(samples.length, Math.ceil((t0 + dur) * sr));
  if (b <= a) return out;
  const step = (b - a) / out.length;
  for (let i = 0; i < out.length; i++) {
    const from = a + Math.floor(i * step), to = Math.min(b, a + Math.max(Math.floor((i + 1) * step), Math.floor(i * step) + 1));
    let m = 0;
    for (let k = from; k < to; k++) { const v = Math.abs(samples[k]); if (v > m) m = v; }
    out[i] = m;
  }
  // scale by a high percentile, not the maximum, so that one click does not flatten the rest
  const sorted = Array.from(out).sort((x, y) => x - y);
  const ref = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.98))] || sorted[sorted.length - 1] || 1;
  for (let i = 0; i < out.length; i++) out[i] = Math.min(1, out[i] / (ref || 1));
  return out;
}
