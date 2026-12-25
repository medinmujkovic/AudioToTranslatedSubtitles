// The preview: the frame at the playhead, drawn exactly like the export. A click picks the item under the pointer; the
// selected picture or title shows a frame with handles to move and resize it (Shift frees the proportions), with guides
// at the centre. The app zones of TikTok, Reels and Shorts can be shown over a 9:16 frame. Captions are moved by dragging.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Item, Project } from "../types";
import * as Mo from "../model";
import * as S from "../store";
import * as PB from "../playback";
import { safeZone, capStyle, textLayer, placeItem } from "../compose";
import { I } from "./icons";
import { IconBtn, tc, useE } from "./controls";
// @ts-ignore engine module
import { captionZone } from "@engine/render.js";
// @ts-ignore engine module
import { elementSize } from "@engine/stickers.js";
import { useSession } from "../../lib/session";

const mctx = document.createElement("canvas").getContext("2d")!;
type Rect = { x: number; y: number; w: number; h: number };
// the frame of an item on the canvas, in canvas pixels
function rectOf(p: Project, it: Item, W: number, H: number): Rect | null {
  if (it.text != null || it.kind === "sticker" || it.kind === "image") {
    const l = textLayer(it);
    if (l.kind !== "text") { const s = elementSize(mctx, l, W, H); return { x: l.x * W - s.w / 2, y: l.y * H - s.h / 2, w: s.w, h: s.h }; }
    const fs = Math.max(8, H * l.size / 100); mctx.font = `700 ${fs}px "${l.font}", sans-serif`;
    const lines = String(l.text || " ").split("\n"), w = Math.min(W * 0.92, Math.max(...lines.map(s => mctx.measureText(s).width)) + (l.box ? fs * 0.9 : fs * 0.3)), h = lines.length * fs * 1.12 + (l.box ? fs * 0.4 : fs * 0.15);
    return { x: l.x * W - w / 2, y: l.y * H - h / 2, w, h };
  }
  const m = Mo.mediaOf(p, it.media); if (!m || m.kind === "audio") return null;
  const pl = placeItem(it, W, H, m.w || 16, m.h || 9);
  return { x: pl.dx, y: pl.dy, w: pl.dw, h: pl.dh };
}

