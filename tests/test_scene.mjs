import assert from "node:assert/strict";
import {
  FORMATS, outputSize, canvasAspect, fitBox, defaultScene, cleanScene, withFormat, isIdentity,
  boxRect, cropRect, moveBox, resizeBox, alignBox, snapTo, newText, cleanText, textVisible, wrapLines,
  cleanColor, cleanFont, fromTemplate, toTemplate, MAX_TEXTS, MAX_TEXT_LEN,
} from "../public/legacy/js/scene.js";
import { captionZone, captionXRange, captionInAppZone, ZONE_W, MIN_ZONE_W } from "../public/legacy/js/render.js";

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not near ${b}`);

// ---- canvas sizes
assert.deepEqual(outputSize("9:16", 1920, 1080, 1080), [1080, 1920]);
assert.deepEqual(outputSize("9:16", 1920, 1080, 720), [720, 1280]);
assert.deepEqual(outputSize("1:1", 1920, 1080, 480), [480, 480]);
assert.deepEqual(outputSize("4:5", 1920, 1080, 1080), [1080, 1350]);
assert.deepEqual(outputSize("16:9", 1280, 720, 720), [1280, 720]);
assert.deepEqual(outputSize("original", 1920, 1080, 720), [1280, 720]);
assert.deepEqual(outputSize("original", 640, 360, 1080), [640, 360], "the original is never enlarged");
assert.deepEqual(outputSize("original", 1081, 607, 1080), [1082, 608], "sizes are even (H.264)");
for (const f of Object.keys(FORMATS)) for (const m of [480, 720, 1080]) outputSize(f, 1, 1, m).forEach(v => assert.equal(v % 2, 0));
near(canvasAspect("9:16", 1, 1), 9 / 16); near(canvasAspect("original", 1920, 1080), 16 / 9);

// ---- the identity scene is "the video as it is"
const id = defaultScene("original", 1920, 1080);
assert.ok(isIdentity(id)); assert.ok(isIdentity(null));
assert.ok(!isIdentity({ ...id, format: "9:16" }));
assert.ok(!isIdentity({ ...id, radius: 0.1 }));
assert.ok(!isIdentity({ ...id, zoom: 1.5 }));
assert.ok(!isIdentity({ ...id, texts: [newText()] }));
assert.ok(isIdentity(cleanScene(JSON.parse(JSON.stringify(id)), 1920, 1080)), "storing and loading keeps identity");

// ---- 16:9 lecture on a 9:16 canvas: full width, as high as the picture, centred
const s916 = defaultScene("9:16", 1920, 1080);
near(s916.box.w, 1); near(s916.box.h, (9 / 16) / (16 / 9)); near(s916.box.x, 0.5); near(s916.box.y, 0.5);
const r = boxRect(s916, 1080, 1920);
assert.equal(r.w, 1080); assert.equal(r.h, 608); assert.equal(r.x, 0); assert.equal(r.y, Math.round(960 - 304));
// a vertical video on a 16:9 canvas is limited by the height
const v = defaultScene("16:9", 1080, 1920);
near(v.box.h, 1); near(v.box.w, (9 / 16) / (16 / 9));
// "fill" covers the canvas and crops the source
const fill = fitBox("fill", 9 / 16, 16 / 9);
assert.deepEqual(fill, { x: 0.5, y: 0.5, w: 1, h: 1 });
const c = cropRect({ ...s916, box: fill, zoom: 1, px: 0, py: 0 }, 1080, 1920, 1920, 1080);
near(c.sh, 1080); near(c.sw, 1080 * 9 / 16); near(c.sx, (1920 - c.sw) / 2); near(c.sy, 0);
// contain: no crop at all
const c0 = cropRect(s916, 1080, 1920, 1920, 1080);
near(c0.sw, 1920, 0.6); near(c0.sh, 1080, 0.4); near(c0.sx, 0, 0.6);
// zoom and move stay inside the source
const z = cropRect({ ...s916, zoom: 2, px: 1, py: 1 }, 1080, 1920, 1920, 1080);
assert.ok(z.sx + z.sw <= 1920 + 1e-6 && z.sy + z.sh <= 1080 + 1e-6 && z.sx >= 0 && z.sy >= 0);
near(z.sw, c0.sw / 2, 1e-3);
const zn = cropRect({ ...s916, zoom: 3, px: -1, py: -1 }, 1080, 1920, 1920, 1080);
near(zn.sx, 0); near(zn.sy, 0);

// ---- changing the format
const wf = withFormat({ ...s916, radius: 0.1, texts: [newText({ text: "A" })], bg: { ...s916.bg, color: "#123456" } }, "1:1", 1920, 1080);
assert.equal(wf.format, "1:1"); assert.equal(wf.radius, 0.1); assert.equal(wf.texts.length, 1); assert.equal(wf.bg.color, "#123456");
near(wf.box.w, 1); near(wf.box.h, 9 / 16);
assert.equal(withFormat(s916, "nonsense", 1920, 1080).format, "original");

// ---- moving, resizing, aligning, snapping
const b0 = { x: 0.5, y: 0.5, w: 1, h: 0.3 };
assert.deepEqual(moveBox(b0, 0.1, -0.2), { x: 0.6, y: 0.3, w: 1, h: 0.3 });
assert.equal(moveBox(b0, 5, 5).x, 1); assert.equal(moveBox(b0, -5, -5).y, 0);
const rc = resizeBox({ x: 0.5, y: 0.5, w: 0.4, h: 0.2 }, "se", 0.2, 0);          // corner keeps the shape
near(rc.w / rc.h, 2); near(rc.x - rc.w / 2, 0.3); near(rc.y - rc.h / 2, 0.4);     // the opposite corner stays
const rc2 = resizeBox({ x: 0.5, y: 0.5, w: 0.4, h: 0.2 }, "nw", -0.1, 0);
near(rc2.w, 0.5); near(rc2.x + rc2.w / 2, 0.7); near(rc2.y + rc2.h / 2, 0.6);
const re = resizeBox({ x: 0.5, y: 0.5, w: 0.4, h: 0.2 }, "e", 0.1, 0.5);           // side: width only
near(re.w, 0.5); near(re.h, 0.2); near(re.x - re.w / 2, 0.3);
const rs = resizeBox({ x: 0.5, y: 0.5, w: 0.4, h: 0.2 }, "n", 0.3, -0.1);
near(rs.h, 0.3); near(rs.w, 0.4); near(rs.y + rs.h / 2, 0.6);
const tiny = resizeBox({ x: 0.5, y: 0.5, w: 0.4, h: 0.2 }, "e", -5, 0); assert.ok(tiny.w >= 0.05 - 1e-9);
const tiny2 = resizeBox({ x: 0.5, y: 0.5, w: 0.4, h: 0.2 }, "se", -5, -5); assert.ok(tiny2.w >= 0.05 - 1e-9 && tiny2.h > 0);
near(alignBox(b0, "top").y, 0.15 + 0.04); near(alignBox(b0, "bottom").y, 1 - 0.15 - 0.04); near(alignBox(b0, "middle").y, 0.5);
assert.equal(snapTo(0.505), 0.5); assert.equal(snapTo(0.52), 0.52); assert.equal(snapTo(0.2, 0.2), 0.2);

// ---- text layers
const t1 = newText();
assert.equal(t1.text, "Naslov"); assert.ok(t1.id.length > 2);
assert.notEqual(newText().id, newText().id);
assert.equal(cleanText({ text: "x".repeat(1000) }).text.length, MAX_TEXT_LEN);
assert.equal(cleanText({ size: 99 }).size, 20); assert.equal(cleanText({ size: -3 }).size, 1);
assert.equal(cleanText({ color: "red; background:url(x)" }).color, "#ffffff", "colours are validated");
assert.equal(cleanText({ anim: "evil" }).anim, "none");
assert.equal(cleanText({ x: "abc" }).x, 0.5);
assert.deepEqual([cleanText({ from: 5, to: 2 }).from, cleanText({ from: 5, to: 2 }).to], [5, 5.5]);
assert.equal(cleanText({ from: "", to: "" }).from, null);
const lay = { from: 2, to: 4 };
assert.ok(!textVisible(lay, 1.99)); assert.ok(textVisible(lay, 2)); assert.ok(textVisible(lay, 3.99)); assert.ok(!textVisible(lay, 4));
assert.ok(textVisible({ from: null, to: null }, 0)); assert.ok(textVisible({ from: null, to: 5 }, 4)); assert.ok(!textVisible({ from: 1, to: null }, 0.5));
// wrapping
const m = s => s.length;
assert.deepEqual(wrapLines("aaa bbb ccc", m, 7), ["aaa bbb", "ccc"]);
assert.deepEqual(wrapLines("aaa bbb ccc", m, 100), ["aaa bbb ccc"]);
assert.deepEqual(wrapLines("a\n\nb", m, 100), ["a", "", "b"]);
assert.deepEqual(wrapLines("verylongword x", m, 3), ["verylongword", "x"], "a word that is too long stays whole");
assert.deepEqual(wrapLines("", m, 10), [""]);

// ---- validation (stored projects and templates are untrusted input)
assert.equal(cleanColor("#abc", "#000000"), "#abc"); assert.equal(cleanColor("url(javascript:1)", "#000000"), "#000000"); assert.equal(cleanColor(5, "#111111"), "#111111");
assert.equal(cleanFont(`Evil"; x{}<script>`), "Evil xscript"); assert.equal(cleanFont(""), "Segoe UI"); assert.equal(cleanFont(null, "Arial"), "Arial");
const dirty = cleanScene({ format: "9:16", bg: { type: "bogus", color: "zzz", img: "../../etc/passwd", blur: 999, dim: 5 }, box: { x: -4, y: 9, w: 0, h: NaN }, zoom: 99, px: 7, py: -7, radius: 9,
  texts: Array.from({ length: 50 }, (_, i) => ({ text: "t" + i })) }, 1920, 1080);
