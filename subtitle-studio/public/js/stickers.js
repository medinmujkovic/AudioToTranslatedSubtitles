/* Elements: ready-made animated stickers (subscribe, like, bell, follow, arrow, circle, comment, link, new, progress bar)
   and the person's own picture (for example a logo they have the right to use). They are titles on the scene with
   kind "sticker" or "image", so they move, resize, animate and have their time on the timeline like any title.
   All drawings here are original and drawn in code; no logo of another company is used. */

export const STICKERS = ["sub", "like", "bell", "follow", "arrow", "circle", "comment", "link", "new", "progress"];
// the text a sticker shows when it is added (the person can change it); null: no text
export const STICKER_TEXT = {
  bs: { sub: "PRETPLATI SE", like: "Sviđa mi se", follow: "Prati", comment: "Napiši komentar", link: "Link u opisu", new: "NOVO", done: "PRETPLAĆEN" },
  en: { sub: "SUBSCRIBE", like: "Like", follow: "Follow", comment: "Leave a comment", link: "Link in the description", new: "NEW", done: "SUBSCRIBED" },
};
const PILLS = new Set(["sub", "like", "follow", "comment", "link"]);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// pictures the person added, by their data URL (made once, used by the preview and the export)
const IMGS = new Map();
export function imageFor(url) {
  if (!url) return null;
  let im = IMGS.get(url);
  if (!im) { im = new Image(); im.src = url; IMGS.set(url, im); }
  return im.complete && im.naturalWidth ? im : null;
}
export function imageReady(url) { const im = imageFor(url) || IMGS.get(url); return !im || im.complete ? Promise.resolve() : new Promise(r => { im.onload = im.onerror = r; }); }

const font = (px, w = 800) => `${w} ${px.toFixed(1)}px "Segoe UI", system-ui, sans-serif`;

// The size of an element at height H (its "size" is a share of the picture height, like titles)
export function elementSize(ctx, l, W, H) {
  const fs = Math.max(8, H * (l.size || 5) / 100);
  if (l.kind === "image") {
    const im = imageFor(l.img), ar = im ? im.naturalWidth / im.naturalHeight : 1, h = fs * 3;
    return { w: Math.min(W * 0.96, h * ar), h: Math.min(W * 0.96, h * ar) / ar };
  }
  const st = l.st, h = fs * 1.9;
  if (st === "progress") return { w: W * 0.9, h: Math.max(6, fs * 0.5) };
  if (st === "circle") return { w: fs * 4, h: fs * 4 };
  if (st === "arrow") return { w: fs * 2.6, h: fs * 2.6 };
  if (st === "bell") return { w: h * 1.2, h: h * 1.2 };
  if (st === "new") return { w: fs * 3.2, h: fs * 3.2 };
  ctx.save(); ctx.font = font(fs * 0.8); const tw = ctx.measureText(l.text || "").width; ctx.restore();
  return { w: tw + h * (PILLS.has(st) ? 1.9 : 1) , h };
}

