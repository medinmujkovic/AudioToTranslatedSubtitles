// Draws one video frame on a canvas: background, video box, text layers (scene.js), cover-ups and captions.
// Used for the export, the "exact frame" check and the test clip, so all three look the same.
// The identity scene (original format, full box, no texts) keeps the older path, so old exports stay identical.
// Caption layout rules follow the ASS file of the desktop version.

import { drawElement, elementSize } from "./stickers.js";
import { isIdentity, boxRect, cropRect, textVisible, wrapLines, filterCss, kbScale, vidAnim, shakeAt, textOut, punchAt, glitchAt, fxAt } from "./scene.js";

export const PADX = 0.45, PADY = 0.2, RAD = 0.32;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d = 0) => { const f = parseFloat(v); return Number.isFinite(f) ? f : d; };

export function rgba(hex, a) {
  const h = (hex || "#000000").replace("#", ""), f = h.length === 3 ? h.split("").map(c => c + c).join("") : h;
  const n = parseInt(f.slice(0, 6), 16) || 0;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

const ratioCache = {};
// height of one text cell divided by the font size (ascent + descent), same idea as font_metrics in app3.py
export function cellRatio(ctx, font) {
  if (ratioCache[font]) return ratioCache[font];
  let r = 1.15;
  try {
    ctx.save();
    ctx.font = `700 100px "${font}", sans-serif`;
    const m = ctx.measureText("Hg");
    if (m.fontBoundingBoxAscent !== undefined) r = (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) / 100;
    ctx.restore();
  } catch (e) {}
  return (ratioCache[font] = r);
}

// time inside the cue in seconds, cue length in seconds. Returns alpha (0..1), text scale and vertical offset in pixels.
// animations that work word by word: the said words light up, appear one by one, or the word being said sits in a box
export const WORD_ANIMS = ["karaoke", "words", "boxhl"];
export function animState(kind, rel, dur, H) {
  const fad = (i, o) => clamp(Math.min(i > 0 ? rel / i : 1, o > 0 ? (dur - rel) / o : 1), 0, 1);
  const lerp = (a, b, f) => a + (b - a) * clamp(f, 0, 1);
  switch (kind) {
    case "fade": return { a: fad(0.15, 0.15), sc: 1, dy: 0 };
    case "pop": return { a: fad(0.08, 0.12), sc: lerp(0.75, 1, rel / 0.16), dy: 0 };
    case "bounce": return { a: fad(0.06, 0.10), sc: rel < 0.13 ? lerp(0.70, 1.15, rel / 0.13) : lerp(1.15, 1.0, (rel - 0.13) / 0.12), dy: 0 };
    case "zoom": return { a: fad(0.10, 0.10), sc: lerp(1.4, 1, rel / 0.22), dy: 0 };
    case "slide": return { a: fad(0.12, 0.10), sc: 1, dy: lerp(H * 0.025, 0, rel / 0.18) };
    case "down": return { a: fad(0.12, 0.10), sc: 1, dy: lerp(-H * 0.025, 0, rel / 0.18) };
    case "karaoke": return { a: fad(0.08, 0.08), sc: 1, dy: 0 };
    case "type": return { a: fad(0.04, 0.10), sc: 1, dy: 0 };
    // slam: comes from big and hits its place with a small overshoot
    case "slam": return { a: fad(0.05, 0.10), sc: rel < 0.16 ? lerp(2.2, 0.92, rel / 0.16) : lerp(0.92, 1, (rel - 0.16) / 0.12), dy: 0 };
    // shake: a short shake when it appears
    case "shake": { const k = Math.max(0, 1 - rel / 0.45); return { a: fad(0.05, 0.10), sc: 1, dy: 0, dx: Math.sin(rel * 70) * H * 0.008 * k }; }
    // rise: rises from below with a soft bounce
    case "rise": { const f = clamp(rel / 0.32, 0, 1), e = 1 + 2.2 * Math.pow(f - 1, 3) + 1.2 * Math.pow(f - 1, 2); return { a: fad(0.14, 0.10), sc: 1, dy: (1 - e) * H * 0.06 }; }
    default: return { a: 1, sc: 1, dy: 0 };
  }
}

export function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

// Typewriter: how many letters show rel seconds after the start. A letter every 35 ms, but all are shown by 60% of the caption.
export function typeCount(rel, dur, total) {
  if (total <= 0) return 0;
  const step = Math.min(0.035, dur > 0 && Number.isFinite(dur) ? 0.6 * dur / total : 0.035);
  return Math.max(0, Math.min(total, Math.ceil(rel / Math.max(step, 0.004))));
}
// The lines cut to the first n letters (spaces count too), so the lines keep their place while the text is typed.
export function typedLines(lines, n) {
  let left = n;
  return lines.map(l => { const v = l.slice(0, Math.max(0, left)); left -= l.length + 1; return v; });
}
// Word weights for the karaoke effect (time is shared between words by length, an estimate)
export function karaokeStarts(lines) {
  const flat = lines.join(" ").split(/\s+/).filter(Boolean);
  const wts = flat.map(w => w.length + 1), tot = wts.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  return wts.map(w => { const s = acc / tot; acc += w; return s; });
}

// The caption zone: a fixed rectangle in which the text block is always centered, both ways, whatever the number of lines.
// Without a cover-up it is a band of 88% of the width at the chosen distance from the bottom, as high as two lines.
// With a cover-up that holds the captions it is exactly that cover-up. anchor = {x, y, w, h} (centre and size, as fractions).
export const ZONE_W = 0.88;
export const MIN_ZONE_W = 0.24;
// The left and right edge (fractions of the width) between which the caption zone may lie: the picture without its margins, or the platform zone.
const zoneEdges = st => (st.safe ? [st.safe.l, 1 - st.safe.r] : [(1 - ZONE_W) / 2, 1 - (1 - ZONE_W) / 2]);
// The range of st.x (centre of the zone, fraction of the width): the zone never gets narrower than MIN_ZONE_W of the picture.
export function captionXRange(st) { const [l, r] = zoneEdges(st); return [l + MIN_ZONE_W / 2, r - MIN_ZONE_W / 2]; }
export function captionZone(W, H, st, anchor) {
  const fs = Math.max(10, Math.round(H * num(st.size, 3.4) / 100));
  if (anchor && anchor.w > 0) return { cx: anchor.x * W, cy: anchor.y * H, w: anchor.w * W, h: anchor.h * H, fs };
  const h = 2 * fs + 2 * PADY * fs, sz = st.safe;
  let z;
  if (sz) {   // a platform zone: the band lies between the app's side buttons and above its bottom texts
    // by default the captions sit above the app's bottom texts; once the person moved them (st.yFree) they go exactly where they were put, the zone only warns
    const bottom = st.yFree ? H * num(st.bottom, 24) / 100 : Math.max(H * num(st.bottom, 24) / 100, H * sz.b + fs * 0.3);
    z = { cx: W * (sz.l + (1 - sz.l - sz.r) / 2), cy: H - bottom - h / 2, w: W * (1 - sz.l - sz.r), h, fs };
  } else z = { cx: W / 2, cy: H - H * num(st.bottom, 24) / 100 - h / 2, w: W * ZONE_W, h, fs };
  // st.x: the person moved the captions sideways. The zone follows, and gets narrower so that it stays inside the picture (or the platform zone).
  if (typeof st.x === "number" && Number.isFinite(st.x)) {
    const [l, r] = zoneEdges(st), [lo, hi] = captionXRange(st), x = clamp(st.x, lo, hi);
    z.cx = x * W; z.w = Math.min(z.w, 2 * W * Math.min(x - l, r - x));
  }
  return z;
}
// Returns a function that gives the width of a text line as a share (0..1000) of the room inside the zone, so that lines are wrapped to fit it.
export function makeMeasure(ctx, W, H, st, anchor) {
  const z = captionZone(W, H, st, anchor), em = z.fs / cellRatio(ctx, st.font);
  const room = Math.max(z.w - (st.box ? 2 * PADX * z.fs : 0), z.fs * 3) * 0.97;
  const font = `700 ${em.toFixed(2)}px "${st.font}", "Segoe UI", sans-serif`;
  return s => { ctx.save(); ctx.font = font; const w = ctx.measureText(s).width; ctx.restore(); return 1000 * w / room; };
}

export function drawCaption(ctx, W, H, cue, t, st, anchor) {
  const lines = (cue.lines || []).filter(l => String(l).trim());
  if (!lines.length) return;
  const dur = cue.e - cue.s, rel = t - cue.s;
  const fs = Math.max(10, Math.round(H * num(st.size, 3.4) / 100)), k = H / 1920;
  const em = fs / cellRatio(ctx, st.font);
  ctx.save();
  ctx.font = `700 ${em.toFixed(2)}px "${st.font}", "Segoe UI", sans-serif`;
  ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
  const m = ctx.measureText("Hg"), asc = m.fontBoundingBoxAscent !== undefined ? m.fontBoundingBoxAscent : em * 0.9;
  const widths = lines.map(l => ctx.measureText(l).width);
  const useBox = !!st.box;
  const textH = lines.length * fs;
  const bw0 = Math.max(...widths) + 2 * PADX * fs, bh = textH + 2 * PADY * fs;
  const blockH = useBox ? bh : textH;
  const zone = captionZone(W, H, st, anchor);
  const cx = zone.cx;                                   // the text block is centred in the zone, so lines of different length stay on the same axis
  const cy = clamp(zone.cy - num(cue.raise) / 100 * H, blockH / 2, H - blockH / 2);
  const kara = WORD_ANIMS.includes(st.anim);
  const textKind = useBox && (st.anim === "slide" || st.anim === "down") ? "fade" : st.anim;
  // the caption's exit (the same exits as titles), in the last 0.35 s of its time
  const an0 = animState(textKind, rel, dur, H), ex = textOut({ out: st.out, to: cue.e }, t);
  const an = { ...an0, a: an0.a * ex.a, sc: an0.sc * ex.sc, dy: an0.dy + ex.dy * H };
  if (useBox) {
    const bw = Math.min(bw0, W * 0.98);
    const boxA = kara ? animState(st.anim === "karaoke" ? "karaoke" : "fade", rel, dur, H).a : (st.anim !== "none" ? animState("fade", rel, dur, H).a : 1);
    ctx.globalAlpha = clamp(boxA * ex.a, 0, 1) * clamp(num(st.boxOpacity, 0.7), 0, 1);
    ctx.fillStyle = st.boxColor || "#000000";
    roundRect(ctx, cx - bw / 2, cy - bh / 2, bw, bh, RAD * fs);
    ctx.fill();
  }
  ctx.globalAlpha = an.a;
  ctx.translate(cx + (an.dx || 0), cy + an.dy); ctx.scale(an.sc, an.sc);
  const top = -textH / 2, o = Math.max(0, num(st.outline)) * k, sh = Math.max(0, num(st.shadow)) * k;
  // when a word starts: the real time of the spoken word (cue.wt, absolute seconds) or an estimate from the word lengths
  const starts = kara ? karaokeStarts(lines) : null, wt = kara && Array.isArray(cue.wt) && cue.wt.length === lines.join(" ").split(/\s+/).filter(Boolean).length ? cue.wt : null;
  const started = j => (wt ? t >= wt[j] : p >= starts[j]);
  let active = -1;
  if (kara) { const nW = lines.join(" ").split(/\s+/).filter(Boolean).length; for (let j = 0; j < nW; j++) if (started(j)) active = j; }
  const typed = st.anim === "type" ? typedLines(lines, typeCount(rel, dur, lines.join(" ").length)) : null;
  const p = dur > 0 ? rel / dur : 0;
  const firstWord = []; let cnt = 0;
  lines.forEach(l => { firstWord.push(cnt); cnt += l.split(/\s+/).filter(Boolean).length; });
  lines.forEach((full, i) => {
    const ln = typed ? typed[i] : full;
    if (!ln) return;
    const base = top + i * fs + asc, x0 = -widths[i] / 2;
    const drawLine = mode => {
      if (!kara) { if (mode === "stroke") ctx.strokeText(ln, x0, base); else ctx.fillText(ln, x0, base); return; }
      const words = ln.split(/\s+/).filter(Boolean), sp = ctx.measureText(" ").width;
      let x = x0;
      words.forEach((w, j) => {
        const J = firstWord[i] + j, on = started(J), ww = ctx.measureText(w).width;
        if (st.anim === "words" && !on) { x += ww + sp; return; }          // a word shows only once it is said
        if (st.anim === "boxhl" && J === active && mode === "fill") {      // the word being said sits in a box of the highlight colour
          const pad = fs * 0.12;
          ctx.save(); ctx.fillStyle = st.hlColor || "#FFE600"; roundRect(ctx, x - pad, base - asc - pad * 0.4, ww + 2 * pad, fs + pad * 0.8, fs * 0.18); ctx.fill(); ctx.restore();
          ctx.fillStyle = "#111111"; ctx.fillText(w, x, base); x += ww + sp; return;
        }
        if (mode === "stroke") ctx.strokeText(w, x, base);
        else { ctx.fillStyle = st.anim === "karaoke" && on ? (st.hlColor || "#FFE600") : st.textColor; ctx.fillText(w, x, base); }
        x += ww + sp;
      });
    };
    if (sh > 0) {
      ctx.save(); ctx.translate(sh, sh);
      ctx.fillStyle = "rgba(0,0,0,0.6)"; ctx.strokeStyle = "rgba(0,0,0,0.6)"; ctx.lineJoin = "round";
      if (o > 0) { ctx.lineWidth = Math.max(o, 0.6) * 2; ctx.strokeText(ln, x0, base); }
      ctx.fillText(ln, x0, base);
      ctx.restore();
    }
    if (o > 0) { ctx.strokeStyle = st.outlineColor; ctx.lineWidth = Math.max(o, 0.6) * 2; ctx.lineJoin = "round"; ctx.miterLimit = 2; drawLine("stroke"); }
    ctx.fillStyle = st.textColor;
    drawLine("fill");
  });
  ctx.restore();
}

export function coverVisible(c, t) { return c.whole || (t >= num(c.from) && t <= num(c.to)); }

export function drawCovers(ctx, W, H, covers, t, video, imgs) {
  for (const c of covers || []) {
    if (!coverVisible(c, t)) continue;
    const x = Math.round(c.x * W), y = Math.round(c.y * H), w = Math.max(2, Math.round(c.w * W)), h = Math.max(2, Math.round(c.h * H));
    if (c.type === "solid") {
      ctx.save(); ctx.globalAlpha = clamp(num(c.opacity, 1), 0, 1); ctx.fillStyle = c.color || "#000000"; ctx.fillRect(x, y, w, h); ctx.restore();
    } else if (c.type === "blur") {
      const sig = clamp(Math.floor(Math.min(w, h) / 6), 3, 40);
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      if ("filter" in ctx) { ctx.filter = `blur(${sig}px)`; ctx.drawImage(video, 0, 0, W, H); }
      else { ctx.fillStyle = "rgba(128,128,128,0.9)"; ctx.fillRect(x, y, w, h); }
      ctx.restore();
    } else if (c.type === "image") {
      const im = imgs && imgs[c.img];
      if (im) ctx.drawImage(im, x, y, w, h);
    }
  }
}

/* ---------- scene: background, video in a box, text layers (see scene.js) ---------- */
const scratch = {};
// small canvases that are reused between frames (an OffscreenCanvas where the browser has one)
function mk(name, w, h) {
  let c = scratch[name];
  if (!c) c = scratch[name] = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  return c;
}
// draws `src` (sw x sh) so that it covers the rectangle dx,dy,dw,dh; the overflow is cropped evenly
export function coverDraw(ctx, src, sw, sh, dx, dy, dw, dh) {
  const k = Math.max(dw / sw, dh / sh), cw = dw / k, ch = dh / k;
  ctx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, dx, dy, dw, dh);
}
// The blurred video as background: the picture is shrunk and stretched back, in two steps. No ctx.filter, so it is cheap
// (it runs for every exported frame) and looks the same in every browser.
export function blurredBackdrop(ctx, W, H, video, vw, vh, blur) {
  const div = 6 + blur * 0.34;
  const w1 = Math.max(8, Math.round(W / div)), h1 = Math.max(8, Math.round(H / div));
  const a = mk("bgA", w1, h1), ax = a.getContext("2d"); ax.imageSmoothingQuality = "high";
  coverDraw(ax, video, vw, vh, 0, 0, w1, h1);
  const w2 = Math.max(w1 + 1, Math.round(W / 4)), h2 = Math.max(h1 + 1, Math.round(H / 4));
  const b = mk("bgB", w2, h2), bx = b.getContext("2d"); bx.imageSmoothingQuality = "high";
  bx.drawImage(a, 0, 0, w1, h1, 0, 0, w2, h2);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  ctx.drawImage(b, 0, 0, w2, h2, 0, 0, W, H);
}
function drawBackground(ctx, W, H, bg, video, vw, vh, hasPic, imgs, bgVideo) {
  ctx.fillStyle = bg.color || "#000000"; ctx.fillRect(0, 0, W, H);
  let drew = false;
  if (bg.type === "image") {
    const im = imgs && imgs[bg.img];
    if (im && im.naturalWidth) { coverDraw(ctx, im, im.naturalWidth, im.naturalHeight, 0, 0, W, H); drew = true; }
  } else if (bg.type === "video" && hasPic) { blurredBackdrop(ctx, W, H, video, vw, vh, num(bg.blur, 60)); drew = true; }
  else if (bg.type === "clip" && bgVideo && bgVideo.videoWidth > 0 && bgVideo.readyState >= 2) { coverDraw(ctx, bgVideo, bgVideo.videoWidth, bgVideo.videoHeight, 0, 0, W, H); drew = true; }
  if (drew && bg.dim > 0) { ctx.fillStyle = `rgba(0,0,0,${clamp(bg.dim, 0, 0.9)})`; ctx.fillRect(0, 0, W, H); }
}

