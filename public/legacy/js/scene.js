// Scene: how the finished picture is composed. Pure functions only (no DOM), so that tests run them in Node.
//
//   canvas (format)  =  background  +  video box (moved, resized, cropped, rounded)  +  text layers  (+ captions, drawn by render.js)
//
// All positions are fractions of the canvas, so the same scene looks the same at 480p, 720p or 1080p.
// "original" format with the default box is the identity scene: the export is then exactly the video, as before.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d = 0) => { const f = parseFloat(v); return Number.isFinite(f) ? f : d; };
const even = n => Math.max(2, Math.round(n / 2) * 2);

// Fixed formats [width, height]. Common short video sizes of the big platforms use 9:16.
export const FORMATS = { "9:16": [1080, 1920], "1:1": [1080, 1080], "4:5": [1080, 1350], "16:9": [1920, 1080] };
export const FORMAT_IDS = ["original", ...Object.keys(FORMATS)];
export const MAX_TEXTS = 12, MAX_TEXT_LEN = 300, MIN_BOX = 0.05;
export const TEXT_ANIMS = ["none", "fade", "pop", "bounce", "zoom", "slide", "down", "type", "slam", "shake", "rise"];
// how a title leaves at its end time
export const TEXT_OUTS = ["none", "fade", "pop", "zoom", "slide", "down"];
// how the picture of the video comes in at the start of the clip and goes out at its end
export const VID_ANIMS = ["none", "fade", "zoom", "slide", "pop", "blur"];
export const BG_TYPES = ["color", "image", "video", "clip"];
// Colour filters of the video (a CSS/canvas filter string at full strength) and the slow camera move through the clip.
export const FILTERS = {
  none: "",
  bright: "brightness(1.18) contrast(1.05)",
  vivid: "saturate(1.55) contrast(1.12)",
  warm: "sepia(0.32) saturate(1.25) hue-rotate(-8deg)",
  cool: "saturate(1.1) hue-rotate(14deg) brightness(1.04)",
  bw: "grayscale(1) contrast(1.15)",
  film: "sepia(0.22) contrast(1.18) saturate(0.85) brightness(0.96)",
  fade: "contrast(0.82) brightness(1.1) saturate(0.75)",
  vintage: "sepia(0.45) contrast(1.1) saturate(0.8) brightness(0.95)",
  teal: "saturate(1.3) hue-rotate(-12deg) contrast(1.15)",
  noir: "grayscale(1) contrast(1.6) brightness(0.9)",
  dream: "saturate(1.2) brightness(1.12) contrast(0.9) blur(0.6px)",
  punch: "contrast(1.35) saturate(1.35)",
  sunset: "sepia(0.25) saturate(1.5) hue-rotate(-18deg) brightness(1.05)",
};
export const FILTER_IDS = Object.keys(FILTERS);
export const KB_IDS = ["none", "in", "out"];
// The filter string at a strength 0..1: every function is moved from its neutral value toward the full one.
export function filterCss(id, amt = 1) {
  const full = FILTERS[id] || ""; if (!full) return "";
  const k = Math.max(0, Math.min(1, Number(amt)));
  return full.replace(/([a-z-]+)\(([-\d.]+)(deg)?\)/g, (m, fn, v, deg) => {
    const neutral = /^(brightness|contrast|saturate)$/.test(fn) ? 1 : 0;
    const val = neutral + (parseFloat(v) - neutral) * k;
    return fn + "(" + (+val.toFixed(3)) + (deg || "") + ")";
  });
}
// How much the picture is enlarged at time t of a clip of length dur (1 = not at all). At most 12% over the clip.
export function kbScale(kb, t, dur) {
  if (kb !== "in" && kb !== "out") return 1;
  const p = Math.max(0, Math.min(1, dur > 0 ? t / dur : 0));
  return 1 + 0.12 * (kb === "in" ? p : 1 - p);
}

const COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
export const cleanColor = (c, d) => (typeof c === "string" && COLOR.test(c) ? c : d);
const cleanId = s => (typeof s === "string" ? s.replace(/[^a-z0-9_-]/gi, "").slice(0, 24) : "");
// the font name goes into a canvas font string and a CSS font-family: keep only harmless characters
export const cleanFont = (f, d = "Segoe UI") => { const s = String(f == null ? "" : f).replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 60); return s || d; };

