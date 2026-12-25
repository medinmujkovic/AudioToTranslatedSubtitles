// Timeline rules of the new editor, without any drawing or browser parts (tested in tests/v31/model.test.ts).
// Every function returns a new project or changes a copy, so undo can keep the old one.
import type { Box, CaptionStyle, Clip, Format, Item, Media, Project, TextStyle, Track, TrackKind } from "./types";

export const FPS = 30;
export const MIN_ITEM = 0.1;
export const IMAGE_DUR = 5, TEXT_DUR = 3;
export const FORMATS: Record<Exclude<Format, "original">, [number, number]> = { "9:16": [1080, 1920], "1:1": [1080, 1080], "4:5": [1080, 1350], "16:9": [1920, 1080] };

const r3 = (x: number) => Math.round(x * 1000) / 1000;
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
let n = 0;
export const uid = (p = "i") => p + Date.now().toString(36).slice(-5) + (++n).toString(36) + Math.random().toString(36).slice(2, 6);
export const end = (i: Item) => i.start + i.dur;

/* ---------- looks ---------- */
export const CAPTION_PRESETS: Record<string, Partial<CaptionStyle>> = {
  classic: { font: "Montserrat", size: 3.4, textColor: "#FFFFFF", outlineColor: "#000000", outline: 4, shadow: 0, box: false, boxColor: "#000000", boxOpacity: 0.7, anim: "fade" },
  bold: { font: "Anton", size: 4.2, textColor: "#FFE600", outlineColor: "#000000", outline: 6, shadow: 2, box: false, boxColor: "#000000", boxOpacity: 0.7, anim: "pop" },
  blackbox: { font: "Inter", size: 3.2, textColor: "#FFFFFF", outlineColor: "#000000", outline: 0, shadow: 0, box: true, boxColor: "#000000", boxOpacity: 0.75, anim: "fade" },
  whitebox: { font: "Inter", size: 3.2, textColor: "#111111", outlineColor: "#000000", outline: 0, shadow: 0, box: true, boxColor: "#FFFFFF", boxOpacity: 0.95, anim: "pop" },
  shadow: { font: "Poppins", size: 3.4, textColor: "#FFFFFF", outlineColor: "#000000", outline: 0, shadow: 5, box: false, boxColor: "#000000", boxOpacity: 0.7, anim: "slide" },
  karaoke: { font: "Montserrat", size: 3.8, textColor: "#FFFFFF", hlColor: "#FFE600", outlineColor: "#000000", outline: 6, shadow: 2, box: false, boxColor: "#000000", boxOpacity: 0.7, anim: "karaoke" },
  words: { font: "Bebas Neue", size: 4.6, textColor: "#FFFFFF", hlColor: "#22D3EE", outlineColor: "#000000", outline: 5, shadow: 1, box: false, boxColor: "#000000", boxOpacity: 0.7, anim: "words" },
  boxhl: { font: "Poppins", size: 3.6, textColor: "#FFFFFF", hlColor: "#7C3AED", outlineColor: "#000000", outline: 3, shadow: 0, box: false, boxColor: "#000000", boxOpacity: 0.7, anim: "boxhl" },
};
export const defaultCaptionStyle = (): CaptionStyle => ({ hlColor: "#FFE600", bottom: 24, chars: 26, ...CAPTION_PRESETS.classic } as CaptionStyle);
export const defaultTextStyle = (): TextStyle => ({ font: "Montserrat", size: 6, color: "#FFFFFF", outline: 3, outlineColor: "#000000", box: false, boxColor: "#000000", boxOpacity: 0.6 });

/* ---------- project and tracks ---------- */
export function newProject(name = "Novi projekt", format: Format = "9:16"): Project {
  const now = Date.now();
  return {
    v: 2, id: uid("p"), name, created: now, updated: now, format, srcW: 1920, srcH: 1080,
    bg: { color: "#000000", blur: true }, safe: "tikreels", media: [],
    tracks: [newTrack("video", "V1")],
    captions: { style: defaultCaptionStyle(), lang: "auto", show: "src", langs: [] }, range: null,
  };
}
export const newTrack = (kind: TrackKind, name: string): Track => ({ id: uid("k"), kind, name, items: [] });

