// Small pure helpers for the caption list: reading speed warnings, find and replace, nudging.
// No DOM here, so that tests can run them in Node.

export const CPS_MAX = 20;      // characters per second above which a caption is hard to read
export const MIN_SHOW = 0.7;    // seconds, a caption with text that is shown for less is too short

const plain = s => String(s || "").replace(/\s+/g, " ").trim();

export function cps(seg) {
  const len = plain(seg.tr).length, d = Number(seg.e) - Number(seg.s);
  if (!len) return 0;
  return d > 0 ? len / d : Infinity;
}

// One list of warning codes for every caption: "empty", "fast", "short", "overlap".
export function warnings(segs, opts = {}) {
  const max = opts.cps || CPS_MAX, minShow = opts.minShow || MIN_SHOW;
  const order = segs.map((g, i) => i).sort((a, b) => Number(segs[a].s) - Number(segs[b].s));
  const next = new Map();
  order.forEach((idx, k) => next.set(idx, k + 1 < order.length ? segs[order[k + 1]] : null));
  const anyText = segs.some(g => plain(g.tr));
  return segs.map((g, i) => {
    const w = [], len = plain(g.tr).length, d = Number(g.e) - Number(g.s);
    if (!len) { if (anyText) w.push("empty"); return w; }
    if (cps(g) > max) w.push("fast");
    if (d < minShow) w.push("short");
    const n = next.get(i);
    if (n && Number(g.e) > Number(n.s) + 0.01) w.push("overlap");
    return w;
  });
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function countMatches(segs, query, fields = ["tr"], matchCase = false) {
  const q = String(query || ""); if (!q) return 0;
  const re = new RegExp(esc(q), matchCase ? "g" : "gi");
  let n = 0;
  for (const g of segs) for (const f of fields) { const m = String(g[f] || "").match(re); if (m) n += m.length; }
  return n;
}

// Replaces in place, returns how many replacements were made.
export function replaceAll(segs, query, repl, fields = ["tr"], matchCase = false) {
  const q = String(query || ""); if (!q) return 0;
  const re = new RegExp(esc(q), matchCase ? "g" : "gi");
  const r = String(repl == null ? "" : repl);
  let n = 0;
  for (const g of segs) for (const f of fields) {
    const old = String(g[f] || "");
    const next = old.replace(re, () => { n++; return r; });
    if (next !== old) g[f] = next;
  }
  return n;
}

// Moves one caption by `d` seconds, keeping its length and staying inside 0..total.
export function shift(seg, d, total) {
  const len = Number(seg.e) - Number(seg.s);
  let s = Number(seg.s) + d;
  s = Math.min(Math.max(0, s), Math.max(0, total - len));
  seg.s = +s.toFixed(3); seg.e = +(s + len).toFixed(3);
  return seg;
}

// Moves one edge. `edge` is "s" or "e". The caption keeps at least `minLen` seconds.
export function moveEdge(seg, edge, to, total, minLen = 0.2) {
  if (edge === "s") seg.s = +Math.min(Math.max(0, to), Number(seg.e) - minLen).toFixed(3);
  else seg.e = +Math.max(Math.min(total, to), Number(seg.s) + minLen).toFixed(3);
  return seg;
}