let idn = 0;
export const newId = () => "t" + (++idn).toString(36) + Math.random().toString(36).slice(2, 6);

export function newText(over = {}) {
  return cleanText({
    id: newId(), text: "Naslov", x: 0.5, y: 0.12, size: 5, font: "Segoe UI", color: "#ffffff",
    outline: 0, outlineColor: "#000000", box: false, boxColor: "#000000", boxOpacity: 0.6,
    anim: "none", from: null, to: null, ...over,
  });
}

// The picture at time t of a clip [0, dur]: opacity, scale, shift (fractions of the frame) and blur for the in and out animations.
export function vidAnim(fx, t, dur) {
  const out = { a: 1, sc: 1, dx: 0, dy: 0, blur: 0 };
  if (!fx) return out;
  const D = Math.max(0.2, Math.min(2, num(fx.vdur, 0.6)));
  const one = (kind, p) => {              // p: 0 = fully out, 1 = fully in
    const e = 1 - Math.pow(1 - Math.max(0, Math.min(1, p)), 3);
    if (kind === "fade") out.a *= e;
    else if (kind === "zoom") { out.a *= e; out.sc *= 1.25 - 0.25 * e; }
    else if (kind === "slide") { out.a *= e; out.dy += 0.12 * (1 - e); }
    else if (kind === "pop") { out.a *= Math.min(1, e * 1.6); out.sc *= 0.82 + 0.18 * e + 0.06 * Math.sin(Math.PI * e); }
    else if (kind === "blur") { out.a *= e; out.blur = Math.max(out.blur, 14 * (1 - e)); }
  };
  if (fx.vin && fx.vin !== "none" && t < D) one(fx.vin, t / D);
  if (fx.vout && fx.vout !== "none" && dur > 0 && t > dur - D) one(fx.vout, (dur - t) / D);
  return out;
}
// The small random shake of the picture (a smooth wobble, the same for the same time)
export function shakeAt(amt, t) {
  if (!(amt > 0)) return [0, 0];
  const k = 0.012 * amt;
  return [k * (Math.sin(t * 23.1) * 0.6 + Math.sin(t * 41.7 + 1.3) * 0.4), k * (Math.sin(t * 19.3 + 0.7) * 0.6 + Math.sin(t * 37.9 + 2.1) * 0.4)];
}
// Punch zoom: the picture jumps a little closer when a new sentence starts and eases back (starts: caption start times)
export function punchAt(amt, t, starts) {
  if (!(amt > 0) || !starts || !starts.length) return 1;
  let last = -1e9; for (const s of starts) { if (s <= t && s > last) last = s; }
  const d = t - last; if (d < 0 || d > 0.6) return 1;
  const e = d < 0.08 ? d / 0.08 : 1 - (d - 0.08) / 0.52;
  return 1 + 0.09 * amt * Math.max(0, Math.min(1, e));
}
// Glitch bursts: short moments (about one in every two seconds) when the picture splits; returns 0 or the strength
export function glitchAt(amt, t) {
  if (!(amt > 0)) return 0;
  const slot = Math.floor(t * 4), r = Math.abs(Math.sin(slot * 12.9898) * 43758.5453) % 1;
  return r > 1 - 0.18 * (0.5 + amt) ? amt * (0.5 + r / 2) : 0;
}
// A title's exit: opacity, scale and shift near its end time
export function textOut(l, t) {
  const r = { a: 1, sc: 1, dy: 0 };
  if (!l || !l.out || l.out === "none" || l.to == null) return r;
  const D = 0.35, left = l.to - t; if (left >= D) return r;
  const p = Math.max(0, Math.min(1, left / D)), e = 1 - Math.pow(1 - p, 3);
  r.a = e;
  if (l.out === "pop" || l.out === "zoom") r.sc = l.out === "pop" ? 0.7 + 0.3 * e : 1 + 0.4 * (1 - e);
  else if (l.out === "slide") r.dy = 0.03 * (1 - e);
  else if (l.out === "down") r.dy = -0.03 * (1 - e);
  return r;
}
// What the video box shows. "video": the recording itself; "image": a picture (kept in the project);
// "clip": another video file (not kept: it has to be added again after the project is opened). The sound is always the recording's.
export function cleanMain(m) {
  m = m && typeof m === "object" ? m : {};
  const type = ["video", "image", "clip"].includes(m.type) ? m.type : "video";
  const img = type === "image" && typeof m.img === "string" && /^data:image\/(png|jpeg|webp|gif);base64,/.test(m.img) && m.img.length < 2500000 ? m.img : "";
  return { type: type === "image" && !img ? "video" : type, img, name: String(m.name || "").slice(0, 120) };
}
export function cleanCrop(c) {
  c = c && typeof c === "object" ? c : {};
  let l = clamp(num(c.l, 0), 0, 0.45), r = clamp(num(c.r, 0), 0, 0.45), t = clamp(num(c.t, 0), 0, 0.45), b = clamp(num(c.b, 0), 0, 0.45);
  return { l, t, r, b };
}
const hasCrop = c => !!c && (c.l > 0 || c.t > 0 || c.r > 0 || c.b > 0);
export function cleanText(r) {
  r = r && typeof r === "object" ? r : {};
  const from = r.from == null || r.from === "" ? null : Math.max(0, num(r.from, 0));
  let to = r.to == null || r.to === "" ? null : Math.max(0, num(r.to, 0));
  if (from != null && to != null && to <= from) to = from + 0.5;
  return {
    id: cleanId(r.id) || newId(),
    text: String(r.text == null ? "" : r.text).slice(0, MAX_TEXT_LEN),
    x: clamp(num(r.x, 0.5), 0, 1), y: clamp(num(r.y, 0.5), 0, 1),
    size: clamp(num(r.size, 5), 1, 20),
    font: cleanFont(r.font),
    color: cleanColor(r.color, "#ffffff"),
    outline: clamp(num(r.outline, 0), 0, 10), outlineColor: cleanColor(r.outlineColor, "#000000"),
    box: !!r.box, boxColor: cleanColor(r.boxColor, "#000000"), boxOpacity: clamp(num(r.boxOpacity, 0.6), 0, 1),
    anim: TEXT_ANIMS.includes(r.anim) ? r.anim : "none",
    out: TEXT_OUTS.includes(r.out) ? r.out : "none",
    from, to,
    // an element instead of text: a ready-made sticker (st) or the person's own picture (img, a data URL)
    kind: ["sticker", "image"].includes(r.kind) ? r.kind : "text",
    st: typeof r.st === "string" && /^[a-z]{2,12}$/.test(r.st) ? r.st : "",
    img: r.kind === "image" && typeof r.img === "string" && /^data:image\/(png|jpeg|webp|gif);base64,/.test(r.img) && r.img.length < 900000 ? r.img : "",
    rot: clamp(num(r.rot, 0), -180, 180), lang: r.lang === "en" ? "en" : "bs",
  };
}