// the order on screen (top to bottom): captions, titles, effects, video tracks (the top one is drawn last), sound
const RANK: Record<TrackKind, number> = { captions: 0, text: 1, fx: 2, video: 3, audio: 4 };
export function sortTracks(ts: Track[]) { return ts.map((t, i) => [t, i] as const).sort((a, b) => RANK[a[0].kind] - RANK[b[0].kind] || a[1] - b[1]).map(x => x[0]); }

export function trackName(p: Project, kind: TrackKind) {
  const base = { video: "V", audio: "A", text: "T", captions: "CC", fx: "FX" }[kind];
  if (kind === "captions") return "CC";
  const used = new Set(p.tracks.map(t => t.name));
  for (let k = 1; ; k++) if (!used.has(base + k)) return base + k;
}
export function addTrack(p: Project, kind: TrackKind, above = true): Track {
  const t = newTrack(kind, trackName(p, kind));
  // a new video track goes above the others of its kind (it is drawn over them); others below
  const same = p.tracks.filter(x => x.kind === kind);
  if (same.length && above && kind === "video") p.tracks.splice(p.tracks.indexOf(same[0]), 0, t);
  else if (same.length) p.tracks.splice(p.tracks.indexOf(same[same.length - 1]) + 1, 0, t);
  else p.tracks.push(t);
  p.tracks = sortTracks(p.tracks);
  return t;
}
export function trackOf(p: Project, kind: TrackKind) { return p.tracks.find(t => t.kind === kind) || addTrack(p, kind); }
export const mainTrack = (p: Project) => { const v = p.tracks.filter(t => t.kind === "video"); return v[v.length - 1] || trackOf(p, "video"); };
export const findItem = (p: Project, id: string) => { for (const t of p.tracks) { const i = t.items.find(x => x.id === id); if (i) return { track: t, item: i }; } return null; };
export const mediaOf = (p: Project, id?: string) => (id ? p.media.find(m => m.id === id) : undefined);

export function duration(p: Project) {
  let d = 0; for (const t of p.tracks) for (const i of t.items) d = Math.max(d, end(i));
  return r3(d);
}
export function frameSize(p: Project): [number, number] {
  if (p.format !== "original") return FORMATS[p.format];
  const w = p.srcW || 1920, h = p.srcH || 1080, k = Math.min(1, 1920 / Math.max(w, h));
  return [Math.round(w * k / 2) * 2, Math.round(h * k / 2) * 2];
}
export const srcTime = (i: Item, t: number) => (i.in || 0) + (t - i.start) * (i.speed || 1);
export const activeAt = (t: Track, time: number) => t.items.filter(i => time >= i.start - 1e-6 && time < end(i) - 1e-6);
const sorted = (t: Track) => t.items.sort((a, b) => a.start - b.start);

/* ---------- placing items ---------- */
// the free place on a track nearest to `at` for an item of length dur (other items are not moved)
export function freeSpot(t: Track, at: number, dur: number, skip?: string) {
  const others = t.items.filter(i => i.id !== skip).sort((a, b) => a.start - b.start);
  const fits = (s: number) => s >= -1e-6 && others.every(i => s + dur <= i.start + 1e-6 || s >= end(i) - 1e-6);
  if (fits(at)) return Math.max(0, at);
  const cands = [0, ...others.map(end), ...others.map(i => i.start - dur)].filter(fits);
  if (!cands.length) return null;
  return cands.reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a));
}
export const fullBox = (): Box => ({ x: 0.5, y: 0.5, w: 1, h: 1 });