function pill(ctx, x, y, w, h, fill) { const r = h / 2; ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); }
function bellPath(ctx, cx, cy, s) {     // a simple bell, s = its height
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.42, cy + s * 0.22);
  ctx.quadraticCurveTo(cx - s * 0.32, cy + s * 0.05, cx - s * 0.32, cy - s * 0.12);
  ctx.quadraticCurveTo(cx - s * 0.30, cy - s * 0.42, cx, cy - s * 0.44);
  ctx.quadraticCurveTo(cx + s * 0.30, cy - s * 0.42, cx + s * 0.32, cy - s * 0.12);
  ctx.quadraticCurveTo(cx + s * 0.32, cy + s * 0.05, cx + s * 0.42, cy + s * 0.22);
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy + s * 0.32, s * 0.09, 0, Math.PI * 2); ctx.fill();
}
function thumb(ctx, cx, cy, s) {        // a thumbs-up
  ctx.beginPath();
  ctx.rect(cx - s * 0.45, cy - s * 0.05, s * 0.2, s * 0.5);
  ctx.moveTo(cx - s * 0.18, cy - s * 0.05); ctx.lineTo(cx + 0.02 * s, cy - s * 0.42); ctx.quadraticCurveTo(cx + s * 0.16, cy - s * 0.48, cx + s * 0.12, cy - s * 0.22);
  ctx.lineTo(cx + s * 0.08, cy - s * 0.1); ctx.lineTo(cx + s * 0.38, cy - s * 0.1); ctx.quadraticCurveTo(cx + s * 0.5, cy - s * 0.08, cx + s * 0.44, cy + s * 0.04);
  ctx.lineTo(cx + s * 0.34, cy + s * 0.4); ctx.quadraticCurveTo(cx + s * 0.3, cy + s * 0.46, cx + s * 0.2, cy + s * 0.46); ctx.lineTo(cx - s * 0.18, cy + s * 0.46); ctx.closePath(); ctx.fill();
}
function cursor(ctx, x, y, s, press) {  // a mouse pointer that clicks
  ctx.save(); ctx.translate(x, y); ctx.scale(press ? 0.88 : 1, press ? 0.88 : 1);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, s); ctx.lineTo(s * 0.28, s * 0.74); ctx.lineTo(s * 0.48, s * 1.12); ctx.lineTo(s * 0.62, s * 1.05); ctx.lineTo(s * 0.42, s * 0.68); ctx.lineTo(s * 0.78, s * 0.68); ctx.closePath();
  ctx.fillStyle = "#fff"; ctx.strokeStyle = "#111"; ctx.lineWidth = s * 0.07; ctx.fill(); ctx.stroke();
  ctx.restore();
}

/* Draws the element centred at (0, 0). rel: seconds since it appeared; life: how long it shows (Infinity: the whole clip);
   p: for the progress bar, the share of the clip played. */