// A caption anchor (cover-up that holds captions) is given in fractions of the video: move it into fractions of the canvas.
export function mapAnchor(anchor, r, W, H) {
  if (!anchor) return anchor;
  return { x: (r.x + anchor.x * r.w) / W, y: (r.y + anchor.y * r.h) / H, w: anchor.w * r.w / W, h: anchor.h * r.h / H };
}

// One text layer (a title on the picture). Same look rules as the captions: outline, box, animation.
export function drawTextLayer(ctx, W, H, l, t, state) {
  if (l.kind === "sticker" || l.kind === "image") {
    // an element: placed and animated like a title, drawn by stickers.js
    if (!textVisible(l, t) || (l.kind === "image" && !l.img)) return;
    const { h } = elementSize(ctx, l, W, H), rel = t - (l.from || 0), life = l.to == null ? Infinity : l.to - (l.from || 0);
    const an = { ...animState(l.anim, rel, 1e9, H) }, ex = textOut(l, t); an.a *= ex.a; an.sc *= ex.sc; an.dy += ex.dy * H;
    const cx = clamp(l.x * W, 0, W), cy = clamp(l.y * H, h / 2, H - h / 2);
    const st = state || {}, p = st.dur > 0 ? (t - num(st.kbFrom, 0)) / st.dur : 0;
    ctx.save(); ctx.globalAlpha = clamp(an.a, 0, 1); ctx.translate(cx + (an.dx || 0), cy + an.dy); ctx.scale(an.sc, an.sc);
    drawElement(ctx, l, W, H, rel, life, p, l.lang);
    ctx.restore(); return;
  }
  if (!String(l.text || "").trim() || !textVisible(l, t)) return;
  const fs = Math.max(8, Math.round(H * num(l.size, 5) / 100)), k = H / 1920;
  const em = fs / cellRatio(ctx, l.font);
  ctx.save();
  ctx.font = `700 ${em.toFixed(2)}px "${l.font}", "Segoe UI", sans-serif`;
  ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
  const m = ctx.measureText("Hg"), asc = m.fontBoundingBoxAscent !== undefined ? m.fontBoundingBoxAscent : em * 0.9;
  const lines = wrapLines(l.text, s => ctx.measureText(s).width, W * 0.88);
  const widths = lines.map(s => ctx.measureText(s).width), textH = lines.length * fs;
  const bw = Math.min(Math.max(...widths) + 2 * PADX * fs, W * 0.98), bh = textH + 2 * PADY * fs;
  const blockH = l.box ? bh : textH;
  const cx = clamp(l.x * W, 0, W), cy = clamp(l.y * H, blockH / 2, H - blockH / 2);
  const an = { ...animState(l.anim, t - (l.from || 0), 1e9, H) }, ex = textOut(l, t);
  an.a *= ex.a; an.sc *= ex.sc; an.dy += ex.dy * H;
  if (l.box) {
    ctx.globalAlpha = clamp(an.a, 0, 1) * clamp(num(l.boxOpacity, 0.6), 0, 1);
    ctx.fillStyle = l.boxColor || "#000000";
    roundRect(ctx, cx - bw / 2, cy - bh / 2, bw, bh, RAD * fs); ctx.fill();
  }
  ctx.globalAlpha = an.a;
  ctx.translate(cx, cy + an.dy); ctx.scale(an.sc, an.sc);
  const top = -textH / 2, o = Math.max(0, num(l.outline)) * k;
  const typed = l.anim === "type" ? typedLines(lines, typeCount(t - (l.from || 0), 1e9, lines.join(" ").length)) : null;
  lines.forEach((full, i) => {
    const ln = typed ? typed[i] : full;
    if (!ln) return;
    const base = top + i * fs + asc, x0 = -widths[i] / 2;
    if (o > 0) { ctx.strokeStyle = l.outlineColor; ctx.lineWidth = Math.max(o, 0.6) * 2; ctx.lineJoin = "round"; ctx.miterLimit = 2; ctx.strokeText(ln, x0, base); }
    ctx.fillStyle = l.color; ctx.fillText(ln, x0, base);
  });
  ctx.restore();
}