assert.equal(dirty.bg.type, "color"); assert.equal(dirty.bg.color, "#0b0e14"); assert.equal(dirty.bg.img, "etcpasswd");
assert.equal(dirty.bg.blur, 100); assert.equal(dirty.bg.dim, 0.9);
assert.equal(dirty.box.x, 0); assert.equal(dirty.box.y, 1); assert.ok(dirty.box.w >= 0.05); assert.ok(Number.isFinite(dirty.box.h));
assert.equal(dirty.zoom, 4); assert.equal(dirty.px, 1); assert.equal(dirty.py, -1); assert.equal(dirty.radius, 0.5);
assert.equal(dirty.texts.length, MAX_TEXTS);
assert.deepEqual(cleanScene(null, 1920, 1080), cleanScene({}, 1920, 1080));
assert.equal(cleanScene("string").format, "original"); assert.equal(cleanScene([]).texts.length, 0);

// ---- templates
const tpl = toTemplate({ ...s916, texts: [newText({ text: "Predavanje 1" })] });
const back = fromTemplate(JSON.stringify(tpl), 1920, 1080);
assert.equal(back.format, "9:16"); assert.equal(back.texts[0].text, "Predavanje 1");
assert.equal(fromTemplate("{broken", 1, 1), null); assert.equal(fromTemplate("5", 1, 1), null); assert.equal(fromTemplate(null, 1, 1), null);
assert.notEqual(tpl, s916, "a template is a copy");

