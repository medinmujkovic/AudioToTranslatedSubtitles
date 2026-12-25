/* Reading the sound of a recording piece by piece.
   The browser's decodeAudioData needs the whole file in memory and gives back the whole sound at once
   (a 90 minute lecture: the file itself plus about 2 GB of samples). Here the file is read in small parts
   with mediabunny and only the asked range is decoded, straight into a buffer of the asked rate.

   readSound(file, { from, to, rate, mono, onFrac, cancelled }) -> { chans: Float32Array[], n, sr }
   Throws when the browser cannot decode the file this way; the caller then falls back to decodeAudioData. */

let lib = null;
const load = () => lib || (lib = import("../vendor/mediabunny.min.mjs"));

/* Streaming resampler. Lower rate: each output sample is the mean of the source samples around it (a box filter,
   enough against aliasing for speech and for the waveform). Higher or equal rate: linear interpolation. */
export function makeResampler(srcRate, dstRate, out, outLen) {
  const r = srcRate / dstRate, ch = out.length;
  let pos = 0, base = 0, keep = out.map(() => new Float32Array(0));
  return {
    get done() { return pos >= outLen; },
    get written() { return pos; },
    push(parts) {
      const arr = parts.map((p, c) => { if (!keep[c].length) return p; const a = new Float32Array(keep[c].length + p.length); a.set(keep[c]); a.set(p, keep[c].length); return a; });
      const len = arr[0].length;
      while (pos < outLen) {
        const centre = pos * r - base;
        if (r > 1) {
          const lo = Math.max(0, Math.ceil(centre - r / 2)), hi = Math.floor(centre + r / 2);
          if (hi >= len) break;
          for (let c = 0; c < ch; c++) { let sum = 0; const a = arr[c]; for (let i = lo; i <= hi; i++) sum += a[i]; out[c][pos] = sum / (hi - lo + 1); }
        } else {
          const i0 = Math.floor(centre); if (i0 + 1 >= len) break;
          const f = centre - i0;
          for (let c = 0; c < ch; c++) { const a = arr[c]; out[c][pos] = a[Math.max(0, i0)] + (a[i0 + 1] - a[Math.max(0, i0)]) * f; }
        }
        pos++;
      }
      // keep only the tail that the next output samples still need
      const from = Math.max(0, Math.min(len, Math.floor(pos * r - base - r) - 1));
      keep = arr.map(a => a.slice(from)); base += from;
    },
    flush() { while (pos < outLen) { for (let c = 0; c < ch; c++) out[c][pos] = 0; pos++; } }
  };
}

export async function readSound(file, { from = 0, to = Infinity, rate = 48000, mono = false, onFrac, cancelled } = {}) {
  const M = await load();
  const input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) return null;
    if (!(await track.canDecode())) throw new Error("cannot decode");
    const dur = await input.computeDuration();
    to = Math.min(to, dur); if (!(to > from)) return null;
    const n = Math.ceil((to - from) * rate), nch = mono ? 1 : 2;
    const chans = Array.from({ length: nch }, () => new Float32Array(n));
    const sink = new M.AudioSampleSink(track);
    let rs = null, srcRate = 0, fed = 0;          // fed: source frames given to the resampler, counted from `from`
    for await (const smp of sink.samples(from, to)) {
      try {
        if (cancelled && cancelled()) throw new Error("cancelled");
        if (!rs) { srcRate = smp.sampleRate; rs = makeResampler(srcRate, rate, chans, n); }
        const k = smp.numberOfFrames, sc = smp.numberOfChannels;
        const planes = []; for (let c = 0; c < sc; c++) { const p = new Float32Array(k); smp.copyTo(p, { planeIndex: c, format: "f32-planar" }); planes.push(p); }
        let parts;
        if (mono) { const m = new Float32Array(k); for (const p of planes) for (let i = 0; i < k; i++) m[i] += p[i] / sc; parts = [m]; }
        else parts = [planes[0], planes[1] || planes[0]];
        // line the sample up with the time line: skip what lies before `from` or was already given, fill a gap with silence
        const at = Math.round((smp.timestamp - from) * srcRate);
        let skip = fed - at;
        if (skip < 0) { const z = new Float32Array(-skip); rs.push(parts.map(() => z)); fed += -skip; skip = 0; }
        if (skip >= k) continue;
        if (skip > 0) parts = parts.map(p => p.subarray(skip));
        rs.push(parts); fed += parts[0].length;
        if (onFrac) onFrac(Math.min(1, rs.written / n));
        if (rs.done) break;
      } finally { smp.close(); }
    }
    if (!rs) return null;
    rs.flush();
    return { chans, n, sr: rate };
  } finally { try { input.dispose && input.dispose(); } catch { } }
}
