// The library on the left: an icon rail and one panel at a time. Media (files of the project), titles and elements with
// live previews, captions, sound and music, effects, AI help and the brand kit. Everything can be clicked to add it at the
// playhead, or dragged onto a track of the timeline.
import { useEffect, useRef } from "react";
import type { Item } from "../types";
import * as Mo from "../model";
import * as S from "../store";
import * as M from "../media";
import { I } from "./icons";
import { Tiles, useE, tc } from "./controls";
import { importFiles, showTitle } from "../Editor";
import { useToast } from "../../components/ui";
import { textLayer } from "../compose";
import { FX_LIST } from "./Inspector";
import CaptionsPanel from "./CaptionsPanel";
import AiPanel from "./AiPanel";
import BrandPanel from "./BrandPanel";
import StockPanel from "./StockPanel";
import ClipsPanel from "./ClipsPanel";
// @ts-ignore engine module
import * as R from "@engine/render.js";
// @ts-ignore engine module
import { STICKERS, STICKER_TEXT } from "@engine/stickers.js";
// @ts-ignore engine module
import * as Sc from "@engine/scene.js";

const PANELS = [["media", "folder"], ["captions", "cc"], ["text", "text"], ["audio", "music"], ["effects", "fx"], ["clips", "range"], ["ai", "wand"], ["brand", "brand"]] as const;

export default function Library() {
  const t = useE(), panel = S.useEd(v => v.panel);
  return (
    <div className="lib">
      <nav className="rail" aria-label={t("library")}>
        {PANELS.map(([k, ic]) => <button key={k} className={panel === k ? "on" : ""} onClick={() => S.ed.set({ panel: k })} title={t("pn_" + k)} aria-pressed={panel === k}><I n={ic} s={19} /><span>{t("pn_" + k)}</span></button>)}
      </nav>
      <div className="lib-p" key={panel}>
        <h3 className="lib-h">{t("pn_" + panel)}</h3>
        {panel === "media" ? <MediaPanel /> : panel === "text" ? <TextPanel /> : panel === "captions" ? <CaptionsPanel /> : panel === "audio" ? <AudioPanel /> : panel === "effects" ? <EffectsPanel /> : panel === "ai" ? <AiPanel /> : panel === "clips" ? <ClipsPanel onExport={() => dispatchEvent(new Event("ss-export"))} /> : <BrandPanel />}
      </div>
    </div>
  );
}

function Picker({ accept, label, icon = "upload" }: { accept: string; label: string; icon?: string }) {
  const t = useE(), toast = useToast(), ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" multiple hidden accept={accept} onChange={async e => { const fs = Array.from(e.target.files || []); e.target.value = ""; if (fs.length) await importFiles(fs, toast, t); }} />
      <button className="drop-s" onClick={() => ref.current && ref.current.click()}
        onDragOver={e => { e.preventDefault(); e.currentTarget.classList.add("hot"); }} onDragLeave={e => e.currentTarget.classList.remove("hot")}
        onDrop={async e => { e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.remove("hot"); await importFiles(Array.from(e.dataTransfer.files), toast, t); }}>
        <I n={icon} s={20} /><span><b>{label}</b><span className="mu small">{t("dropOrClick")}</span></span>
      </button>
    </>
  );
}

function MediaPanel() {
  const t = useE(), p = S.useEd(v => v.p);
  // "Add" puts the file where the playhead is: video and pictures into the main track, sound on a sound track
  const add = (id: string) => S.edit("addMedia", pr => { const m = pr.media.find(x => x.id === id); if (!m) return; const it = Mo.addMedia(pr, m, S.clock.get().t); S.select([it.id]); });
  const cover = (id: string) => S.edit("cover", pr => { const m = pr.media.find(x => x.id === id); if (!m) return; const now = S.clock.get().t; const it = Mo.coverWith(pr, m, now, now + (m.kind === "image" ? Mo.IMAGE_DUR : m.dur)); S.select([it.id]); });
  const used = (id: string) => p.tracks.some(tr => tr.items.some(i => i.media === id));
  return (
    <div className="stack">
      <Picker accept="video/*,image/*,audio/*" label={t("addFiles")} />
      {!p.media.length && <p className="mu small">{t("mediaEmpty")}</p>}
      {p.media.length > 0 && <p className="mu small">{t("mediaHow")}</p>}
      <div className="mgrid">
        {p.media.map(m => (
          <div key={m.id} className={"mcard" + (M.has(m.id) ? "" : " missing")} draggable onDragStart={e => { e.dataTransfer.setData("text/x-ss-media", m.id); e.dataTransfer.effectAllowed = "copy"; }} title={m.name}>
            <span className="thumb" style={m.thumb ? { backgroundImage: `url(${m.thumb})` } : undefined}>{!m.thumb && <I n={m.kind === "audio" ? "audio" : m.kind} s={22} />}{m.dur > 0 && <i>{tc(m.dur, 0)}</i>}{used(m.id) && <em title={t("inUse")}><I n="check" s={11} /></em>}</span>
            <b className="ell">{m.name}</b>
            <span className="macts">
              <button className="btn xs" onClick={() => add(m.id)} title={t("addD")}><I n="plus" s={13} />{t("add")}</button>
              {m.kind !== "audio" && <button className="btn xs ghost" onClick={() => cover(m.id)} title={t("coverD")}><I n="layers" s={13} />{t("coverShort")}</button>}
            </span>
          </div>
        ))}
      </div>
      <StockPanel source="pexels" />
    </div>
  );
}