export function drawElement(ctx, l, W, H, rel, life, p, lang = "bs") {
  const { w, h } = elementSize(ctx, l, W, H), fs = Math.max(8, H * (l.size || 5) / 100), col = l.color || "#ff3b30";
  ctx.save(); ctx.textAlign = "center"; ctx.textBaseline = "middle";
  if (l.kind === "image") { const im = imageFor(l.img); if (im) ctx.drawImage(im, -w / 2, -h / 2, w, h); ctx.restore(); return; }
  const st = l.st, T = STICKER_TEXT[lang] || STICKER_TEXT.bs;
  if (st === "sub") {
    // the button, then a pointer comes and clicks it (at 40% of its time, or after 1.2 s when it shows the whole clip)
    const tClick = Number.isFinite(life) ? Math.max(0.6, life * 0.4) : 1.2, done = rel > tClick + 0.12;
    const press = rel > tClick && rel < tClick + 0.2;
    ctx.save(); if (press) ctx.scale(0.94, 0.94);
    pill(ctx, -w / 2, -h / 2, w, h, done ? "#3a3d45" : col);
    ctx.fillStyle = "#fff"; bellPath(ctx, -w / 2 + h * 0.62, 0, h * 0.55);
    ctx.font = font(fs * 0.8); ctx.fillText(done ? (T.done) : (l.text || T.sub), h * 0.38, fs * 0.04);
    ctx.restore();
    const mv = clamp((rel - (tClick - 0.6)) / 0.6, 0, 1), ease = 1 - Math.pow(1 - mv, 3);
    if (rel > tClick - 0.6 && rel < tClick + 1.0) cursor(ctx, w * 0.62 - ease * w * 0.3, h * 1.3 - ease * h * 0.9, h * 0.75, press);
  } else if (st === "like" || st === "follow" || st === "comment" || st === "link") {
    const fills = { like: col === "#ff3b30" ? "#2563eb" : col, follow: col === "#ff3b30" ? "#ec4899" : col, comment: col === "#ff3b30" ? "#111827" : col, link: col === "#ff3b30" ? "#16a34a" : col };
    pill(ctx, -w / 2, -h / 2, w, h, fills[st]);
    ctx.fillStyle = "#fff";
    const ix = -w / 2 + h * 0.62;
    if (st === "like") { const bump = rel < 0.5 ? 1 + 0.25 * Math.sin(rel / 0.5 * Math.PI) : 1; ctx.save(); ctx.translate(ix, 0); ctx.scale(bump, bump); thumb(ctx, 0, 0, h * 0.55); ctx.restore(); }
    else if (st === "follow") { ctx.font = font(fs * 1.1, 900); ctx.fillText("+", ix, 0); }
    else if (st === "comment") { ctx.beginPath(); ctx.ellipse(ix, -h * 0.04, h * 0.26, h * 0.2, 0, 0, Math.PI * 2); ctx.moveTo(ix - h * 0.12, h * 0.12); ctx.lineTo(ix - h * 0.2, h * 0.28); ctx.lineTo(ix + h * 0.02, h * 0.14); ctx.fill(); }
    else { ctx.font = font(fs * 0.95, 900); ctx.fillText("↓", ix, fs * 0.04 + Math.sin(rel * 6) * h * 0.06); }
    ctx.font = font(fs * 0.8); ctx.fillText(l.text || T[st], h * 0.38, fs * 0.04);
  } else if (st === "bell") {
    const ring = Math.sin(rel * 18) * 0.35 * Math.max(0, 1 - ((rel % 2) / 0.8));
    ctx.beginPath(); ctx.arc(0, 0, w / 2, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
    ctx.save(); ctx.rotate(ring); ctx.fillStyle = "#fff"; bellPath(ctx, 0, 0, w * 0.55); ctx.restore();
  } else if (st === "arrow") {
    const b = Math.sin(rel * 5) * w * 0.08;
    ctx.translate(0, b); ctx.rotate((l.rot || 0) * Math.PI / 180);
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(-w * 0.42, 0); ctx.lineTo(-w * 0.16, 0); ctx.lineTo(-w * 0.16, -h / 2); ctx.lineTo(w * 0.16, -h / 2); ctx.lineTo(w * 0.16, 0); ctx.lineTo(w * 0.42, 0); ctx.closePath();
    ctx.fillStyle = col; ctx.strokeStyle = "#fff"; ctx.lineWidth = fs * 0.14; ctx.lineJoin = "round"; ctx.stroke(); ctx.fill();
  } else if (st === "circle") {
    // a hand-drawn ring that draws itself in half a second
    const f = clamp(rel / 0.5, 0, 1);
    ctx.strokeStyle = col; ctx.lineWidth = fs * 0.28; ctx.lineCap = "round";
    ctx.beginPath(); ctx.ellipse(0, 0, w * 0.46, h * 0.4, -0.15, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2.1); ctx.stroke();
  } else if (st === "new") {
    const spin = rel * 0.6, pts = 12;
    ctx.save(); ctx.rotate(spin); ctx.beginPath();
    for (let i = 0; i < pts * 2; i++) { const r = i % 2 ? w * 0.36 : w * 0.5, a = i * Math.PI / pts; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    ctx.closePath(); ctx.fillStyle = col === "#ff3b30" ? "#facc15" : col; ctx.fill(); ctx.restore();
    ctx.fillStyle = "#111"; ctx.font = font(fs * 0.85, 900); ctx.rotate(-0.2); ctx.fillText(l.text || T.new, 0, fs * 0.04);
  } else if (st === "progress") {
    pill(ctx, -w / 2, -h / 2, w, h, "rgba(255,255,255,.28)");
    if (p > 0) pill(ctx, -w / 2, -h / 2, Math.max(h, w * clamp(p, 0, 1)), h, col);
  }
  ctx.restore();
}