/* ---------- platform zones (9:16) ----------
   The apps draw their own buttons and texts over the video. These are the shares of the picture to keep clear: top, bottom, left, right.
   Meta publishes 14% at the top, 35% at the bottom and 6% at the sides for Reels ads (the strictest case). TikTok and YouTube do not publish
   exact numbers for ordinary posts, so those two are rounded values from the common creator guides (about 220/480/60/140 px for TikTok and
   144/470/40/178 px for Shorts on 1080x1920). They are a guide, not a promise: the apps change their screens, look at the real app before posting. */
export const SAFE = {
  tikreels: { t: 0.14, b: 0.35, l: 0.06, r: 0.13 },
  tiktok: { t: 0.11, b: 0.25, l: 0.055, r: 0.13 },
  reels: { t: 0.14, b: 0.35, l: 0.06, r: 0.11 },
  shorts: { t: 0.08, b: 0.25, l: 0.04, r: 0.16 },
};
export const SAFE_IDS = ["tikreels", "tiktok", "reels", "shorts", "none"];
export const cleanSafe = k => (SAFE_IDS.includes(k) ? k : "tikreels");
// the zone for a format, or null when it does not apply (only the 9:16 picture has the apps' buttons on it)
export const safeFor = (format, key) => (format === "9:16" && SAFE[key] ? SAFE[key] : null);