// a small canvas that draws a title or an element the way the export draws it
export function TextPreview({ layer, w = 280, h = 156, bg }: { layer: any; w?: number; h?: number; bg?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const dpr = Math.min(2, devicePixelRatio || 1); c.width = w * dpr; c.height = h * dpr;
    const g = c.getContext("2d")!;
    const paint = () => {
      const gr = g.createLinearGradient(0, 0, c.width, c.height); gr.addColorStop(0, bg || "#334155"); gr.addColorStop(1, "#0f172a");
      g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height);
      // the sample text always fits inside the tile: a long text gets a smaller size
      let size = layer.size ?? 6;
      if (layer.kind === "text" || !layer.kind) {
        g.font = `800 ${c.height * size / 100}px "${layer.font || "Montserrat"}", sans-serif`;
        const wd = g.measureText(String(layer.text || "")).width + (layer.box ? c.height * size / 100 : 0);
        if (wd > c.width * 0.86) size *= (c.width * 0.86) / wd;
      }
      R.drawTextLayer(g, c.width, c.height, { ...layer, size, from: -5, to: null, anim: "none", out: "none", y: layer.y ?? 0.5 }, 0.9, {});
    };
    paint(); document.fonts && document.fonts.ready.then(paint);
  }, [JSON.stringify(layer), w, h, bg]);
  return <canvas ref={ref} className="tprev" />;
}

export const TITLE_PRESETS: { id: string; item: Partial<Item> }[] = [
  { id: "big", item: { style: { font: "Anton", size: 9, color: "#FFFFFF", outline: 4, outlineColor: "#000000", box: false, boxColor: "#000000", boxOpacity: 0.6 }, anim: "slam", out: "fade" } },
  { id: "sub", item: { style: { font: "Inter", size: 4.6, color: "#FFFFFF", outline: 0, outlineColor: "#000000", box: true, boxColor: "#000000", boxOpacity: 0.65 }, anim: "rise", out: "fade" } },
  { id: "punch", item: { style: { font: "Bangers", size: 8, color: "#FFE600", outline: 5, outlineColor: "#000000", box: false, boxColor: "#000000", boxOpacity: 0.6 }, anim: "bounce", out: "pop" } },
  { id: "quote", item: { style: { font: "Caveat", size: 7, color: "#FFFFFF", outline: 2, outlineColor: "#1E1B4B", box: false, boxColor: "#000000", boxOpacity: 0.6 }, anim: "type", out: "fade" } },
  { id: "lower", item: { style: { font: "Poppins", size: 4.2, color: "#111111", outline: 0, outlineColor: "#000000", box: true, boxColor: "#FFFFFF", boxOpacity: 0.95 }, anim: "slide", out: "slide", y: 0.78 } },
  { id: "neon", item: { style: { font: "Montserrat", size: 6.5, color: "#22D3EE", outline: 3, outlineColor: "#7C3AED", box: false, boxColor: "#000000", boxOpacity: 0.6 }, anim: "zoom", out: "zoom" } },
  { id: "minimal", item: { style: { font: "Poppins", size: 4, color: "#FFFFFF", outline: 0, outlineColor: "#000000", box: false, boxColor: "#000000", boxOpacity: 0.6 }, anim: "fade", out: "fade" } },
  { id: "label", item: { style: { font: "Archivo Black", size: 5, color: "#FFFFFF", outline: 0, outlineColor: "#000000", box: true, boxColor: "#F43F5E", boxOpacity: 1 }, anim: "pop", out: "pop" } },
];
function TextPanel() {
  const t = useE(), lang = document.documentElement.lang === "en" ? "en" : "bs";
  const addTitle = (pre: Partial<Item>, text: string) => { let at = 0; S.edit("addText", p => { const it = Mo.addText(p, S.clock.get().t, text, { ...pre, y: pre.y ?? 0.18 }); S.select([it.id]); at = it.start; }); showTitle(at); };
  const addSticker = (st: string) => S.edit("addText", p => {
    const it = Mo.addText(p, S.clock.get().t, (STICKER_TEXT as any)[lang][st] || "", { kind: "sticker", st, x: 0.5, y: st === "progress" ? 0.96 : 0.7, anim: "pop", out: "fade", style: { ...Mo.defaultTextStyle(), size: 5, color: st === "sub" ? "#FFFFFF" : "#FFFFFF", boxColor: "#E11D48" } });
    if (st === "progress") { it.start = 0; it.dur = Math.max(1, Mo.duration(p)); }
    S.select([it.id]);
  });
  return (
    <div className="stack">
      <button className="btn pri wide" onClick={() => addTitle({}, t("newTitle"))}><I n="plus" s={15} />{t("addTitle")} <kbd>T</kbd></button>
      <p className="mu small">{t("titleHint")}</p>
      <h4>{t("titleLooks")}</h4>
      <Tiles cols={2}>{TITLE_PRESETS.map(x => (
        <button key={x.id} className="tile-p" onClick={() => addTitle(x.item, t("tp_" + x.id))} draggable={false}>
          <TextPreview layer={(l => ({ ...l, size: l.size * 2.1, y: 0.5 }))(textLayer({ id: "x", start: 0, dur: 3, text: t("tp_" + x.id), x: 0.5, y: 0.5, ...x.item } as Item))} />
          <span>{t("tpn_" + x.id)}</span>
        </button>
      ))}</Tiles>
      <h4>{t("elements")}</h4>
      <Tiles cols={2}>{(STICKERS as string[]).map(st => (
        <button key={st} className="tile-p" onClick={() => addSticker(st)}>
          <TextPreview layer={{ kind: "sticker", st, text: (STICKER_TEXT as any)[lang][st] || "", x: 0.5, y: 0.5, size: st === "progress" ? 10 : 9, color: "#FFFFFF", font: "Montserrat", lang }} bg="#1e293b" />
          <span>{t("st_" + st)}</span>
        </button>
      ))}</Tiles>
      <p className="mu small">{t("elementsNote")}</p>
    </div>
  );
}

