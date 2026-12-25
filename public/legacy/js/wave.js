// Waveform for the timeline: the loudest sample in each bin, scaled so that normal speech fills the height.

export function peaks(samples, sr, t0, dur, bins) {
  const out = new Float32Array(Math.max(1, bins | 0));
  if (!samples || !samples.length || !(dur > 0)) return out;
  const a = Math.max(0, Math.floor(t0 * sr)), b = Math.min(samples.length, Math.ceil((t0 + dur) * sr));
  if (b <= a) return out;
  const step = (b - a) / out.length;
  for (let i = 0; i < out.length; i++) {
    const from = a + Math.floor(i * step), to = Math.min(b, a + Math.max(Math.floor((i + 1) * step), Math.floor(i * step) + 1));
    // loudness (root mean square) rather than the single highest sample: with long stretches per pixel the highest sample
    // is nearly always high in speech, and the wave then looks like one flat block
    const stride = Math.max(1, Math.floor((to - from) / 600));
    let sum = 0, n = 0;
    for (let k = from; k < to; k += stride) { const v = samples[k]; sum += v * v; n++; }
    out[i] = n ? Math.sqrt(sum / n) : 0;
  }
  // scale by a high percentile, not the maximum, so that one click does not flatten the rest
  const sorted = Array.from(out).sort((x, y) => x - y);
  const ref = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.98))] || sorted[sorted.length - 1] || 1;
  for (let i = 0; i < out.length; i++) out[i] = Math.pow(Math.min(1, out[i] / (ref || 1)), 0.8);
  return out;
}