export function itemForMedia(p: Project, m: Media, start: number, overlay = false): Item {
  const dur = m.kind === "image" ? IMAGE_DUR : Math.max(MIN_ITEM, m.dur || IMAGE_DUR);
  const it: Item = { id: uid(), start: r3(start), dur: r3(dur), media: m.id, in: 0, name: m.name };
  if (m.kind !== "audio") {
    const [W, H] = frameSize(p), ar = (m.w || 16) / (m.h || 9), car = W / H;
    // the main picture fills the frame (contain); a picture over it starts smaller, in the middle
    if (overlay) { const w = 0.5, h = Math.min(0.9, w * car / ar); it.box = { x: 0.5, y: 0.5, w: r3(h * ar / car), h: r3(h) }; it.fit = "fill"; }
    else { it.box = fullBox(); it.fit = "contain"; }
    it.opacity = 1;
  }
  if (m.kind !== "image") { it.volume = 1; it.fadeIn = 0; it.fadeOut = 0; }
  return it;
}
// Adds a media file: video and pictures go to the main video track (after what is there, or at `at`), sound to a sound track.
// With overlay, a video or picture goes on a track above the main one at `at` (picture in picture).
export function addMedia(p: Project, m: Media, at?: number, opts: { overlay?: boolean; trackId?: string } = {}): Item {
  if (!p.media.some(x => x.id === m.id)) p.media.push(m);
  if (m.kind === "video" && !p.media.some(x => x.id !== m.id && x.kind === "video") && m.w && m.h) { p.srcW = m.w; p.srcH = m.h; }
  let t = opts.trackId ? p.tracks.find(x => x.id === opts.trackId) : undefined;
  const kind: TrackKind = m.kind === "audio" ? "audio" : "video";
  if (t && t.kind !== kind) t = undefined;
  const overlay = !!opts.overlay || (!!t && kind === "video" && t !== mainTrack(p));
  if (!t) t = kind === "audio" ? trackOf(p, "audio") : overlay ? (p.tracks.find(x => x.kind === "video" && x !== mainTrack(p)) || addTrack(p, "video")) : mainTrack(p);
  if (kind === "video" && !overlay && t === mainTrack(p)) return insertMain(p, m, at == null ? 1e9 : at);
  const it = itemForMedia(p, m, 0, overlay && kind === "video");
  const want = at == null ? (kind === "video" && !overlay ? Math.max(0, ...t.items.map(end)) : 0) : at;
  let s = freeSpot(t, want, it.dur);
  if (s == null) { t = addTrack(p, kind); s = Math.max(0, want); if (kind === "video") { it.box = itemForMedia(p, m, 0, true).box; it.fit = "fill"; } }
  it.start = r3(s); t.items.push(it); sorted(t);
  return it;
}
export function addText(p: Project, at: number, text = "Naslov", over: Partial<Item> = {}): Item {
  const t = trackOf(p, "text");
  let s = freeSpot(t, at, TEXT_DUR);
  let tt = t;
  if (s == null) { tt = addTrack(p, "text"); s = at; }
  const it: Item = { id: uid(), start: r3(s), dur: TEXT_DUR, kind: "text", text, x: 0.5, y: 0.18, style: defaultTextStyle(), anim: "pop", out: "fade", ...over };
  tt.items.push(it); sorted(tt); return it;
}
export function addFx(p: Project, at: number, fx: string, dur = 3): Item {
  let t = trackOf(p, "fx"), s = freeSpot(t, at, dur);
  if (s == null) { t = addTrack(p, "fx"); s = at; }
  const it: Item = { id: uid(), start: r3(s), dur, fx, amount: 0.7, name: fx };
  t.items.push(it); sorted(t); return it;
}

