// Parts cut out of a clip (like "split and delete" in other editors). Times are seconds in the clip. Pure functions, tested in Node.
const r3 = x => Math.round(x * 1000) / 1000;
export const MIN_CUT = 0.2;

// Sorted, joined where they touch or overlap, inside 0..dur, none shorter than MIN_CUT.
export function cleanCuts(cuts, dur) {
  const xs = (Array.isArray(cuts) ? cuts : []).map(c => ({ a: Math.max(0, Math.min(+c.a, +c.b)), b: Math.min(dur, Math.max(+c.a, +c.b)) }))
    .filter(c => Number.isFinite(c.a) && Number.isFinite(c.b) && c.b - c.a >= MIN_CUT).sort((x, y) => x.a - y.a);
  const out = [];
  for (const c of xs) { const l = out[out.length - 1]; if (l && c.a <= l.b + 1e-6) l.b = Math.max(l.b, c.b); else out.push({ ...c }); }
  return out.map(c => ({ a: r3(c.a), b: r3(c.b) }));
}
// The parts of a..b that are kept: [[s, e], ...]
export function keptPieces(a, b, cuts) {
  const out = []; let t = a;
  for (const c of cleanCuts(cuts, Infinity)) {
    if (c.b <= a || c.a >= b) continue;
    if (c.a > t) out.push([t, Math.min(c.a, b)]);
    t = Math.max(t, c.b);
  }
  if (t < b) out.push([t, b]);
  return out.filter(([s, e]) => e - s > 1e-3).map(([s, e]) => [r3(s), r3(e)]);
}
export const keptLength = (a, b, cuts) => keptPieces(a, b, cuts).reduce((n, [s, e]) => n + e - s, 0);
// The time in the finished video for time t of the clip (null inside a cut or outside a..b).
export function outTime(t, a, b, cuts) {
  let acc = 0;
  for (const [s, e] of keptPieces(a, b, cuts)) { if (t >= s - 1e-6 && t <= e + 1e-6) return r3(acc + Math.min(Math.max(t, s), e) - s); acc += e - s; }
  return null;
}
// Captions (or any {s, e}) as they fall in the finished video: the cut parts are taken out and the rest moves up.
export function mapItems(items, a, b, cuts) {
  const pieces = keptPieces(a, b, cuts), out = [];
  for (const it of items) {
    const parts = pieces.map(([s, e]) => [Math.max(s, +it.s), Math.min(e, +it.e)]).filter(([s, e]) => e - s > 0.04);
    if (!parts.length) continue;
    const s = outTime(parts[0][0], a, b, cuts), e = outTime(parts[parts.length - 1][1], a, b, cuts);
    if (s != null && e != null && e - s > 0.04) out.push({ ...it, s, e });
  }
  return out;
}
// Where the playhead goes when it reaches a cut while playing (the end of that cut), or null.
export function skipTo(t, cuts) {
  for (const c of cuts || []) if (t >= c.a - 1e-3 && t < c.b - 0.02) return c.b;
  return null;
}