/* ---------- canvas size ---------- */
export function canvasAspect(format, srcW, srcH) {
  const f = FORMATS[format];
  return f ? f[0] / f[1] : (srcW > 0 && srcH > 0 ? srcW / srcH : 16 / 9);
}
// Output size in pixels. `minSide` is the shorter side (1080, 720 or 480). "original" never grows the source.
export function outputSize(format, srcW, srcH, minSide) {
  const f = FORMATS[format];
  if (!f) { const sc = Math.min(1, minSide / Math.max(1, Math.min(srcW, srcH))); return [even(srcW * sc), even(srcH * sc)]; }
  const sc = minSide / Math.min(f[0], f[1]);
  return [even(f[0] * sc), even(f[1] * sc)];
}

/* ---------- video box ---------- */
// "contain": the whole video is visible, as large as the canvas allows. "fill": the video covers the canvas (edges are cropped).
export function fitBox(mode, canvasAr, srcAr) {
  if (mode === "fill") return { x: 0.5, y: 0.5, w: 1, h: 1 };
  const k = canvasAr / srcAr;                       // box height as a share of the canvas height when the box is as wide as the canvas
  return k <= 1 ? { x: 0.5, y: 0.5, w: 1, h: k } : { x: 0.5, y: 0.5, w: 1 / k, h: 1 };
}
export function defaultScene(format = "original", srcW = 1920, srcH = 1080) {
  const ar = canvasAspect(format, srcW, srcH);
  return {
    v: 1, format,
    bg: { type: "color", color: "#0b0e14", img: "", blur: 60, dim: 0.35, clip: "" },
    box: fitBox("contain", ar, srcW / srcH), zoom: 1, px: 0, py: 0, radius: 0,
    texts: [], fx: cleanFx({}), hideVideo: false, crop: { l: 0, t: 0, r: 0, b: 0 },
  };
}
export function cleanScene(raw, srcW = 1920, srcH = 1080) {
  const r = raw && typeof raw === "object" ? raw : {};
  const format = FORMAT_IDS.includes(r.format) ? r.format : "original";
  const d = defaultScene(format, srcW, srcH), b = r.box && typeof r.box === "object" ? r.box : d.box;
  const bg = r.bg && typeof r.bg === "object" ? r.bg : {};
  const w = clamp(num(b.w, d.box.w), MIN_BOX, 1.5), h = clamp(num(b.h, d.box.h), MIN_BOX, 1.5);
  return {
    v: 1, format,
    bg: {
      type: BG_TYPES.includes(bg.type) ? bg.type : "color",
      color: cleanColor(bg.color, "#0b0e14"), img: cleanId(bg.img),
      blur: clamp(num(bg.blur, 60), 0, 100), dim: clamp(num(bg.dim, 0.35), 0, 0.9),
      clip: String(bg.clip || "").slice(0, 200),
    },
    box: { x: clamp(num(b.x, 0.5), 0, 1), y: clamp(num(b.y, 0.5), 0, 1), w, h },
    zoom: clamp(num(r.zoom, 1), 1, 4), px: clamp(num(r.px, 0), -1, 1), py: clamp(num(r.py, 0), -1, 1),
    radius: clamp(num(r.radius, 0), 0, 0.5),
    texts: (Array.isArray(r.texts) ? r.texts : []).slice(0, MAX_TEXTS).map(cleanText),
    fx: cleanFx(r.fx),
    hideVideo: !!r.hideVideo,     // only the sound of the video is used: the picture is the background, the texts and the captions
    crop: cleanCrop(r.crop),      // the edges of the recording cut away before it is fitted into the box (fractions of the picture)
    main: cleanMain(r.main),      // what is shown in the video box: the recording, or a picture or another video in its place
  };
}
export function cleanFx(f) {
  f = f && typeof f === "object" ? f : {};
  return { filter: FILTER_IDS.includes(f.filter) ? f.filter : "none", amt: clamp(num(f.amt, 1), 0, 1), kb: KB_IDS.includes(f.kb) ? f.kb : "none",
    vin: VID_ANIMS.includes(f.vin) ? f.vin : "none", vout: VID_ANIMS.includes(f.vout) ? f.vout : "none", vdur: clamp(num(f.vdur, 0.6), 0.2, 2),
    vignette: clamp(num(f.vignette, 0), 0, 1), grain: clamp(num(f.grain, 0), 0, 1), shake: clamp(num(f.shake, 0), 0, 1),
    glitch: clamp(num(f.glitch, 0), 0, 1), vhs: clamp(num(f.vhs, 0), 0, 1), leak: clamp(num(f.leak, 0), 0, 1), bars: !!f.bars, punch: clamp(num(f.punch, 0), 0, 1), rng: cleanRanges(f.rng) };
}
// Effects that last for a part of the clip only: { shake: [from, to], ... } in seconds of the clip. An effect without a range
// works for the whole clip. The in and out animations and the slow camera move have their own timing and no range.
export const RANGE_FX = ["filter", "vignette", "grain", "shake", "glitch", "vhs", "leak", "bars", "punch"];
export function cleanRanges(r) {
  const out = {};
  if (!r || typeof r !== "object") return out;
  for (const k of RANGE_FX) {
    const v = r[k]; if (!Array.isArray(v) || v.length !== 2) continue;
    const a = Math.max(0, num(v[0], 0)), b = num(v[1], 0);
    if (b > a + 0.05) out[k] = [Math.round(a * 100) / 100, Math.round(b * 100) / 100];
  }
  return out;
}
const OFF = { filter: "none", bars: false };
// the effects as they are at time t: an effect whose range does not hold t is switched off for this frame
export function fxAt(fx, t) {
  if (!fx || !fx.rng) return fx;
  let o = null;
  for (const k of Object.keys(fx.rng)) {
    const [a, b] = fx.rng[k];
    if (t < a || t > b) { o = o || { ...fx }; o[k] = k in OFF ? OFF[k] : 0; }
  }
  return o || fx;
}
// the effects that are switched on, for the effects row of the timeline
export function activeFx(fx) {
  if (!fx) return [];
  return RANGE_FX.filter(k => k === "filter" ? fx.filter && fx.filter !== "none" : k === "bars" ? !!fx.bars : fx[k] > 0);
}
// Changing the format starts the box again from "contain", but keeps the background, the texts and the rounding.
export function withFormat(scene, format, srcW, srcH) {
  const n = cleanScene({ ...scene, format }, srcW, srcH), ar = canvasAspect(n.format, srcW, srcH);
  n.box = fitBox("contain", ar, srcW / srcH); n.zoom = 1; n.px = 0; n.py = 0;
  return n;
}
export function isIdentity(scene) {
  if (!scene) return true;
  const b = scene.box;
  return scene.format === "original" && !(scene.texts && scene.texts.length) && !!b &&
    Math.abs(b.x - 0.5) < 1e-6 && Math.abs(b.y - 0.5) < 1e-6 && Math.abs(b.w - 1) < 1e-6 && Math.abs(b.h - 1) < 1e-6 &&
    scene.zoom === 1 && !scene.px && !scene.py && !scene.radius && !scene.hideVideo && !hasCrop(scene.crop) && !(scene.main && scene.main.type !== "video") &&
    !(scene.fx && ((scene.fx.filter && scene.fx.filter !== "none") || (scene.fx.kb && scene.fx.kb !== "none") ||
      (scene.fx.vin && scene.fx.vin !== "none") || (scene.fx.vout && scene.fx.vout !== "none") || scene.fx.vignette > 0 || scene.fx.grain > 0 || scene.fx.shake > 0 ||
      scene.fx.glitch > 0 || scene.fx.vhs > 0 || scene.fx.leak > 0 || scene.fx.bars || scene.fx.punch > 0));
}