function AudioPanel() {
  const t = useE(), p = S.useEd(v => v.p);
  const sounds = p.media.filter(m => m.kind === "audio");
  return (
    <div className="stack">
      <Picker accept="audio/*" label={t("addMusic")} icon="music" />
      <p className="note"><I n="warn" s={14} />{t("musicRights")}</p>
      <StockPanel source="freesound" />
      {sounds.map(m => (
        <div key={m.id} className="row between mrow" draggable onDragStart={e => e.dataTransfer.setData("text/x-ss-media", m.id)}>
          <span><I n="audio" s={14} /> {m.name} <span className="mu small">{tc(m.dur, 0)}</span></span>
          <button className="btn xs" onClick={() => S.edit("addMedia", pr => { const it = Mo.addMedia(pr, m, S.clock.get().t); S.select([it.id]); })}><I n="plus" s={13} />{t("add")}</button>
        </div>
      ))}
      <h4>{t("soundTips")}</h4>
      <ul className="tips"><li>{t("soundTip1")}</li><li>{t("soundTip2")}</li><li>{t("soundTip3")}</li></ul>
    </div>
  );
}

function FxTile({ fx }: { fx: string }) {
  const t = useE(), ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    let raf = 0, live = true; const g = c.getContext("2d")!, t0 = performance.now();
    const isFilter = fx in Sc.FILTERS;
    const frame = () => {
      if (!live) return;
      const tt = (performance.now() - t0) / 1000, o: any = {};
      if (!isFilter) { if (fx === "bars") o.bars = true; else if (fx === "shake") o.shake = 0.9; else if (fx === "zoom" || fx === "pulse") o.punch = 1; else o[fx] = 0.85; }
      if (isFilter && "filter" in g) g.filter = Sc.filterCss(fx, 1);
      R.previewFx(g, c.width, c.height, o, tt);
      g.filter = "none";
      if (!isFilter && (fx !== "bars")) raf = requestAnimationFrame(frame);
    };
    const ob = new IntersectionObserver(es => { if (es[0].isIntersecting) { cancelAnimationFrame(raf); frame(); } else cancelAnimationFrame(raf); });
    ob.observe(c);
    return () => { live = false; cancelAnimationFrame(raf); ob.disconnect(); };
  }, [fx]);
  return (
    <button className="tile-p" draggable onDragStart={e => e.dataTransfer.setData("text/x-ss-fx", fx)} onClick={() => S.edit("addFx", p => { const it = Mo.addFx(p, S.clock.get().t, fx); S.select([it.id]); })} title={t("fxAddD")}>
      <canvas ref={ref} width={140} height={78} className="tprev" /><span>{t("fx_" + fx)}</span>
    </button>
  );
}
function EffectsPanel() {
  const t = useE();
  return (
    <div className="stack">
      <p className="mu small">{t("fxIntro")}</p>
      <Tiles cols={2}>{FX_LIST.map(fx => <FxTile key={fx} fx={fx} />)}</Tiles>
    </div>
  );
}
