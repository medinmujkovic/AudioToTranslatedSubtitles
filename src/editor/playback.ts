// The preview: plays the timeline in real time. Every video and sound item gets its own media element, which is started,
// stopped and kept in step with the playhead; the frame is drawn on the canvas by compose.ts 60 times a second.
import type { Item, Project } from "./types";
import { activeAt, duration, end, frameSize, mediaOf, srcTime } from "./model";
import { drawProject, type Frame } from "./compose";
import { clock, ed } from "./store";
import * as M from "./media";
import { cutout } from "./bgremove";

const els = new Map<string, HTMLMediaElement>();
let drawnOnce = false;
let canvas: HTMLCanvasElement | null = null, raf = 0, started = 0, t0 = 0, watermark = false, lastDraw = "";
let onEnded: (() => void) | null = null;

function elFor(p: Project, it: Item): HTMLMediaElement | null {
  const m = mediaOf(p, it.media); if (!m || m.kind === "image" || !M.has(m.id)) return null;
  let e = els.get(it.id);
  if (!e || e.dataset.media !== m.id) {
    if (e) { e.pause(); e.removeAttribute("src"); e.load(); }
    e = document.createElement(m.kind === "video" ? "video" : "audio");
    (e as HTMLVideoElement).playsInline = true; e.preload = "auto"; e.crossOrigin = "anonymous"; e.src = M.urlOf(m.id); e.dataset.media = m.id;
    e.addEventListener("seeked", () => draw(true));
    e.addEventListener("canplay", () => draw(true));
    e.addEventListener("loadeddata", () => draw(true));
    els.set(it.id, e);
  }
  return e;
}
function fade(it: Item, t: number) {
  const a = it.fadeIn ? Math.min(1, (t - it.start) / it.fadeIn) : 1, b = it.fadeOut ? Math.min(1, (end(it) - t) / it.fadeOut) : 1;
  return Math.max(0, Math.min(a, b));
}
const frame = (p: Project) => (it: Item): Frame | null => {
  const m = mediaOf(p, it.media); if (!m) return null;
  if (m.kind === "image") { const im = M.imageOf(m.id); return im && im.naturalWidth ? { el: im, w: im.naturalWidth, h: im.naturalHeight } : null; }
  const e = els.get(it.id) as HTMLVideoElement | undefined;
  return e && e.readyState >= 2 && e.videoWidth ? { el: e, w: e.videoWidth, h: e.videoHeight } : null;
};

// keeps every element in step with time t: active items play (or show the right frame), the others are paused
function syncEls(p: Project, t: number, playing: boolean) {
  const live = new Set<string>();
  for (const tr of p.tracks) {
    if (tr.kind !== "video" && tr.kind !== "audio") continue;
    for (const it of tr.items) {
      const near = t >= it.start - 1.5 && t < end(it);
      if (!near) continue;
      const e = elFor(p, it); if (!e) continue;
      live.add(it.id);
      const active = t >= it.start && t < end(it), want = Math.max(0, srcTime(it, Math.max(t, it.start)));
      e.muted = !!tr.muted; e.volume = Math.max(0, Math.min(1, (it.volume ?? 1) * fade(it, t)));
      const rate = it.speed || 1; if (e.playbackRate !== rate) e.playbackRate = rate;
      if (playing && active) {
        if (Math.abs(e.currentTime - want) > 0.3) e.currentTime = want;
        if (e.paused) e.play().catch(() => {});
      } else {
        if (!e.paused) e.pause();
        if (Math.abs(e.currentTime - want) > 0.02) e.currentTime = want;        // ready for its start, or the exact frame when paused
      }
    }
  }
  for (const [id, e] of els) if (!live.has(id) && !e.paused) e.pause();
}