// Where the box is on a canvas of W x H pixels (integers, so that edges are sharp).
export function boxRect(scene, W, H) {
  const b = scene.box, w = Math.max(2, Math.round(b.w * W)), h = Math.max(2, Math.round(b.h * H));
  const x = Math.round(b.x * W - w / 2), y = Math.round(b.y * H - h / 2);
  return { x, y, w, h, r: Math.round(scene.radius * Math.min(w, h)) };
}
// Which part of the source picture the box shows: it always covers the box (no empty edges), then zoom and move.
export function cropRect(scene, W, H, srcW, srcH) {
  // the crop cuts the edges of the recording first; the rest is then fitted into the box as before
  const c = scene.crop || { l: 0, t: 0, r: 0, b: 0 }, ox = c.l * srcW, oy = c.t * srcH;
  const cw = Math.max(1, srcW * (1 - c.l - c.r)), chh = Math.max(1, srcH * (1 - c.t - c.b));
  const bw = Math.max(1, scene.box.w * W), bh = Math.max(1, scene.box.h * H), ar = bw / bh, sar = cw / chh;
  let sw, sh;
  if (ar > sar) { sw = cw; sh = cw / ar; } else { sh = chh; sw = chh * ar; }
  sw /= scene.zoom; sh /= scene.zoom;
  return { sx: ox + (cw - sw) * (0.5 + scene.px / 2), sy: oy + (chh - sh) * (0.5 + scene.py / 2), sw, sh };
}