// ---- the caption zone: default, moved sideways, inside a platform zone
{
  const W = 1080, H = 1920, base = { size: 3.4, bottom: 24 }, SAFE = { l: 0.06, r: 0.16, t: 0.14, b: 0.35 };
  const z0 = captionZone(W, H, base, null);
  near(z0.cx, W / 2); near(z0.w, W * ZONE_W);
  const zc = captionZone(W, H, { ...base, x: 0.5 }, null);
  near(zc.cx, z0.cx); near(zc.w, z0.w);   // x in the middle is the same as no x at all
  const zl = captionZone(W, H, { ...base, x: 0.3 }, null);
  near(zl.cx, 0.3 * W); assert.ok(zl.w < z0.w, "off centre the zone gets narrower");
  assert.ok(zl.cx - zl.w / 2 >= W * (1 - ZONE_W) / 2 - 1e-6, "and stays inside the margin of the picture");
  const [lo, hi] = captionXRange(base);
  const zfar = captionZone(W, H, { ...base, x: -3 }, null), zfar2 = captionZone(W, H, { ...base, x: 9 }, null);
  near(zfar.cx, lo * W); near(zfar2.cx, hi * W); near(zfar.w, MIN_ZONE_W * W - 0 , W * 0.001);
  assert.equal(captionZone(W, H, { ...base, x: "abc" }, null).cx, z0.cx, "a damaged x is ignored");
  assert.equal(captionZone(W, H, { ...base, x: NaN }, null).cx, z0.cx);
  // with an anchor (a cover-up that holds the captions) x does nothing
  const za = captionZone(W, H, { ...base, x: 0.2 }, { x: 0.5, y: 0.5, w: 0.4, h: 0.1 });
  near(za.cx, 0.5 * W); near(za.w, 0.4 * W);
  // inside a platform zone the caption never leaves it
  const s0 = captionZone(W, H, { ...base, safe: SAFE }, null);
  near(s0.cx, W * (SAFE.l + (1 - SAFE.l - SAFE.r) / 2)); near(s0.w, W * (1 - SAFE.l - SAFE.r));
  const [slo, shi] = captionXRange({ ...base, safe: SAFE });
  for (const x of [-1, 0.1, 0.4, 0.7, 0.95, 4]) {
    const z = captionZone(W, H, { ...base, safe: SAFE, x }, null);
    assert.ok(z.cx - z.w / 2 >= W * SAFE.l - 1e-6 && z.cx + z.w / 2 <= W * (1 - SAFE.r) + 1e-6, "zone inside the platform zone for x=" + x);
    assert.ok(z.cx >= slo * W - 1e-6 && z.cx <= shi * W + 1e-6);
  }
  assert.ok(captionXRange({ ...base, safe: SAFE })[1] < captionXRange(base)[1], "the right limit is nearer with the side buttons");
  // by default the captions stay above the app's bottom band; moved by the person (yFree) they go lower, and the band only warns
  const low = { ...base, safe: SAFE, bottom: 6 };
  const zLock = captionZone(W, H, low, null), zFree = captionZone(W, H, { ...low, yFree: true }, null);
  assert.ok(zLock.cy + zLock.h / 2 <= H * (1 - SAFE.b) + 1, "not moved by the person: above the band");
  assert.ok(zFree.cy > zLock.cy + H * 0.2, "moved by the person: as low as they put it");
  near(zFree.cy, H - H * 0.06 - zFree.h / 2);
  assert.equal(captionInAppZone(W, H, low), false); assert.equal(captionInAppZone(W, H, { ...low, yFree: true }), true);
  assert.equal(captionInAppZone(W, H, { ...base, yFree: true, bottom: 6 }), false, "no platform zone, no warning");
}

{
  // the video can be hidden, only its sound is used: never the identity scene, kept through cleaning
  const h = cleanScene({ format: "9:16", hideVideo: true }, 1920, 1080);
  assert.equal(h.hideVideo, true);
  assert.equal(cleanScene({}, 1920, 1080).hideVideo, false);
  assert.equal(isIdentity(cleanScene({ hideVideo: true }, 1920, 1080)), false, "a hidden video goes through the canvas");
}
console.log("SCENE tests passed");