export function draw(force = false) {
  if (!canvas) return;
  const p = ed.get().p; if (!p) return;
  const { t, playing } = clock.get();
  const key = t + "|" + p.updated;
  if (!force && !playing && key === lastDraw) return;
  // while a video is still looking for its frame (after a jump), the last good picture stays on screen instead of a black one
  const waiting = p.tracks.some(tr => tr.kind === "video" && !tr.hidden && activeAt(tr, t).some(it => {
    const m = mediaOf(p, it.media); if (!m || m.kind !== "video") return false;
    const e = els.get(it.id) as HTMLVideoElement | undefined; return !e || e.readyState < 2 || e.seeking;
  }));
  if (waiting && drawnOnce) return;
  lastDraw = key; drawnOnce = true;
  const ctx = canvas.getContext("2d")!;
  drawProject(ctx, canvas.width, canvas.height, p, t, { frame: frame(p), cutout }, { watermark });
}
function loop() {
  raf = 0;
  const { playing } = clock.get(), p = ed.get().p;
  if (!playing || !p) return;
  const range = p.range, stopAt = range ? range[1] : duration(p);
  let t = t0 + (performance.now() - started) / 1000;
  if (t >= stopAt) { t = stopAt; clock.set({ t, playing: false }); syncEls(p, t, false); draw(true); onEnded && onEnded(); return; }
  clock.set({ t }); syncEls(p, t, true); draw();
  raf = requestAnimationFrame(loop);
}
export function play() {
  const p = ed.get().p; if (!p) return;
  let t = clock.get().t; const d = duration(p);
  if (d <= 0) return;
  if (t >= d - 0.05) t = p.range ? p.range[0] : 0;
  t0 = t; started = performance.now(); clock.set({ t, playing: true });
  syncEls(p, t, true);
  if (!raf) raf = requestAnimationFrame(loop);
}
export function pause() { clock.set({ playing: false }); const p = ed.get().p; if (p) syncEls(p, clock.get().t, false); draw(true); }
export const toggle = () => (clock.get().playing ? pause() : play());
// seeking while playing restarts the real-time clock from the new place
export function seekTo(t: number) {
  const p = ed.get().p; if (!p) return;
  t = Math.max(0, Math.min(t, duration(p)));
  if (clock.get().playing) { t0 = t; started = performance.now(); }
  clock.set({ t }); syncEls(p, t, clock.get().playing); draw(true);
}
export function attach(c: HTMLCanvasElement | null, wm = false) {
  canvas = c; watermark = wm; drawnOnce = false;
  if (c) { const p = ed.get().p; if (p) { syncEls(p, clock.get().t, false); draw(true); } }
}
export function setWatermark(on: boolean) { watermark = on; draw(true); }
export function sizeCanvas(c: HTMLCanvasElement, boxW: number, boxH: number) {
  const p = ed.get().p; if (!p) return { w: 0, h: 0 };
  const [W, H] = frameSize(p), k = Math.min(boxW / W, boxH / H), dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = Math.max(40, Math.floor(W * k)), cssH = Math.max(40, Math.floor(H * k));
  // the canvas is drawn at screen size (at most 1280 on its long side): fast enough to play smoothly, sharp on the screen
  const s = Math.min(1, 1280 / Math.max(cssW * dpr, cssH * dpr));
  const pw = Math.round(cssW * dpr * s), ph = Math.round(cssH * dpr * s);
  if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
  c.style.width = cssW + "px"; c.style.height = cssH + "px";
  draw(true);
  return { w: cssW, h: cssH };
}
export function onEnd(fn: typeof onEnded) { onEnded = fn; }
// after an edit: elements of items that are gone are dropped, and the frame is drawn again
export function refresh() {
  const p = ed.get().p; if (!p) return;
  const ids = new Set(p.tracks.flatMap(t => t.items.map(i => i.id)));
  for (const [id, e] of els) if (!ids.has(id)) { e.pause(); e.removeAttribute("src"); e.load(); els.delete(id); }
  syncEls(p, clock.get().t, clock.get().playing); draw(true);
}
export function stopAll() { clock.set({ playing: false }); for (const e of els.values()) { e.pause(); e.removeAttribute("src"); e.load(); } els.clear(); }
export const activeVisual = (p: Project, t: number) => p.tracks.filter(tr => tr.kind === "video").flatMap(tr => activeAt(tr, t));