export default function Preview() {
  const t = useE(), { me } = useSession();
  const p = S.useEd(v => v.p), sel = S.useEd(v => v.sel), now = S.useClock(c => c.t), playing = S.useClock(c => c.playing);
  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 }), [zones, setZones] = useState(() => localStorage.getItem("ss31_zones") !== "0"), [guide, setGuide] = useState<{ v: boolean; h: boolean }>({ v: false, h: false });
  const [W, H] = Mo.frameSize(p);
  const wm = !!(me.limits && (me.limits as any).watermark);
  useEffect(() => { PB.attach(cv.current, wm); return () => PB.attach(null); }, [wm]);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const fit = () => { if (cv.current) setSize(PB.sizeCanvas(cv.current, el.clientWidth - 24, el.clientHeight - 24)); };
    const ro = new ResizeObserver(fit); ro.observe(el); fit();
    return () => ro.disconnect();
  }, [p.format, p.srcW, p.srcH]);
  useEffect(() => { PB.draw(true); }, [p]);

  const k = size.w / W;            // canvas pixels (project size) to screen pixels
  const selItem = sel.length === 1 ? Mo.findItem(p, sel[0]) : null;
  const visualSel = selItem && selItem.track.kind !== "audio" && selItem.track.kind !== "fx" && selItem.track.kind !== "captions" ? selItem.item : null;
  const r = visualSel ? rectOf(p, visualSel, W, H) : null;
  const activeSel = visualSel ? now >= visualSel.start && now < Mo.end(visualSel) : false;

  const pick = (e: React.PointerEvent) => {
    const el = e.currentTarget.getBoundingClientRect(), x = (e.clientX - el.left) / k, y = (e.clientY - el.top) / k;
    // the captions first (drag to move them), then titles from the top track down, then pictures from the top track down
    const cap = p.tracks.find(tr => tr.kind === "captions" && !tr.hidden && Mo.activeAt(tr, now).length);
    if (cap) { const z = captionZone(W, H, capStyle(p), null); if (x > z.cx - z.w / 2 && x < z.cx + z.w / 2 && y > z.cy - z.h && y < z.cy + z.h) { dragCaption(e); return; } }
    for (const tr of p.tracks) {
      if (tr.hidden || tr.locked || (tr.kind !== "text" && tr.kind !== "video")) continue;
      for (const it of Mo.activeAt(tr, now).reverse()) { const rr = rectOf(p, it, W, H); if (rr && x >= rr.x && x <= rr.x + rr.w && y >= rr.y && y <= rr.y + rr.h) { S.select([it.id]); startMove(e, it); return; } }
    }
    S.select([]);
  };
  function startMove(e: React.PointerEvent, it: Item) {
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, isText = it.text != null || it.kind === "sticker" || it.kind === "image";
    const bx = isText ? it.x ?? 0.5 : (it.box || Mo.fullBox()).x, by = isText ? it.y ?? 0.5 : (it.box || Mo.fullBox()).y;
    const mv = (ev: PointerEvent) => {
      let nx = bx + (ev.clientX - x0) / size.w, ny = by + (ev.clientY - y0) / size.h;
      const sv = Math.abs(nx - 0.5) < 0.012, sh = Math.abs(ny - 0.5) < 0.012;
      if (sv) nx = 0.5; if (sh) ny = 0.5; setGuide({ v: sv, h: sh });
      S.edit("place", pr => { const f = Mo.findItem(pr, it.id); if (!f) return; if (isText) { f.item.x = +nx.toFixed(4); f.item.y = +ny.toFixed(4); } else { f.item.box = { ...(f.item.box || Mo.fullBox()), x: +nx.toFixed(4), y: +ny.toFixed(4) }; } });
    };
    const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); setGuide({ v: false, h: false }); };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  }
  function startResize(e: React.PointerEvent, it: Item, hx: number, hy: number) {
    e.preventDefault(); e.stopPropagation();
    const rr = rectOf(p, it, W, H)!, x0 = e.clientX, y0 = e.clientY, isText = it.text != null || it.kind === "sticker" || it.kind === "image";
    const size0 = (it.style && it.style.size) || 6, b0 = it.box || Mo.fullBox();
    const m = Mo.mediaOf(p, it.media), ar = m && m.w && m.h ? (m.w * (1 - (it.crop?.l || 0) - (it.crop?.r || 0))) / (m.h * (1 - (it.crop?.t || 0) - (it.crop?.b || 0))) : rr.w / rr.h;
    const mv = (ev: PointerEvent) => {
      const dx = (ev.clientX - x0) / k, dy = (ev.clientY - y0) / k;
      if (isText) {
        const grow = Math.max(0.15, (rr.w + dx * hx * 2) / rr.w);
        S.edit("resize", pr => { const f = Mo.findItem(pr, it.id); if (f && f.item.style) f.item.style.size = +Math.max(1, Math.min(30, size0 * grow)).toFixed(2); });
        return;
      }
      // the opposite edge stays where it is; corners keep the picture's proportions unless Shift is held
      let w = rr.w + dx * hx, h = rr.h + dy * hy;
      if (hx && hy && !ev.shiftKey) { const s = Math.max(w / rr.w, h / rr.h); w = rr.w * s; h = w / (rr.w / rr.h); }
      w = Math.max(W * 0.04, w); h = Math.max(H * 0.04, h);
      const cx = hx ? (hx > 0 ? rr.x : rr.x + rr.w) + (hx > 0 ? w / 2 : -w / 2) : rr.x + rr.w / 2;
      const cy = hy ? (hy > 0 ? rr.y : rr.y + rr.h) + (hy > 0 ? h / 2 : -h / 2) : rr.y + rr.h / 2;
      S.edit("resize", pr => { const f = Mo.findItem(pr, it.id); if (!f) return; f.item.box = { ...b0, x: +(cx / W).toFixed(4), y: +(cy / H).toFixed(4), w: +(w / W).toFixed(4), h: +(h / H).toFixed(4) }; if ((f.item.fit || "contain") === "contain" && Math.abs(w / h - ar) > 0.02) f.item.fit = "fill"; });
    };
    const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  }
  function dragCaption(e: React.PointerEvent) {
    e.preventDefault();
    S.select([]); S.ed.set({ panel: "captions" });
    const y0 = e.clientY, x0 = e.clientX, st = p.captions.style, b0 = st.bottom, xs = typeof st.x === "number" ? st.x : 0.5;
    const mv = (ev: PointerEvent) => {
      const nb = Math.max(2, Math.min(90, b0 - (ev.clientY - y0) / size.h * 100)), nx = Math.max(0.15, Math.min(0.85, xs + (ev.clientX - x0) / size.w));
      S.edit("capMove", pr => { pr.captions.style = { ...pr.captions.style, bottom: +nb.toFixed(1), x: Math.abs(nx - 0.5) < 0.015 ? undefined : +nx.toFixed(3), yFree: true }; });
    };
    const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  }
  const z = zones ? safeZone(p) : null, dur = Mo.duration(p);
  return (
    <div className="pv">
      <div className="pv-stage" ref={box}>
        <div className="pv-frame" style={{ width: size.w, height: size.h }}>
          <canvas ref={cv} className="pv-canvas" onPointerDown={pick} />
          {!Mo.duration(p) && <div className="pv-empty"><I n="upload" s={26} /><b>{t("pvEmpty")}</b><span className="mu small">{t("pvEmptyD")}</span></div>}
          {z && <div className="pv-zones" aria-hidden="true">
            <span className="zt" style={{ height: z.t * 100 + "%" }} /><span className="zb" style={{ height: z.b * 100 + "%" }}><i>{t("zoneBottom")}</i></span>
            <span className="zr" style={{ top: z.t * 100 + "%", bottom: z.b * 100 + "%", width: z.r * 100 + "%" }}><i>{t("zoneSide")}</i></span>
            <span className="zl" style={{ top: z.t * 100 + "%", bottom: z.b * 100 + "%", width: z.l * 100 + "%" }} />
          </div>}
          {guide.v && <span className="pv-guide v" />}{guide.h && <span className="pv-guide h" />}
          {r && visualSel && !playing && (
            <div className={"pv-sel" + (activeSel ? "" : " idle")} style={{ left: r.x * k, top: r.y * k, width: r.w * k, height: r.h * k }} onPointerDown={e => startMove(e, visualSel)}>
              {!activeSel && <span className="pv-sel-note">{t("notNow", tc(visualSel.start))}</span>}
              {[[-1, -1], [1, -1], [-1, 1], [1, 1], ...(visualSel.text == null && !visualSel.kind ? [[0, -1], [0, 1], [-1, 0], [1, 0]] : [])].map(([hx, hy]) => (
                <span key={hx + "," + hy} className="hd" style={{ left: (hx + 1) * 50 + "%", top: (hy + 1) * 50 + "%", cursor: hx && hy ? (hx * hy > 0 ? "nwse-resize" : "nesw-resize") : hx ? "ew-resize" : "ns-resize" }} onPointerDown={e => startResize(e, visualSel, hx, hy)} />
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="pv-bar">
        <IconBtn n="start" title={t("toStart") + " (Home)"} onClick={() => PB.seekTo(p.range ? p.range[0] : 0)} />
        <IconBtn n="prev" title={t("prevFrame") + " (←)"} onClick={() => PB.seekTo(now - 1 / Mo.FPS)} />
        <button className="play" onClick={PB.toggle} aria-label={playing ? t("pause") : t("play")} title={(playing ? t("pause") : t("play")) + " (Space)"}><I n={playing ? "pause" : "play"} s={20} /></button>
        <IconBtn n="next" title={t("nextFrame") + " (→)"} onClick={() => PB.seekTo(now + 1 / Mo.FPS)} />
        <IconBtn n="end" title={t("toEnd") + " (End)"} onClick={() => PB.seekTo(dur)} />
        <span className="pv-time"><b>{tc(now, 2)}</b><span className="mu"> / {tc(dur, 1)}</span></span>
        <span className="grow" />
        <span className="mu small pv-size">{W}×{H}</span>
        {p.format === "9:16" && <IconBtn n="zones" title={t("zonesT")} on={zones} onClick={() => { setZones(!zones); try { localStorage.setItem("ss31_zones", zones ? "0" : "1"); } catch { /* fine */ } }} />}
        <IconBtn n="full" title={t("fullscreen")} onClick={() => { const el = box.current; if (el) (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen()).catch(() => {}); }} />
      </div>
    </div>
  );
}
