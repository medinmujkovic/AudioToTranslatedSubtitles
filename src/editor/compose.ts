// Draws one frame of the timeline: background, the video tracks from the bottom one up (each item in its box, with crop,
// colour filter, slow zoom, in and out animation, rounding and the cut-out of the person), the effects track, titles and
// elements, captions and the plan's watermark. The preview, the template pictures and the export all use this.
import type { CaptionStyle, Item, Project } from "./types";
import { activeAt, captionSegs, end, frameSize, srcTime } from "./model";
// @ts-ignore engine module
import * as R from "@engine/render.js";
// @ts-ignore engine module
import * as Sc from "@engine/scene.js";
// @ts-ignore engine module
import * as C from "@engine/core.js";

export type Frame = { el: CanvasImageSource; w: number; h: number };
export type Sources = { frame: (it: Item, srcT: number) => Frame | null; cutout?: (it: Item, f: Frame) => CanvasImageSource | null };
export type DrawOpts = { captions?: boolean; watermark?: boolean; cues?: Cue[]; hideTracks?: Set<string> };
export type Cue = { s: number; e: number; lines: string[]; own?: Partial<CaptionStyle>; wt?: number[] };

const scratch: Record<string, HTMLCanvasElement | OffscreenCanvas> = {};
function mk(name: string, w: number, h: number) {
  let c = scratch[name];
  if (!c) c = scratch[name] = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
  if (c.width !== w) c.width = w; if (c.height !== h) c.height = h;
  return c;
}
export const safeZone = (p: Project) => Sc.safeFor(p.format, p.safe) as { t: number; b: number; l: number; r: number } | null;
export const capStyle = (p: Project) => { const z = safeZone(p); return z ? { ...p.captions.style, safe: z } : p.captions.style; };
export const FX_OVER = ["vignette", "grain", "vhs", "leak", "bars", "glitch"];
export const FX_FRAME = ["shake", "zoom", "pulse"];

// the captions as cues (pages of up to two lines, wrapped to the caption zone), the same for the preview and the export
const mctx = (typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null) as CanvasRenderingContext2D;
let cueKey = "", cueVal: Cue[] = [];
export function buildCues(p: Project, forExport = false): Cue[] {
  const segs = captionSegs(p), [W, H] = frameSize(p), st = capStyle(p);
  const key = JSON.stringify([segs, st, W, H, forExport, p.captions.show]);
  if (key === cueKey) return cueVal;
  const ns = C.NO_SPACE.includes(p.captions.show === "src" ? p.captions.lang : p.captions.show);
  const meas = R.makeMeasure(mctx, W, H, st, null), ch = Math.max(8, +st.chars || 26);
  const width = (s: string) => Math.max(1000 * s.length / ch, meas(s));
  const cues: Cue[] = C.buildCues(segs, (text: string) => { const l = C.wrapLines(text, width, 1000, ns); return l.length ? l : [""]; }, { maxLines: 2, forExport });
  cues.sort((a, b) => a.s - b.s);
  for (let i = 0; i + 1 < cues.length; i++) if (cues[i].e > cues[i + 1].s) cues[i].e = cues[i + 1].s;
  cueKey = key; cueVal = cues.filter(c => c.e - c.s > 0.04);
  return cueVal;
}

// where an item's picture goes: its box in pixels, and the part of the source it shows (contain, cover or fill)
export function placeItem(it: Item, W: number, H: number, sw: number, sh: number) {
  const b = it.box || { x: 0.5, y: 0.5, w: 1, h: 1 }, c = it.crop || { l: 0, t: 0, r: 0, b: 0 };
  const sx0 = sw * c.l, sy0 = sh * c.t, cw = Math.max(2, sw * (1 - c.l - c.r)), chh = Math.max(2, sh * (1 - c.t - c.b));
  let bw = b.w * W, bh = b.h * H, dx = b.x * W - bw / 2, dy = b.y * H - bh / 2;
  let sx = sx0, sy = sy0, sW = cw, sH = chh;
  const ar = cw / chh, bar = bw / bh;
  if ((it.fit || "contain") === "contain") {
    if (ar > bar) { const nh = bw / ar; dy += (bh - nh) / 2; bh = nh; } else { const nw = bh * ar; dx += (bw - nw) / 2; bw = nw; }
  } else if (it.fit === "cover") {
    if (ar > bar) { sW = chh * bar; sx = sx0 + (cw - sW) / 2; } else { sH = cw / bar; sy = sy0 + (chh - sH) / 2; }
  }
  return { dx, dy, dw: bw, dh: bh, sx, sy, sw: sW, sh: sH };
}