export const snapTo = (v, target = 0.5, tol = 0.012) => (Math.abs(v - target) <= tol ? target : v);
// Moves the box centre, the box may leave the canvas a little (a third of it) but its centre stays inside.
export function moveBox(box, dx, dy) {
  return { ...box, x: clamp(box.x + dx, 0, 1), y: clamp(box.y + dy, 0, 1) };
}
// handle: "nw" "n" "ne" "e" "se" "s" "sw" "w". dx, dy are the pointer move as fractions of the canvas.
// Corners keep the shape of the box (the whole picture scales). Sides change one measure only (the picture is cropped).
export function resizeBox(box, handle, dx, dy) {
  let l = box.x - box.w / 2, r = box.x + box.w / 2, t = box.y - box.h / 2, b = box.y + box.h / 2;
  const hasW = handle.includes("w"), hasE = handle.includes("e"), hasN = handle.includes("n"), hasS = handle.includes("s");
  const corner = (hasW || hasE) && (hasN || hasS);
  if (corner) {
    const sx = hasE ? 1 : -1, sy = hasS ? 1 : -1;
    const k = box.w / box.h;                                    // keep width : height (in canvas fractions)
    const nw = clamp(box.w + sx * dx, MIN_BOX, 1.5), nh = nw / k;
    const nh2 = clamp(box.h + sy * dy, MIN_BOX, 1.5), nw2 = nh2 * k;
    const useW = Math.abs(nw - box.w) >= Math.abs(nw2 - box.w);
    const W2 = useW ? nw : nw2, H2 = useW ? nh : nh2;
    if (hasE) r = l + W2; else l = r - W2;
    if (hasS) b = t + H2; else t = b - H2;
  } else {
    if (hasE) r = Math.max(l + MIN_BOX, r + dx);
    if (hasW) l = Math.min(r - MIN_BOX, l + dx);
    if (hasS) b = Math.max(t + MIN_BOX, b + dy);
    if (hasN) t = Math.min(b - MIN_BOX, t + dy);
  }
  return { x: (l + r) / 2, y: (t + b) / 2, w: r - l, h: b - t };
}
export function alignBox(box, where, margin = 0.04) {
  const y = where === "top" ? box.h / 2 + margin : where === "bottom" ? 1 - box.h / 2 - margin : 0.5;
  return { ...box, x: 0.5, y: clamp(y, 0, 1) };
}

/* ---------- text layers ---------- */
export const textVisible = (l, t) => (l.from == null || t >= l.from) && (l.to == null || t < l.to);
// Greedy word wrap. `measure(s)` gives the width of s; \n always breaks. Returns at least one line.
export function wrapLines(text, measure, maxW) {
  const out = [];
  for (const para of String(text).split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(""); continue; }
    let cur = "";
    for (const w of words) {
      const next = cur ? cur + " " + w : w;
      if (cur && measure(next) > maxW) { out.push(cur); cur = w; } else cur = next;
    }
    out.push(cur);
  }
  return out.length ? out : [""];
}

/* ---------- templates (what the user saves and reuses for a whole series) ---------- */
export function toTemplate(scene) {
  const s = JSON.parse(JSON.stringify(scene));
  return s;
}
export function fromTemplate(json, srcW, srcH) {
  let raw = json;
  if (typeof json === "string") { try { raw = JSON.parse(json); } catch (e) { return null; } }
  if (!raw || typeof raw !== "object") return null;
  return cleanScene(raw, srcW, srcH);
}