/* ---------- editing ---------- */
// the longest an item may get: a video or sound cannot show more than its file has
export function maxDur(p: Project, i: Item) {
  const m = mediaOf(p, i.media);
  if (!m || m.kind === "image") return 36000;
  return Math.max(MIN_ITEM, (m.dur - (i.in || 0)) / (i.speed || 1));
}
export function splitItem(p: Project, id: string, at: number): Item | null {
  const f = findItem(p, id); if (!f) return null;
  const { track, item } = f;
  if (at <= item.start + MIN_ITEM || at >= end(item) - MIN_ITEM) return null;
  const left = at - item.start, b: Item = structuredClone(item);
  b.id = uid(); b.start = r3(at); b.dur = r3(item.dur - left);
  item.dur = r3(left);
  if (item.media) b.in = r3((item.in || 0) + left * (item.speed || 1));
  if (item.src != null || item.trs) {           // a caption: the words are shared out by the time
    const ratio = left / (left + b.dur), cut = (s: string) => { const w = s.split(/\s+/).filter(Boolean), k = Math.max(1, Math.min(w.length - 1, Math.round(w.length * ratio))); return w.length < 2 ? [s, ""] : [w.slice(0, k).join(" "), w.slice(k).join(" ")]; };
    const [a1, b1] = cut(item.src || ""); item.src = a1; b.src = b1;
    if (item.trs) { b.trs = {}; for (const [k, v] of Object.entries(item.trs)) { const [x, y] = cut(v); item.trs[k] = x; b.trs[k] = y; } }
    if (item.w) { b.w = item.w.filter(w => w[0] >= at); item.w = item.w.filter(w => w[0] < at); }
  }
  if (item.fadeOut) { b.fadeOut = item.fadeOut; item.fadeOut = 0; }
  if (b.fadeIn) b.fadeIn = 0;
  track.items.push(b); sorted(track);
  return b;
}
// Moves the start or the end of an item; the other edge stays where it is.
export function trimItem(p: Project, id: string, edge: "start" | "end", to: number) {
  const f = findItem(p, id); if (!f) return;
  const { track, item } = f, others = track.items.filter(i => i.id !== id);
  if (edge === "end") {
    const limit = Math.min(maxDur(p, item), ...others.filter(i => i.start >= item.start + 1e-6).map(i => i.start - item.start));
    item.dur = r3(clamp(to - item.start, MIN_ITEM, limit));
  } else {
    const e = end(item), prevEnd = Math.max(0, ...others.filter(i => end(i) <= item.start + 1e-6).map(end));
    let s = clamp(to, prevEnd, e - MIN_ITEM);
    if (item.media && mediaOf(p, item.media)?.kind !== "image") s = Math.max(s, item.start - (item.in || 0) / (item.speed || 1));
    if (item.media) item.in = r3(Math.max(0, (item.in || 0) + (s - item.start) * (item.speed || 1)));
    item.dur = r3(e - s); item.start = r3(s);
  }
}
// Moves an item to a new start (and maybe to another track of the same kind). Returns false when there is no room.
export function moveItem(p: Project, id: string, to: number, trackId?: string) {
  const f = findItem(p, id); if (!f) return false;
  let dest = f.track;
  if (trackId && trackId !== f.track.id) {
    const t = p.tracks.find(x => x.id === trackId);
    const okKind = t && (t.kind === f.track.kind || (f.track.kind === "video" && t.kind === "video"));
    if (t && okKind && !t.locked) dest = t;
  }
  const s = freeSpot(dest, Math.max(0, to), f.item.dur, id);
  if (s == null) return false;
  if (dest !== f.track) {
    f.track.items = f.track.items.filter(i => i.id !== id); dest.items.push(f.item);
    // a picture moved above the main track becomes a smaller picture over it; moved down to the main track it fills the frame again
    if (dest.kind === "video" && f.item.media) {
      const main = mainTrack(p) === dest;
      if (main) { f.item.box = fullBox(); f.item.fit = "contain"; }
      else if (f.track === mainTrack(p)) { const m = mediaOf(p, f.item.media); if (m) { const k = itemForMedia(p, m, 0, true); f.item.box = k.box; f.item.fit = "fill"; } }
    }
  }
  shiftItem(f.item, r3(s) - f.item.start); sorted(dest);
  return true;
}
export function deleteItems(p: Project, ids: string[], ripple = false) {
  for (const t of p.tracks) {
    const gone = t.items.filter(i => ids.includes(i.id));
    if (!gone.length || t.locked) continue;
    t.items = t.items.filter(i => !ids.includes(i.id));
    if (ripple) for (const g of gone.sort((a, b) => b.start - a.start)) for (const i of t.items) if (i.start >= end(g) - 1e-6) i.start = r3(i.start - g.dur);
  }
  dropEmptyTracks(p);
}
// tracks without items are removed, except the main video track
export function dropEmptyTracks(p: Project) {
  const main = mainTrack(p);
  p.tracks = p.tracks.filter(t => t.items.length || t === main);
}
// Removes the time a..b from the whole timeline (every unlocked track): what lies inside goes, what crosses is cut, and
// everything after moves left. This is "remove a part" (the scissors-with-a-gap tool), different from splitting one item.
export function removeRange(p: Project, a: number, b: number) {
  if (b - a < MIN_ITEM / 2) return;
  const len = b - a;
  for (const t of p.tracks) {
    if (t.locked) continue;
    if (t.kind === "captions") { cutCaptions(t, a, b); continue; }
    const out: Item[] = [];
    for (const i of t.items) {
      const e = end(i);
      if (e <= a + 1e-6) { out.push(i); continue; }
      if (i.start >= b - 1e-6) { shiftItem(i, -len); out.push(i); continue; }
      if (i.start >= a && e <= b) continue;                    // fully inside
      if (i.start < a && e > b) {                               // crosses both edges: keep both ends, joined
        const rest = structuredClone(i); rest.id = uid(); rest.start = r3(a); rest.dur = r3(e - b);
        if (i.media) rest.in = r3((i.in || 0) + (b - i.start) * (i.speed || 1));
        if (i.w) { rest.w = i.w.filter(w => w[0] >= b).map(([s, x]) => [r3(s - len), r3(x - len)]); i.w = i.w.filter(w => w[0] < a); }
        i.dur = r3(a - i.start); rest.fadeIn = 0; i.fadeOut = 0;
        out.push(i, rest); continue;
      }
      if (i.start < a) { i.dur = r3(a - i.start); out.push(i); continue; }   // ends inside: cut its end
      const cut = b - i.start;                                   // starts inside: cut its start
      if (i.media) i.in = r3((i.in || 0) + cut * (i.speed || 1));
      i.start = r3(a); i.dur = r3(e - b);
      if (i.w) i.w = i.w.filter(w => w[0] >= b).map(([s, x]) => [r3(s - len), r3(x - len)]);
      out.push(i);
    }
    t.items = out.filter(i => i.dur >= MIN_ITEM / 2); sorted(t);
  }
  // the named clips keep pointing at the same moments
  if (p.clips) p.clips = p.clips.map(c => ({ ...c, a: r3(mapOut(c.a, a, b)), b: r3(mapOut(c.b, a, b)) })).filter(c => c.b - c.a > 0.2);
  if (p.range) { const ra = mapOut(p.range[0], a, b), rb = mapOut(p.range[1], a, b); p.range = rb - ra > 0.2 ? [r3(ra), r3(rb)] : null; }
  dropEmptyTracks(p);
}
const mapOut = (t: number, a: number, b: number) => (t <= a ? t : t >= b ? t - (b - a) : a);
// Captions lose exactly the words spoken in the removed time (when the times of their words are known); the rest joins up.
function cutCaptions(t: Track, a: number, b: number) {
  const len = b - a, out: Item[] = [];
  for (const i of t.items) {
    const e = end(i);
    if (e <= a + 1e-6) { out.push(i); continue; }
    if (i.start >= b - 1e-6) { shiftItem(i, -len); out.push(i); continue; }
    const ws = String(i.src || "").split(/\s+/).filter(Boolean);
    const s2 = mapOut(i.start, a, b), e2 = mapOut(e, a, b);
    if (i.w && i.w.length === ws.length && ws.length) {
      const keep = ws.map((w, k) => ({ w, s: i.w![k][0], e: i.w![k][1] })).filter(x => x.e <= a + 0.02 || x.s >= b - 0.02);
      if (!keep.length || e2 - s2 < MIN_ITEM) continue;
      i.src = keep.map(x => x.w).join(" ");
      i.w = keep.map(x => [r3(mapOut(x.s, a, b)), r3(mapOut(x.e, a, b))] as [number, number]);
    } else if (e2 - s2 < MIN_ITEM) continue;
    i.start = r3(s2); i.dur = r3(e2 - s2); out.push(i);
  }
  t.items = out; sorted(t);
}
export function shiftItem(i: Item, d: number) {
  i.start = r3(Math.max(0, i.start + d));
  if (i.w) i.w = i.w.map(([x, y]) => [r3(x + d), r3(y + d)] as [number, number]);
}
// Opens a gap of length d at time `at` on every unlocked track: what starts at or after it moves right.
export function insertGap(p: Project, at: number, d: number) {
  if (d <= 0) return;
  for (const t of p.tracks) { if (t.locked) continue; for (const i of t.items) if (i.start >= at - 1e-6) shiftItem(i, d); }
  if (p.clips) p.clips = p.clips.map(c => ({ ...c, a: c.a >= at ? r3(c.a + d) : c.a, b: c.b > at ? r3(c.b + d) : c.b }));
}