function drawVisual(ctx: CanvasRenderingContext2D, W: number, H: number, it: Item, t: number, src: Sources) {
  const f = src.frame(it, srcTime(it, t)); if (!f || !f.w) return;
  const pl = placeItem(it, W, H, f.w, f.h), rel = t - it.start;
  const va = Sc.vidAnim({ vin: it.vin, vout: it.vout, vdur: 0.6 }, rel, it.dur), z = Sc.kbScale(it.kb, rel, it.dur);
  const sw = pl.sw / z, sh = pl.sh / z, sx = pl.sx + (pl.sw - sw) / 2, sy = pl.sy + (pl.sh - sh) / 2;
  let pic: CanvasImageSource = f.el;
  if (it.removeBg && src.cutout) pic = src.cutout(it, f) || f.el;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, (it.opacity ?? 1) * va.a));
  const cx = pl.dx + pl.dw / 2 + va.dx * W, cy = pl.dy + pl.dh / 2 + va.dy * H;
  ctx.translate(cx, cy);
  if (it.box && it.box.rot) ctx.rotate(it.box.rot * Math.PI / 180);
  ctx.scale(va.sc * (it.flip ? -1 : 1), va.sc);
  const fl = [Sc.filterCss(it.filter, it.filterAmt ?? 1), va.blur > 0.3 ? `blur(${va.blur.toFixed(1)}px)` : ""].filter(Boolean).join(" ");
  if (fl && "filter" in ctx) ctx.filter = fl;
  if (it.radius) { R.roundRect(ctx, -pl.dw / 2, -pl.dh / 2, pl.dw, pl.dh, it.radius * Math.min(pl.dw, pl.dh) / 2); ctx.clip(); }
  ctx.drawImage(pic, sx, sy, sw, sh, -pl.dw / 2, -pl.dh / 2, pl.dw, pl.dh);
  ctx.restore();
}

export function textLayer(it: Item) {
  const s = it.style || ({} as any);
  return { id: it.id, text: it.text || "", x: it.x ?? 0.5, y: it.y ?? 0.5, size: s.size ?? 6, font: s.font || "Montserrat", color: s.color || "#ffffff",
    outline: s.outline ?? 0, outlineColor: s.outlineColor || "#000000", box: !!s.box, boxColor: s.boxColor || "#000000", boxOpacity: s.boxOpacity ?? 0.6,
    anim: it.anim || "none", out: it.out || "none", from: it.start, to: end(it), kind: it.kind || "text", st: it.st || "", img: it.img || "", rot: it.rot || 0, lang: "bs" };
}

export function drawProject(ctx: CanvasRenderingContext2D, W: number, H: number, p: Project, t: number, src: Sources, o: DrawOpts = {}) {
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.filter = "none"; ctx.globalAlpha = 1;
  ctx.fillStyle = p.bg.color || "#000"; ctx.fillRect(0, 0, W, H); ctx.restore();
  const tracks = p.tracks.filter(tr => !tr.hidden && !(o.hideTracks && o.hideTracks.has(tr.id)));
  const video = tracks.filter(tr => tr.kind === "video").reverse();            // bottom track first
  // the blurred copy of the main picture behind it, when it does not fill the frame
  if (p.bg.blur && video.length) {
    const it = activeAt(video[0], t)[0];
    const f = it && it.media ? src.frame(it, srcTime(it, t)) : null;
    if (f && f.w && it.fit !== "cover" && it.fit !== "fill") { ctx.save(); R.blurredBackdrop(ctx, W, H, f.el, f.w, f.h, 60); ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(0, 0, W, H); ctx.restore(); }
  }
  for (const tr of video) for (const it of activeAt(tr, t)) if (it.media) drawVisual(ctx, W, H, it, t, src);
  // effects over the picture for their time range
  const fxs = tracks.filter(tr => tr.kind === "fx").flatMap(tr => activeAt(tr, t));
  if (fxs.length) {
    const fx: Record<string, number | boolean | string> = {};
    let filt = "", shake = 0, zoom = 0;
    for (const it of fxs) {
      const a = Math.max(0, Math.min(1, it.amount ?? 0.7)), k = it.fx || "";
      if (k in Sc.FILTERS) filt = Sc.filterCss(k, a);
      else if (k === "shake") shake = a; else if (k === "zoom") zoom = a * Math.min(1, (t - it.start) / Math.max(0.2, it.dur));
      else if (k === "pulse") zoom = a * 0.5 * Math.max(0, 1 - ((t - it.start) % 1) / 0.35);
      else if (k === "bars") fx.bars = true; else fx[k] = a;
    }
    if (filt || shake || zoom) {
      const c = mk("fxA", W, H), cx = c.getContext("2d") as CanvasRenderingContext2D;
      cx.clearRect(0, 0, W, H); cx.drawImage(ctx.canvas, 0, 0);
      const [shx, shy] = Sc.shakeAt(shake, t), sc = 1 + 0.18 * zoom;
      ctx.save(); ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
      if (filt && "filter" in ctx) ctx.filter = filt;
      ctx.translate(W / 2 + shx * W, H / 2 + shy * H); ctx.scale(sc * (shake ? 1.03 : 1), sc * (shake ? 1.03 : 1)); ctx.drawImage(c, -W / 2, -H / 2);
      ctx.restore();
    }
    if (fx.glitch) R.drawGlitch(ctx, W, H, { x: 0, y: 0, w: W, h: H }, { glitch: fx.glitch }, t);
    R.drawOverlays(ctx, W, H, fx, t);
  }
  for (const tr of tracks.filter(x => x.kind === "text").reverse()) for (const it of activeAt(tr, t)) R.drawTextLayer(ctx, W, H, textLayer(it), t, {});
  if (o.captions !== false && tracks.some(x => x.kind === "captions")) {
    const cues = o.cues || buildCues(p), cue = cues.find(c => t >= c.s && t < c.e), st = capStyle(p);
    if (cue) R.drawCaption(ctx, W, H, cue, t, cue.own && Object.keys(cue.own).length ? { ...st, ...cue.own, ...(cue.own.box ? { boxOpacity: st.boxOpacity || 0.85 } : {}) } : st, null);
  }
  if (o.watermark) R.drawWatermark(ctx, W, H);
}
