// Small pure helpers for the caption list: reading speed warnings, fixing them (timing only, never text),
// find and replace, nudging, cutting to a time range.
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

// A caption whose edge was dragged over its neighbours (the way a clip is stretched over the next one in a video editor).
// `orig` lists the other captions with their ORIGINAL times: [{ o, s, e }]. `g` already has its new edge. Returns what happens to each neighbour that is in the way:
//   { o, cover: true }       the dragged caption now covers it completely (or what is left of it is shorter than `minLen`): its text joins the dragged caption
//   { o, s, e }              it is partly covered: its near end is cut back to the edge of the dragged caption
// Neighbours that were not reached are not in the list.
export function coverPlan(g, edge, orig, minLen = 0.2) {
  const gs = Number(g.s), ge = Number(g.e), plan = [];
  for (const { o, s, e } of orig) {
    if (edge === "e") {
      if (s < gs - 1e-6 || s >= ge - 1e-6) continue;                  // it starts before the dragged caption, or the edge did not reach it
      plan.push(e <= ge + 1e-6 || e - ge < minLen ? { o, cover: true } : { o, s: +ge.toFixed(3), e });
    } else {
      if (e > ge + 1e-6 || e <= gs + 1e-6) continue;                  // it ends after the dragged caption ends, or the edge did not reach it
      plan.push(s >= gs - 1e-6 || gs - s < minLen ? { o, cover: true } : { o, s, e: +gs.toFixed(3) });
    }
  }
  return plan;
}
// The text of the covered captions joins the dragged one, in the order of the time (before it for the start edge, after it for the end edge). Nothing is lost.
export function mergeCovered(g, covered, edge) {
  const list = covered.slice().sort((a, b) => Number(a.s) - Number(b.s)), cat = parts => parts.map(x => String(x || "").trim()).filter(Boolean).join(" ");
  const field = f => edge === "e" ? cat([g[f], ...list.map(o => o[f])]) : cat([...list.map(o => o[f]), g[f]]);
  g.src = field("src"); g.tr = field("tr");
  if (list.some(o => o.eng === "MyMemory")) g.eng = "MyMemory";
  return g;
}
// How far a whole caption may move: it stops at the neighbours instead of going over them. Returns the allowed start range [lo, hi].
export function moveRange(g, others, total) {
  const gs = Number(g.s), len = Number(g.e) - gs;
  let lo = 0, hi = Math.max(0, total - len);
  for (const o of others) {
    const os = Number(o.s), oe = Number(o.e);
    if (os < gs - 1e-6) lo = Math.max(lo, Math.min(oe, gs));         // the one before: stop where it ends (never push past where we are now)
    else hi = Math.min(hi, Math.max(os - len, gs));                   // the one after: stop where it starts
  }
  return [lo, Math.max(lo, hi)];
}

// Moving a whole caption pushes the neighbours in the way (keeping their lengths and order) instead of stopping at them.
// g0: {s, e} where the caption was; a: its new start; others: [{s, e}] the other captions; total: the length of the video.
// Returns { a, moves: [{ i, s, e }] }: the start actually possible and the new times of the pushed captions (index into others).
export function pushMove(g0, a, others, total) {
  const len = Number(g0.e) - Number(g0.s), s0 = Number(g0.s);
  const idx = others.map((o, i) => i);
  const after = idx.filter(i => Number(others[i].s) >= s0 - 1e-6).sort((x, y) => others[x].s - others[y].s);
  const before = idx.filter(i => Number(others[i].s) < s0 - 1e-6).sort((x, y) => others[y].s - others[x].s);
  // how far the chain can go: the captions after need room up to the end, the ones before down to 0
  const roomR = total - after.reduce((n, i) => n + (others[i].e - others[i].s), 0) - len;
  const roomL = before.reduce((n, i) => n + (others[i].e - others[i].s), 0);
  a = Math.max(roomL, Math.min(a, roomR));
  a = Math.max(0, Math.min(a, total - len));
  const moves = [];
  let cur = a + len;
  for (const i of after) { const o = others[i], l = o.e - o.s; const ns = Math.max(Number(o.s), cur); if (ns !== Number(o.s)) moves.push({ i, s: +ns.toFixed(3), e: +(ns + l).toFixed(3) }); cur = ns + l; }
  cur = a;
  for (const i of before) { const o = others[i], l = o.e - o.s; const ne = Math.min(Number(o.e), cur); if (ne !== Number(o.e)) moves.push({ i, s: +(ne - l).toFixed(3), e: +ne.toFixed(3) }); cur = ne - l; }
  return { a: +a.toFixed(3), moves };
}

