// Draws one video frame with covers and captions on a canvas. Used for the export, the "exact frame" check
// and the test clip, so all three look the same. Layout rules follow the ASS file of the desktop version.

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
    default: return { a: 1, sc: 1, dy: 0 };
  }
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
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
export function captionZone(W, H, st, anchor) {
  const fs = Math.max(10, Math.round(H * num(st.size, 3.4) / 100));
  if (anchor && anchor.w > 0) return { cx: anchor.x * W, cy: anchor.y * H, w: anchor.w * W, h: anchor.h * H, fs };
  const h = 2 * fs + 2 * PADY * fs;
  return { cx: W / 2, cy: H - H * num(st.bottom, 24) / 100 - h / 2, w: W * ZONE_W, h, fs };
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
  const kara = st.anim === "karaoke";
  const textKind = useBox && (st.anim === "slide" || st.anim === "down") ? "fade" : st.anim;
  const an = animState(textKind, rel, dur, H);
  if (useBox) {
    const bw = Math.min(bw0, W * 0.98);
    const boxA = kara ? animState("karaoke", rel, dur, H).a : (st.anim !== "none" ? animState("fade", rel, dur, H).a : 1);
    ctx.globalAlpha = clamp(boxA, 0, 1) * clamp(num(st.boxOpacity, 0.7), 0, 1);
    ctx.fillStyle = st.boxColor || "#000000";
    roundRect(ctx, cx - bw / 2, cy - bh / 2, bw, bh, RAD * fs);
    ctx.fill();
  }
  ctx.globalAlpha = an.a;
  ctx.translate(cx, cy + an.dy); ctx.scale(an.sc, an.sc);
  const top = -textH / 2, o = Math.max(0, num(st.outline)) * k, sh = Math.max(0, num(st.shadow)) * k;
  const starts = kara ? karaokeStarts(lines) : null;
  const p = dur > 0 ? rel / dur : 0;
  const firstWord = []; let cnt = 0;
  lines.forEach(l => { firstWord.push(cnt); cnt += l.split(/\s+/).filter(Boolean).length; });
  lines.forEach((ln, i) => {
    const base = top + i * fs + asc, x0 = -widths[i] / 2;
    const drawLine = mode => {
      if (!kara) { if (mode === "stroke") ctx.strokeText(ln, x0, base); else ctx.fillText(ln, x0, base); return; }
      const words = ln.split(/\s+/).filter(Boolean), sp = ctx.measureText(" ").width;
      let x = x0;
      words.forEach((w, j) => {
        if (mode === "stroke") ctx.strokeText(w, x, base);
        else { ctx.fillStyle = p >= starts[firstWord[i] + j] ? (st.hlColor || "#FFE600") : st.textColor; ctx.fillText(w, x, base); }
        x += ctx.measureText(w).width + sp;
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

// state: {cues, style, covers, imgs, anchor}. t is the time inside the clip (0 at its start).
export function drawFrame(ctx, W, H, video, t, state) {
  ctx.save(); ctx.filter = "none"; ctx.globalAlpha = 1;
  // clear first: without a picture (audio only) nothing else would wipe the previous frame's captions
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
  ctx.drawImage(video, 0, 0, W, H);
  ctx.restore();
  drawCovers(ctx, W, H, state.covers, t, video, state.imgs);
  // only one caption at a time, the same one the live preview shows
  const cue = (state.cues || []).find(c => t >= c.s && t < c.e);
  if (cue) drawCaption(ctx, W, H, cue, t, state.style, state.anchor);
}
