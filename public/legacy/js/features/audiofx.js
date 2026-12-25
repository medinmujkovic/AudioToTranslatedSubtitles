/* Sound of the clip: its own range, volume, fade in and out, evening out the loudness, and background music that goes
   quieter while someone speaks. All times are in the video's window (the same times as the captions and the titles).

   av = { aud: null | [a, b], pic: null | [a, b], gain: 1, fin: 0, fout: 0, norm: false,
          music: null | { name, gain, duck } }   (the music file itself is kept outside, it is not saved) */

const num = (v, d = 0) => { const f = parseFloat(v); return Number.isFinite(f) ? f : d; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function cleanAv(r) {
  r = r && typeof r === "object" ? r : {};
  const rng = x => Array.isArray(x) && x.length === 2 && Number.isFinite(+x[0]) && Number.isFinite(+x[1]) && +x[1] > +x[0] ? [Math.max(0, +x[0]), +x[1]] : null;
  const m = r.music && typeof r.music === "object" ? r.music : null;
  return {
    aud: rng(r.aud), pic: rng(r.pic),
    gain: clamp(num(r.gain, 1), 0, 3), fin: clamp(num(r.fin, 0), 0, 5), fout: clamp(num(r.fout, 0), 0, 5), norm: !!r.norm,
    // the sound moved in time against the picture (seconds; + later, - earlier): the sound is then its own track
    shift: Math.round(clamp(num(r.shift, 0), -30, 30) * 100) / 100,
    music: m ? { name: String(m.name || "").slice(0, 120), gain: clamp(num(m.gain, 0.25), 0, 1.5), duck: m.duck !== false } : null,
  };
}
export const isPlainAv = av => !av || (!av.aud && !av.pic && av.gain === 1 && !av.fin && !av.fout && !av.norm && !av.music && !av.shift);

// The volume of the clip's own sound at time tc. clip: [a, b] of the clip (the trim). The fades start at the sound's range.
export function gainAt(tc, av, clip) {
  if (!av) return 1;
  const [a, b] = av.aud || clip;
  if (tc < a || tc > b) return 0;
  let g = av.gain;
  if (av.fin > 0 && tc < a + av.fin) g *= (tc - a) / av.fin;
  if (av.fout > 0 && tc > b - av.fout) g *= (b - tc) / av.fout;
  return Math.max(0, g);
}

// How loud the music is at time tc: quieter (to a third) while a caption is on, with short ramps so it does not jump.
export function duckAt(tc, spans, on = true) {
  if (!on || !spans || !spans.length) return 1;
  const R = 0.35, LOW = 0.32;
  let k = 1;
  for (const [s, e] of spans) {
    if (tc < s - R || tc > e + R) continue;
    const d = tc < s ? (s - tc) / R : tc > e ? (tc - e) / R : 0;
    k = Math.min(k, LOW + (1 - LOW) * d);
  }
  return k;
}

/* Applies the clip's sound settings to planar stereo samples (in place) and mixes the music in.
   timeOf(i): the window time of output sample i (the export leaves cut parts out, so this is not linear).
   music: null | { l, r, n } at the same sample rate, looped. spans: the caption times, for the music ducking. */
export function processSound(l, r, sr, timeOf, av, clip, music, spans) {
  const n = l.length;
  for (let i = 0; i < n; i++) {
    const tc = timeOf(i), g = gainAt(tc, av, clip);
    l[i] *= g; r[i] *= g;
  }
  if (av && av.norm) normalize(l, r);
  if (music && av && av.music && music.n > 0) {
    const mg = av.music.gain;
    for (let i = 0; i < n; i++) {
      const tc = timeOf(i), k = mg * duckAt(tc, spans, av.music.duck), j = i % music.n;
      // the music fades in and out over one second at the ends of the video
      const edge = Math.min(1, i / sr, (n - i) / sr);
      l[i] += music.l[j] * k * edge; r[i] += music.r[j] * k * edge;
    }
  }
  limit(l); limit(r);
}

// Evens out the loudness: the loudest moment goes to about -1 dB (only quieter sound is raised, very quiet sound at most 6 times).
export function normalize(l, r) {
  let peak = 0;
  for (let i = 0; i < l.length; i++) { const a = Math.abs(l[i]), b = Math.abs(r[i]); if (a > peak) peak = a; if (b > peak) peak = b; }
  if (peak < 1e-4) return 1;
  const k = Math.min(6, 0.89 / peak);
  for (let i = 0; i < l.length; i++) { l[i] *= k; r[i] *= k; }
  return k;
}
// A soft limit instead of hard clipping when the sound goes over full scale (louder volume, music on top)
export function limit(a) {
  for (let i = 0; i < a.length; i++) { const x = a[i]; if (x > 0.95 || x < -0.95) a[i] = Math.tanh(x * 1.2) / Math.tanh(1.2); }
}