/* ---------- the main track works like CapCut: its clips always sit one after another ---------- */
export const isMain = (p: Project, id: string) => mainTrack(p).items.some(i => i.id === id);
// Deleting a clip of the main track removes its time from the whole timeline (captions and pictures over it go too).
export function deleteMain(p: Project, id: string) {
  const it = mainTrack(p).items.find(i => i.id === id); if (!it) return;
  removeRange(p, it.start, end(it));
}
// Trimming a clip of the main track: shorter removes that time everywhere, longer opens room for it everywhere.
export function trimMain(p: Project, id: string, edge: "start" | "end", to: number) {
  const it = mainTrack(p).items.find(i => i.id === id); if (!it) return;
  const s0 = it.start, e0 = end(it);
  if (edge === "end") {
    const want = clamp(to, s0 + MIN_ITEM, s0 + maxDur(p, it));
    if (want < e0) removeRange(p, want, e0);
    else if (want > e0) { const d = want - e0; insertGap(p, e0, d); const x = findItem(p, id)!.item; x.dur = r3(x.dur + d); }
  } else {
    // the start can move left only as far as the file has more picture before
    const room = (it.in || 0) / (it.speed || 1), want = clamp(to, s0 - room, e0 - MIN_ITEM);
    if (want > s0) removeRange(p, s0, want);
    else if (want < s0) {
      const d = s0 - want; insertGap(p, s0, d);
      const x = findItem(p, id)!.item; x.start = r3(s0); x.in = r3(Math.max(0, (x.in || 0) - d * (x.speed || 1))); x.dur = r3(x.dur + d);
    }
  }
}
// Moves a clip of the main track to another place in the order; what lies over it (titles, pictures, captions, its sound) goes with it.
export function reorderMain(p: Project, id: string, toIndex: number) {
  const main = mainTrack(p), list = [...main.items].sort((a, b) => a.start - b.start), from = list.findIndex(i => i.id === id);
  if (from < 0) return;
  toIndex = clamp(toIndex, 0, list.length - 1); if (toIndex === from) return;
  const attached = new Map<string, Item[]>();
  for (const c of list) attached.set(c.id, []);
  for (const t of p.tracks) { if (t === main || t.locked) continue; for (const i of t.items) { const c = list.find(c => i.start >= c.start - 1e-6 && i.start < end(c) - 1e-6); if (c) attached.get(c.id)!.push(i); } }
  const [m] = list.splice(from, 1); list.splice(toIndex, 0, m);
  let at = list.length ? Math.min(...main.items.map(i => i.start)) : 0;
  for (const c of list) { const d = at - c.start; if (Math.abs(d) > 1e-6) { for (const i of attached.get(c.id)!) shiftItem(i, d); c.start = r3(at); } at += c.dur; }
  sorted(main);
  for (const t of p.tracks) sorted(t);
}
// The place where a clip dropped (or added) at time t goes on the main track: before or after the clip under t.
export function mainSlot(p: Project, t: number, skip?: string) {
  const list = mainTrack(p).items.filter(i => i.id !== skip).sort((a, b) => a.start - b.start);
  for (let k = 0; k < list.length; k++) if (t < list[k].start + list[k].dur / 2) return { index: k, at: list[k].start };
  return { index: list.length, at: list.length ? end(list[list.length - 1]) : 0 };
}
// Puts a media file on the main track at time t: the clips after it (and everything over them) move right.
export function insertMain(p: Project, m: Media, t: number): Item {
  if (!p.media.some(x => x.id === m.id)) p.media.push(m);
  if (m.kind === "video" && !p.media.some(x => x.id !== m.id && x.kind === "video") && m.w && m.h) { p.srcW = m.w; p.srcH = m.h; }
  const main = mainTrack(p), it = itemForMedia(p, m, 0, false), slot = mainSlot(p, t);
  insertGap(p, slot.at, it.dur);
  it.start = r3(slot.at); main.items.push(it); sorted(main);
  return it;
}
// Takes the sound of a video out to its own item on a sound track, so it can be moved, cut or faded on its own.
export function detachAudio(p: Project, id: string): Item | null {
  const f = findItem(p, id); if (!f || f.item.detached) return null;
  const m = mediaOf(p, f.item.media); if (!m || m.kind !== "video" || !m.hasAudio) return null;
  const a: Item = { id: uid(), start: f.item.start, dur: f.item.dur, media: m.id, in: f.item.in, speed: f.item.speed, name: m.name, volume: f.item.volume ?? 1, fadeIn: f.item.fadeIn || 0, fadeOut: f.item.fadeOut || 0, link: f.item.id };
  let t = p.tracks.find(x => x.kind === "audio" && freeSpot(x, a.start, a.dur) === a.start);
  if (!t) t = addTrack(p, "audio");
  t.items.push(a); sorted(t);
  f.item.detached = true; f.item.volume = 0;
  return a;
}
// Covers a part of the video with a picture or another video (full frame) while the sound underneath goes on.
export function coverWith(p: Project, m: Media, from: number, to: number): Item {
  if (!p.media.some(x => x.id === m.id)) p.media.push(m);
  const dur = r3(Math.max(MIN_ITEM, m.kind === "video" ? Math.min(to - from, m.dur) : to - from));
  const main = mainTrack(p);
  let t = p.tracks.find(x => x.kind === "video" && x !== main && freeSpot(x, from, dur) === from);
  if (!t) t = addTrack(p, "video");
  const it: Item = { id: uid(), start: r3(from), dur, media: m.id, in: 0, name: m.name, box: fullBox(), fit: "cover", opacity: 1, vin: "fade" };
  if (m.kind === "video") { it.volume = 0; it.fadeIn = 0; it.fadeOut = 0; }
  t.items.push(it); sorted(t);
  return it;
}