function drawSceneFrame(ctx, W, H, video, t, state) {
  if (state.scene && state.scene.fx && state.scene.fx.rng) state = { ...state, scene: { ...state.scene, fx: fxAt(state.scene.fx, t) } };
  const sc = state.scene;
  // a picture or another video can take the recording's place in the box: then the box, crop and effects work on it
  const m = state.mainEl, useMain = sc.main && sc.main.type !== "video" && m && (m.naturalWidth || m.videoWidth);
  if (useMain) { video = m; }
  const src = useMain ? { w: m.naturalWidth || m.videoWidth, h: m.naturalHeight || m.videoHeight } : (state.src || {});
  const vw = video.videoWidth || video.naturalWidth || src.w || W, vh = video.videoHeight || video.naturalHeight || src.h || H;
  const hasPic = useMain ? true : state.hasVideo !== false && video.videoWidth > 0;
  // the picture can be shown only for a part of the clip (its own range on the timeline); outside it the background shows
  const picOff = state.vr && (t < state.vr[0] || t > state.vr[1]);
  ctx.save(); ctx.filter = "none"; ctx.globalAlpha = 1;
  // with no video in the box the colour filter goes on the background, so the effects still change the picture
  const fx0 = sc.fx || {}, fBg = (sc.hideVideo || picOff) ? filterCss(fx0.filter, fx0.amt == null ? 1 : fx0.amt) : "";
  if (fBg && "filter" in ctx) ctx.filter = fBg;
  drawBackground(ctx, W, H, sc.bg, video, vw, vh, hasPic, state.imgs, state.bgVideo);
  ctx.filter = "none";
  const r = boxRect(sc, W, H), cr = cropRect(sc, W, H, src.w || vw, src.h || vh);
  if (sc.hideVideo || picOff) {             // the video is hidden, only its sound is used
    ctx.restore();
    drawOverlays(ctx, W, H, sc.fx, t);
    for (const l of sc.texts || []) drawTextLayer(ctx, W, H, l, t, state);
    return r;
  }
  // the picture of the video, cropped, goes on its own canvas first: cover-ups (also the blurred ones) then work on what the box shows
  const a = mk("boxA", r.w, r.h), ax = a.getContext("2d");
  ax.fillStyle = "#000"; ax.fillRect(0, 0, r.w, r.h);
  if (hasPic) {
    const kx = useMain ? 1 : vw / (src.w || vw), ky = useMain ? 1 : vh / (src.h || vh);        // the file may be shown at another size than the one measured at loading
    // the slow camera move takes a smaller part of the picture around the same centre; the colour filter is drawn with it
    const fx = sc.fx || {}, z = kbScale(fx.kb, t - num(state.kbFrom, 0), num(state.dur, 0)), f = filterCss(fx.filter, fx.amt == null ? 1 : fx.amt);
    const sw = cr.sw / z, sh = cr.sh / z, sx = cr.sx + (cr.sw - sw) / 2, sy = cr.sy + (cr.sh - sh) / 2;
    if (f) ax.filter = f;
    ax.drawImage(video, sx * kx, sy * ky, sw * kx, sh * ky, 0, 0, r.w, r.h);
    ax.filter = "none";
  }
  let pic = a;
  if ((state.covers || []).some(c => coverVisible(c, t))) {
    const b = mk("boxB", r.w, r.h), bx = b.getContext("2d");
    bx.drawImage(a, 0, 0);
    drawCovers(bx, r.w, r.h, state.covers, t, a, state.imgs);
    pic = b;
  }
  // the picture's own in and out animation (times count from the start of the clip or its picture range) and the shake
  const fx = sc.fx || {}, t0 = state.vr ? state.vr[0] : num(state.kbFrom, 0), t1 = state.vr ? state.vr[1] : t0 + num(state.dur, 0);
  const va = vidAnim(fx, t - t0, t1 - t0), [shx, shy] = shakeAt(fx.shake, t), pz = punchAt(fx.punch, t, state.capStarts);
  const cx = r.x + r.w / 2 + (va.dx + shx) * W, cy = r.y + r.h / 2 + (va.dy + shy) * H;
  ctx.translate(cx, cy); ctx.scale(va.sc * pz, va.sc * pz); ctx.translate(-r.w / 2, -r.h / 2);
  ctx.globalAlpha = va.a;
  if (va.blur > 0.3 && "filter" in ctx) ctx.filter = `blur(${va.blur.toFixed(1)}px)`;
  if (r.r > 0) { roundRect(ctx, 0, 0, r.w, r.h, r.r); ctx.clip(); }
  ctx.drawImage(pic, 0, 0);
  ctx.restore();
  drawGlitch(ctx, W, H, r, fx, t);
  drawOverlays(ctx, W, H, fx, t);
  for (const l of sc.texts || []) drawTextLayer(ctx, W, H, l, t, state);
  return r;
}
// A small moving preview of the picture effects for the tiles in the Effects panel: a sample picture
// (a sky and a speaker) with the same drawing code as the export.
export function previewFx(ctx, W, H, fx, t) {
  const sc = 1 + (fx.punch > 0 ? (punchAt(fx.punch, t % 2, [0]) - 1) : 0), [shx, shy] = shakeAt(fx.shake, t);
  ctx.save(); ctx.clearRect(0, 0, W, H);
  ctx.translate(W / 2 + shx * W, H / 2 + shy * H); ctx.scale(sc, sc); ctx.translate(-W / 2, -H / 2);
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#3b82f6"); g.addColorStop(0.6, "#a78bfa"); g.addColorStop(1, "#f59e0b");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#1f2937"; ctx.beginPath(); ctx.arc(W / 2, H * 0.42, H * 0.16, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(W / 2, H * 1.02, W * 0.26, H * 0.42, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  drawGlitch(ctx, W, H, { x: 0, y: 0, w: W, h: H }, { glitch: fx.glitch > 0 ? Math.max(fx.glitch, 0.8) : 0 }, t);
  drawOverlays(ctx, W, H, fx, t);
}
// Glitch: in short bursts the picture splits into colour copies and a few strips slide sideways
export function drawGlitch(ctx, W, H, r, fx, t) {
  const g = glitchAt(fx && fx.glitch, t); if (!g) return;
  const off = Math.round(W * 0.012 * g) || 1, cv = ctx.canvas;
  ctx.save();
  ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.35 * g;
  if ("filter" in ctx) ctx.filter = "sepia(1) saturate(6) hue-rotate(-50deg)";
  ctx.drawImage(cv, r.x, r.y, r.w, r.h, r.x + off, r.y, r.w, r.h);
  if ("filter" in ctx) ctx.filter = "sepia(1) saturate(6) hue-rotate(150deg)";
  ctx.drawImage(cv, r.x, r.y, r.w, r.h, r.x - off, r.y, r.w, r.h);
  ctx.restore();
  ctx.save();
  const n = 3 + Math.floor(g * 4);
  for (let i = 0; i < n; i++) {
    const seed = Math.abs(Math.sin((Math.floor(t * 12) + 1) * (i + 3) * 78.233)) % 1;
    const y = r.y + seed * r.h, h = Math.max(2, r.h * (0.02 + 0.05 * ((seed * 7) % 1))), dx = (seed - 0.5) * W * 0.08 * g;
    ctx.drawImage(cv, r.x, y, r.w, h, r.x + dx, y, r.w, h);
  }
  ctx.restore();
}
// Vignette (darker edges), film grain, VHS lines, light leak and cinema bars over the whole frame, under the titles and the captions
let grainTile = null;
export function drawOverlays(ctx, W, H, fx, t) {
  if (!fx) return;
  if (fx.vhs > 0) {               // VHS: thin dark lines, a soft rolling band and a little colour bleed
    ctx.save(); ctx.globalAlpha = 0.18 * fx.vhs; ctx.fillStyle = "#000";
    const step = Math.max(2, Math.round(H / 240));
    for (let y = 0; y < H; y += step * 2) ctx.fillRect(0, y, W, step);
    const band = ((t * 0.15) % 1) * (H + 120) - 60;
    const gr = ctx.createLinearGradient(0, band - 40, 0, band + 40); gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(0.5, `rgba(255,255,255,${0.35 * fx.vhs})`); gr.addColorStop(1, "rgba(255,255,255,0)");
    ctx.globalAlpha = 1; ctx.fillStyle = gr; ctx.fillRect(0, band - 40, W, 80);
    ctx.globalCompositeOperation = "screen"; ctx.globalAlpha = 0.12 * fx.vhs; ctx.drawImage(ctx.canvas, Math.max(1, W * 0.004), 0);
    ctx.restore();
  }
  if (fx.leak > 0) {              // light leak: a warm glow that drifts across one side
    const x = W * (0.5 + 0.45 * Math.sin(t * 0.35)), y = H * (0.3 + 0.2 * Math.cos(t * 0.27));
    const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(W, H) * 0.7);
    g.addColorStop(0, `rgba(255,170,80,${0.55 * fx.leak})`); g.addColorStop(0.45, `rgba(255,80,120,${0.25 * fx.leak})`); g.addColorStop(1, "rgba(255,80,120,0)");
    ctx.save(); ctx.globalCompositeOperation = "screen"; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore();
  }
  if (fx.vignette > 0) {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.hypot(W, H) / 2);
    g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(0,0,0,${(0.75 * fx.vignette).toFixed(3)})`);
    ctx.save(); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore();
  }
  if (fx.grain > 0) {
    if (!grainTile) {
      grainTile = mk("grain", 192, 192); const gx = grainTile.getContext("2d"), im = gx.createImageData(192, 192);
      for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
      gx.putImageData(im, 0, 0);
    }
    ctx.save(); ctx.globalAlpha = 0.22 * fx.grain; ctx.globalCompositeOperation = "overlay";
    const ox = Math.floor((t * 977) % 192), oy = Math.floor((t * 613) % 192);   // the grain moves every frame
    ctx.translate(-ox, -oy);
    ctx.fillStyle = ctx.createPattern(grainTile, "repeat"); ctx.fillRect(0, 0, W + 192, H + 192);
    ctx.restore();
  }
  if (fx.bars) {                  // cinema bars: a wide frame becomes 2.39:1; a tall or square frame gets thin bars (a tenth of the height each)
    const bh = W / H >= 1.2 ? Math.max(H * 0.06, (H - W / 2.39) / 2) : H * 0.09;
    ctx.save(); ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, bh); ctx.fillRect(0, H - bh, W, bh); ctx.restore();
  }
}

// state: {cues, style, covers, imgs, anchor, scene?, src?: {w, h}, showCaptions?}. t is the time inside the clip (0 at its start).
// Without a scene (or with the identity scene) the picture is the video itself, exactly as before.
export function drawFrame(ctx, W, H, video, t, state) {
  let anchor = state.anchor;
  if (state.scene && (!isIdentity(state.scene) || state.vr)) {
    const r = drawSceneFrame(ctx, W, H, video, t, state);
    anchor = mapAnchor(anchor, r, W, H);
  } else {
    ctx.save(); ctx.filter = "none"; ctx.globalAlpha = 1;
    // clear first: without a picture (audio only) nothing else would wipe the previous frame's captions
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(video, 0, 0, W, H);
    ctx.restore();
    drawCovers(ctx, W, H, state.covers, t, video, state.imgs);
  }
  if (state.watermark) drawWatermark(ctx, W, H);
  if (state.showCaptions === false) return;
  // only one caption at a time, the same one the live preview shows
  const cue = (state.cues || []).find(c => t >= c.s && t < c.e);
  if (cue) drawCaption(ctx, W, H, cue, t, cue.own ? { ...state.style, ...cue.own, ...(cue.own.box ? { boxOpacity: state.style.boxOpacity || 0.85 } : {}) } : state.style, anchor);
}

// True when the caption zone reaches into the app's bottom band (only with a platform zone): the preview warns, nothing is moved.
export function captionInAppZone(W, H, st) {
  const sz = st.safe; if (!sz) return false;
  const z = captionZone(W, H, st, null);
  return z.cy + z.h / 2 > H * (1 - sz.b) + 1;
}

// the plan's watermark: the product's name small in the top right corner, away from captions and app buttons
export function drawWatermark(ctx, W, H) {
  const fs = Math.max(12, Math.round(Math.min(W, H) * 0.032));
  ctx.save(); ctx.font = `700 ${fs}px "Plus Jakarta Sans", Arial, sans-serif`; ctx.textAlign = "right"; ctx.textBaseline = "top";
  ctx.globalAlpha = 0.7; ctx.fillStyle = "#000"; ctx.fillText("Subtitle Studio", W - fs + 1, fs + 1);
  ctx.globalAlpha = 0.85; ctx.fillStyle = "#fff"; ctx.fillText("Subtitle Studio", W - fs, fs);
  ctx.restore();
}