// Fixes what can be fixed without touching the words: overlaps, too short and too fast captions.
// Never changes the text, never moves a caption's start later than it was, never makes two captions overlap.
// Returns a NEW list (sorted by start) and a summary; the input is left as it was, so the caller can show it and undo.
//   - overlap: the earlier caption ends where the next one begins (if it would become shorter than `minLen`, the next one starts later instead)
//   - short / fast: the caption is stretched into the free time after it, then into the free time before it
//   - what a stretch cannot solve (no free time around) stays as it is and is counted in `left`
export function autoFix(segs, total, opts = {}) {
  const max = opts.cps || CPS_MAX, minShow = opts.minShow || MIN_SHOW, minLen = opts.minLen || 0.3, gap = opts.gap == null ? 0.04 : opts.gap;
  const end = Number.isFinite(total) && total > 0 ? total : Infinity;
  const out = segs.map(g => ({ ...g, s: Number(g.s), e: Number(g.e) })).sort((a, b) => a.s - b.s);
  const fixed = { overlap: 0, short: 0, fast: 0 };
  // 1) overlaps
  for (let i = 0; i + 1 < out.length; i++) {
    const a = out[i], b = out[i + 1];
    if (a.e <= b.s + 0.01) continue;
    if (b.s - a.s >= minLen) a.e = +b.s.toFixed(3);
    else { b.s = +Math.min(a.e, b.e - 0.1).toFixed(3); a.e = +Math.min(a.e, b.s).toFixed(3); }
    fixed.overlap++;
  }
  // 2) too short and too fast: wanted length grows until both rules are met
  for (let i = 0; i < out.length; i++) {
    const g = out[i], len = plain(g.tr).length;
    if (!len) continue;
    const need = Math.max(minShow, len / max), have = g.e - g.s;
    if (have + 1e-9 >= need) continue;
    const wasShort = have < minShow, wasFast = len / Math.max(have, 1e-9) > max;
    const nextS = i + 1 < out.length ? out[i + 1].s - gap : end, prevE = i > 0 ? out[i - 1].e + gap : 0;
    const after = Math.max(0, Math.min(nextS, end) - g.e);
    g.e = +(g.e + Math.min(after, need - have)).toFixed(3);
    let now = g.e - g.s;
    if (now + 1e-9 < need) {
      const before = Math.max(0, g.s - prevE);
      g.s = +(g.s - Math.min(before, need - now)).toFixed(3);
      now = g.e - g.s;
    }
    if (now > have + 1e-9) { if (wasShort) fixed.short++; if (wasFast) fixed.fast++; }
  }
  const left = warnings(out, { cps: max, minShow }).filter(w => w.some(x => x !== "empty")).length;
  return { segs: out, fixed, total: fixed.overlap + fixed.short + fixed.fast, left };
}

// Captions as they will be in a clip that is cut to [a, b] seconds: shifted so that `a` becomes 0, cut at both ends, empty ones dropped.
export function cutRange(items, a, b) {
  const out = [];
  for (const c of items) {
    const s = Math.max(Number(c.s), a), e = Math.min(Number(c.e), b);
    if (e - s > 0.04) out.push({ ...c, s: +(s - a).toFixed(3), e: +(e - a).toFixed(3) });
  }
  return out;
}