// Deletes items: clips of the main track take their time with them (CapCut), the others leave a gap unless ripple is asked for.
export function deleteAny(p: Project, ids: string[], ripple = false) {
  const main = mainTrack(p), mainIds = ids.filter(id => main.items.some(i => i.id === id));
  const rest = ids.filter(id => !mainIds.includes(id));
  if (rest.length) deleteItems(p, rest, ripple);
  for (const id of [...mainIds].sort((a, b) => (findItem(p, b)?.item.start || 0) - (findItem(p, a)?.item.start || 0))) deleteMain(p, id);
}

/* ---------- named clips (parts exported as separate videos) ---------- */
export function addClip(p: Project, a: number, b: number, name?: string): Clip {
  p.clips = p.clips || [];
  const c: Clip = { id: uid("cl"), name: (name || "Klip " + (p.clips.length + 1)).slice(0, 80), a: r3(Math.min(a, b)), b: r3(Math.max(a, b)) };
  p.clips.push(c); p.clips.sort((x, y) => x.a - y.a);
  return c;
}

/* ---------- the words of the speech, for editing by text ---------- */
export type Word = { cid: string; k: number; text: string; s: number; e: number };
// Every word of the captions with its time: the recognized time when there is one, otherwise shared out by length.
export function wordsOf(p: Project): Word[] {
  const t = captionTrack(p); if (!t) return [];
  const out: Word[] = [];
  for (const i of t.items) {
    const ws = String(i.src || "").split(/\s+/).filter(Boolean); if (!ws.length) continue;
    if (i.w && i.w.length === ws.length) { ws.forEach((w, k) => out.push({ cid: i.id, k, text: w, s: i.w![k][0], e: i.w![k][1] })); continue; }
    const total = ws.reduce((n, w) => n + w.length + 1, 0); let at = i.start;
    ws.forEach((w, k) => { const d = i.dur * (w.length + 1) / total; out.push({ cid: i.id, k, text: w, s: r3(at), e: r3(at + d) }); at += d; });
  }
  return out.sort((a, b) => a.s - b.s);
}
export const FILLERS = ["ovaj", "ovaaa", "ovaa", "ovajj", "hm", "hmm", "mhm", "mm", "eee", "ee", "eh", "ah", "aaa", "aa", "uh", "um", "uhm", "er", "erm", "znači", "kao", "like"];
export const isFiller = (w: string) => FILLERS.includes(w.toLowerCase().replace(/[^\p{L}]/gu, ""));
// the edges a moved or trimmed item snaps to: the playhead, the start, and the edges of every other item
export function snapPoints(p: Project, skip: string[], playhead: number) {
  const s = new Set<number>([0, r3(playhead)]);
  for (const t of p.tracks) for (const i of t.items) if (!skip.includes(i.id)) { s.add(i.start); s.add(r3(end(i))); }
  return [...s];
}
export function snap(t: number, points: number[], tol: number) {
  let best = t, d = tol;
  for (const x of points) { const k = Math.abs(x - t); if (k < d) { d = k; best = x; } }
  return best;
}

/* ---------- captions ---------- */
export const captionTrack = (p: Project) => p.tracks.find(t => t.kind === "captions");
export const captionText = (p: Project, i: Item, lang = p.captions.show) => (lang === "src" ? i.src || "" : (i.trs && i.trs[lang]) || "");
// the captions in the form the caption engine uses (core.js buildCues, toSrt): s, e, src, tr (the shown text), w, own
export function captionSegs(p: Project, lang = p.captions.show) {
  const t = captionTrack(p); if (!t) return [];
  return t.items.map(i => ({ s: i.start, e: end(i), src: i.src || "", tr: lang === "src" ? i.src || "" : (i.trs && i.trs[lang]) || "", w: i.w, own: i.own, id: i.id }));
}
// replaces the captions with segments from the recognition ({s, e, src, w}); the times are on the timeline
export function setCaptions(p: Project, segs: { s: number; e: number; src: string; w?: [number, number][] }[], lang: string) {
  let t = captionTrack(p);
  if (!t) t = addTrack(p, "captions");
  t.items = segs.filter(g => g.e - g.s > 0.04 && String(g.src || "").trim()).map(g => ({ id: uid("c"), start: r3(g.s), dur: r3(g.e - g.s), src: String(g.src).trim(), trs: {}, w: g.w }));
  sorted(t);
  p.captions.lang = lang; p.captions.show = "src"; p.captions.langs = [];
}
export function setTranslation(p: Project, lang: string, texts: Record<string, string>) {
  const t = captionTrack(p); if (!t) return;
  for (const i of t.items) { i.trs = i.trs || {}; if (texts[i.id] != null) i.trs[lang] = texts[i.id]; }
  if (!p.captions.langs.includes(lang)) p.captions.langs.push(lang);
}
export function addCaption(p: Project, at: number, text = ""): Item {
  let t = captionTrack(p); if (!t) t = addTrack(p, "captions");
  const s = freeSpot(t, at, 2) ?? at;
  const it: Item = { id: uid("c"), start: r3(s), dur: 2, src: text, trs: {} };
  t.items.push(it); sorted(t); return it;
}
export function shiftCaptions(p: Project, d: number) {
  const t = captionTrack(p); if (!t) return;
  for (const i of t.items) { i.start = r3(Math.max(0, i.start + d)); if (i.w) i.w = i.w.map(([a, b]) => [r3(a + d), r3(b + d)]); }
}

/* ---------- clean-up of a project read from storage or a file ---------- */
const COLOR = /^#[0-9a-f]{6}$/i;
const okColor = (c: unknown, d: string) => (typeof c === "string" && COLOR.test(c) ? c : d);
export function cleanProject(raw: any): Project | null {
  if (!raw || typeof raw !== "object" || raw.v !== 2 || !Array.isArray(raw.tracks)) return null;
  const p = { ...newProject(), ...raw } as Project;
  p.name = String(p.name || "Projekt").slice(0, 120);
  if (!["9:16", "1:1", "4:5", "16:9", "original"].includes(p.format)) p.format = "9:16";
  p.bg = { color: okColor(p.bg && p.bg.color, "#000000"), blur: !!(p.bg && p.bg.blur) };
  p.media = (Array.isArray(p.media) ? p.media : []).filter(m => m && typeof m.id === "string");
  p.tracks = sortTracks(p.tracks.filter(t => t && Array.isArray(t.items) && ["video", "audio", "text", "captions", "fx"].includes(t.kind)));
  if (!p.tracks.some(t => t.kind === "video")) p.tracks.push(newTrack("video", "V1"));
  for (const t of p.tracks) t.items = t.items.filter(i => i && typeof i.id === "string" && Number.isFinite(i.start) && i.dur > 0);
  p.clips = (Array.isArray(p.clips) ? p.clips : []).filter(c => c && typeof c.id === "string" && Number.isFinite(c.a) && c.b > c.a).map(c => ({ id: c.id, name: String(c.name || "Klip").slice(0, 80), a: c.a, b: c.b }));
  p.captions = { ...newProject().captions, ...(p.captions || {}), style: { ...defaultCaptionStyle(), ...((p.captions && p.captions.style) || {}) } };
  return p;
}
