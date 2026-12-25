// The timeline: a ruler with one playhead, a row per track (video, sound, titles, captions, effects) with its icon and
// switches, and the items as blocks that can be moved (also to another track), trimmed at either edge, split and removed.
// Files can be dropped straight onto a track. Ctrl + wheel zooms around the pointer, the buttons fit everything or the selection.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Item, Project, Track, TrackKind } from "../types";
import * as Mo from "../model";
import * as S from "../store";
import * as PB from "../playback";
import * as M from "../media";
import { I, KIND_ICON } from "./icons";
import { IconBtn, tc, useE } from "./controls";
import { importFiles, splitNow, duplicate } from "../Editor";
import { useToast } from "../../components/ui";
// @ts-ignore engine module
import { warnings } from "@engine/captions.js";

const HEAD = 150, RULER = 26;
const ROW_H: Record<TrackKind, number> = { video: 58, audio: 46, text: 34, captions: 38, fx: 28 };
type Drag = { kind: "move" | "start" | "end"; ids: string[]; dx: number; track?: string; ok: boolean; guide?: number | null; slot?: number };
const ticksFor = (z: number) => { for (const s of [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]) if (s * z >= 70) return s; return 1200; };

export default function Timeline() {
  const t = useE(), toast = useToast();
  const p = S.useEd(v => v.p), sel = S.useEd(v => v.sel), zoom = S.useEd(v => v.zoom), snap = S.useEd(v => v.snap), tool = S.useEd(v => v.tool), mark = S.useEd(v => v.mark);
  const scroll = useRef<HTMLDivElement>(null), [drag, setDrag] = useState<Drag | null>(null), [menu, setMenu] = useState<{ x: number; y: number; id: string; at: number } | null>(null);
  const [rangeDrag, setRangeDrag] = useState<[number, number] | null>(null), [h, setH] = useState(() => +(localStorage.getItem("ss31_tlh") || 0) || 260);
  const dur = Mo.duration(p), width = Math.max(800, (dur + 30) * zoom);
  const toX = (s: number) => s * zoom, toT = (clientX: number) => { const el = scroll.current!; return Math.max(0, (clientX - el.getBoundingClientRect().left + el.scrollLeft - HEAD) / zoom); };
  const capWarn = useMemo(() => {
    const tr = p.tracks.find(x => x.kind === "captions"); if (!tr) return new Set<string>();
    const segs = tr.items.map(i => ({ s: i.start, e: Mo.end(i), tr: Mo.captionText(p, i) || i.src || "" }));
    const w = warnings(segs) as string[][], out = new Set<string>();
    w.forEach((codes, k) => { if (codes.some(c => c !== "empty") && tr.items[k]) out.add(tr.items[k].id); });
    return out;
  }, [p]);

  // the zoom keeps the time under the pointer (or the playhead) in place
  const zoomTo = (z: number, clientX?: number) => {
    const el = scroll.current; if (!el) return;
    z = Math.max(2, Math.min(800, z));
    const r = el.getBoundingClientRect(), x = clientX != null ? clientX - r.left - HEAD : toX(S.clock.get().t) - el.scrollLeft;
    const at = (el.scrollLeft + x) / zoom;
    S.ed.set({ zoom: z });
    requestAnimationFrame(() => { el.scrollLeft = Math.max(0, at * z - x); });
  };
  const fitAll = () => { const el = scroll.current; if (el) zoomTo(Math.max(2, (el.clientWidth - HEAD - 40) / Math.max(1, dur))); requestAnimationFrame(() => { if (scroll.current) scroll.current.scrollLeft = 0; }); };
  const fitSel = () => {
    const its = sel.map(id => Mo.findItem(p, id)?.item).filter(Boolean) as Item[]; const el = scroll.current;
    if (!its.length || !el) return;
    const a = Math.min(...its.map(i => i.start)), b = Math.max(...its.map(Mo.end)), z = Math.max(2, Math.min(800, (el.clientWidth - HEAD - 80) / Math.max(0.2, b - a)));
    S.ed.set({ zoom: z }); requestAnimationFrame(() => { el.scrollLeft = Math.max(0, a * z - 40); });
  };
  useEffect(() => {
    const el = scroll.current; if (!el) return;
    const w = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomTo(S.ed.get().zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX); } };
    el.addEventListener("wheel", w, { passive: false }); return () => el.removeEventListener("wheel", w);
  });
  // the first time a project is shown, everything fits
  const fitted = useRef("");
  useLayoutEffect(() => { if (fitted.current !== p.id && dur > 0) { fitted.current = p.id; fitAll(); } });
  // while playing, the view follows the playhead
  useEffect(() => S.clock.sub(() => {
    const { t: now, playing } = S.clock.get(), el = scroll.current; if (!el || !playing) return;
    const x = now * S.ed.get().zoom; if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - HEAD - 60) el.scrollLeft = Math.max(0, x - 60);
  }), []);

  const tracks = p.tracks;
  const rowOf = (clientY: number) => {
    const el = scroll.current!, y = clientY - el.getBoundingClientRect().top + el.scrollTop - RULER;
    let acc = 0; for (const tr of tracks) { acc += ROW_H[tr.kind]; if (y < acc) return tr; } return null;
  };
  const tol = () => 8 / zoom;

  function startItem(e: React.PointerEvent, tr: Track, it: Item, edge?: "start" | "end") {
    if (e.button === 2) return;
    e.stopPropagation();
    const at = toT(e.clientX);
    if (tool === "split" && !edge) { S.edit("split", pr => { const b = Mo.splitItem(pr, it.id, at); if (b) S.select([b.id]); }); return; }
    const multi = e.shiftKey || e.ctrlKey || e.metaKey;
    let ids = sel.includes(it.id) ? sel : [it.id];
    if (multi) { ids = sel.includes(it.id) ? sel.filter(x => x !== it.id) : [...sel, it.id]; S.select(ids); return; }
    S.select(ids);
    if (tr.locked) return;
    const x0 = e.clientX, y0 = e.clientY, grabOff = at - it.start;
    const pts = Mo.snapPoints(p, ids, S.clock.get().t);
    let moved = false, cur: Drag = { kind: edge || "move", ids, dx: 0, ok: true };
    const mv = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3 && Math.abs(ev.clientY - y0) < 3) return;
      moved = true;
      const now = toT(ev.clientX);
      if (edge) {
        let to = now; let guide: number | null = null;
        if (S.ed.get().snap) { const s = Mo.snap(to, pts, tol()); if (s !== to) guide = s; to = s; }
        cur = { kind: edge, ids: [it.id], dx: edge === "start" ? to - it.start : to - Mo.end(it), ok: true, guide };
      } else {
        let ns = now - grabOff, guide: number | null = null;
        if (S.ed.get().snap) { const a = Mo.snap(ns, pts, tol()), b = Mo.snap(ns + it.dur, pts, tol()) - it.dur; if (a !== ns) { guide = a; ns = a; } else if (Math.abs(b - ns) > 1e-9 && Math.abs(b - ns) < tol()) { ns = b; guide = b + it.dur; } }
        const row = ids.length === 1 ? rowOf(ev.clientY) : null;
        const main = Mo.mainTrack(p);
        if (tr === main && ids.length === 1) {
          // a clip of the main track changes its place in the order; the line shows where it will go
          const slot = Mo.mainSlot(p, now, it.id);
          cur = { kind: "move", ids, dx: 0, track: tr.id, ok: true, guide: slot.at, slot: slot.index };
        } else {
          const okRow = row && (row.kind === tr.kind) && !row.locked && row !== main ? row.id : tr.id;
          cur = { kind: "move", ids, dx: Math.max(-it.start, ns - it.start), track: okRow, ok: true, guide };
        }
      }
      setDrag({ ...cur });
    };
    const up = () => {
      removeEventListener("pointermove", mv); removeEventListener("pointerup", up);
      setDrag(null);
      if (!moved) { if (!edge) PB.seekTo(at); return; }
      const onMain = tr === Mo.mainTrack(p);
      if (edge) S.edit("trim", pr => (onMain ? Mo.trimMain : Mo.trimItem)(pr, it.id, edge, edge === "start" ? it.start + cur.dx : Mo.end(it) + cur.dx));
      else if (onMain && cur.slot != null) { const slot = cur.slot; S.edit("move", pr => Mo.reorderMain(pr, it.id, slot)); }
      else S.edit("move", pr => {
        // several items move together by the same time; one item can also go to another track of its kind
        const order = [...ids].sort((a, b) => (cur.dx > 0 ? -1 : 1) * ((Mo.findItem(pr, a)?.item.start || 0) - (Mo.findItem(pr, b)?.item.start || 0)));
        let fail = 0;
        for (const id of order) { const f = Mo.findItem(pr, id); if (f && !Mo.moveItem(pr, id, f.item.start + cur.dx, ids.length === 1 ? cur.track : undefined)) fail++; }
        if (fail) toast(t("noRoom"));
      });
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  }
  function startLane(e: React.PointerEvent, tr?: Track) {
    if (e.button !== 0) return;
    const at = toT(e.clientX);
    if (tool === "range" || e.altKey) {
      setRangeDrag([at, at]);
      const mv = (ev: PointerEvent) => setRangeDrag([at, toT(ev.clientX)]);
      const up = (ev: PointerEvent) => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); setRangeDrag(null); const b = toT(ev.clientX); if (Math.abs(b - at) > 0.05) S.ed.set({ mark: [Math.min(at, b), Math.max(at, b)] }); };
      addEventListener("pointermove", mv); addEventListener("pointerup", up); return;
    }
    S.select([]); scrub(e); void tr;
  }
  function scrub(e: React.PointerEvent) {
    PB.seekTo(toT(e.clientX));
    const mv = (ev: PointerEvent) => PB.seekTo(toT(ev.clientX));
    const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  }
  async function onDrop(e: React.DragEvent, tr: Track) {
    e.preventDefault(); e.stopPropagation();
    const at = toT(e.clientX), mid = e.dataTransfer.getData("text/x-ss-media"), fx = e.dataTransfer.getData("text/x-ss-fx");
    if (mid) { const m = p.media.find(x => x.id === mid); if (m) S.edit("addMedia", pr => { const main = Mo.mainTrack(pr); const t2 = pr.tracks.find(x => x.id === tr.id); const it = m.kind !== "audio" && t2 && t2 !== main && t2.kind === "video" ? Mo.coverWith(pr, m, at, at + (m.kind === "image" ? Mo.IMAGE_DUR : m.dur)) : Mo.addMedia(pr, m, at, { trackId: tr.id }); S.select([it.id]); }); return; }
    if (fx) { S.edit("addFx", pr => { const it = Mo.addFx(pr, at, fx); S.select([it.id]); }); return; }
    if (e.dataTransfer.files.length) await importFiles(Array.from(e.dataTransfer.files), toast, t, at, tr.id);
  }
  const setTrack = (id: string, f: (tr: Track) => void, label: string) => S.edit(label, pr => { const tr = pr.tracks.find(x => x.id === id); if (tr) f(tr); });
  const addTrack = (k: TrackKind) => S.edit("addTrack", pr => { Mo.addTrack(pr, k); });

  // where an item is drawn while it is dragged
  const shown = (tr: Track, it: Item) => {
    if (!drag || !drag.ids.includes(it.id)) return { s: it.start, d: it.dur, tr: tr.id };
    if (drag.kind === "move") return { s: it.start + drag.dx, d: it.dur, tr: drag.track && drag.ids.length === 1 ? drag.track : tr.id };

    if (drag.kind === "start") { const s = Math.min(Mo.end(it) - Mo.MIN_ITEM, Math.max(0, it.start + drag.dx)); return { s, d: Mo.end(it) - s, tr: tr.id }; }
    return { s: it.start, d: Math.max(Mo.MIN_ITEM, Math.min(Mo.maxDur(p, it), it.dur + drag.dx)), tr: tr.id };
  };
  const tick = ticksFor(zoom), ticks: number[] = []; for (let s = 0; s <= dur + 30; s += tick) ticks.push(+s.toFixed(3));
  const markShown = rangeDrag ? [Math.min(...rangeDrag), Math.max(...rangeDrag)] : mark;
  const allItems = tracks.flatMap(tr => tr.items.map(it => ({ tr, it })));
  const resize = (e: React.PointerEvent) => {
    const y0 = e.clientY, h0 = h;
    const mv = (ev: PointerEvent) => { const v = Math.max(150, Math.min(innerHeight * 0.7, h0 - (ev.clientY - y0))); setH(v); };
    const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); try { localStorage.setItem("ss31_tlh", String(Math.round(h))); } catch { /* fine */ } };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  };
  return (
    <div className="tl" style={{ height: h }} onContextMenu={e => e.preventDefault()}>
      <div className="tl-grip" onPointerDown={resize} title={t("tlResize")} />
      <div className="tl-bar">
        <div className="seg-tools" role="radiogroup" aria-label={t("tools")}>
          <IconBtn n="pointer" title={t("toolSelect") + " (Esc)"} on={tool === "select"} onClick={() => S.ed.set({ tool: "select" })} />
          <IconBtn n="split" title={t("toolSplit") + " (S)"} on={tool === "split"} onClick={() => S.ed.set({ tool: tool === "split" ? "select" : "split" })} />
          <IconBtn n="range" title={t("toolRange") + " (I / O)"} on={tool === "range"} onClick={() => S.ed.set({ tool: tool === "range" ? "select" : "range" })} />
        </div>
        <IconBtn n="split" className="lab" title={t("splitAtHead")} onClick={splitNow} s={15} />
        <IconBtn n="magnet" title={t("snapping") + " (M)"} on={snap} onClick={() => S.ed.set({ snap: !snap })} />
        <AddTrack onAdd={addTrack} />
        {mark && (
          <div className="tl-mark-acts rise">
            <span className="chip acc">{tc(mark[0])} – {tc(mark[1])}</span>
            <button className="btn sm" onClick={() => { S.edit("removeRange", pr => Mo.removeRange(pr, mark[0], mark[1])); S.ed.set({ mark: null }); PB.seekTo(mark[0]); }} title={t("removePartD")}><I n="range" s={14} />{t("removePart")}</button>
            <button className="btn sm" onClick={() => S.edit("range", pr => { pr.range = [mark[0], mark[1]]; })} title={t("exportPartD")}><I n="download" s={14} />{t("exportPart")}</button>
            <button className="ib" onClick={() => S.ed.set({ mark: null })} aria-label={t("close")}><I n="x" s={14} /></button>
          </div>
        )}
        {p.range && !mark && <span className="chip acc">{t("exportOnly", tc(p.range[0]), tc(p.range[1]))}<button className="ib xs" onClick={() => S.edit("range", pr => { pr.range = null; })} aria-label={t("close")}><I n="x" s={12} /></button></span>}
        <span className="grow" />
        {sel.length > 0 && <span className="mu small">{t("selected", sel.length)}</span>}
        <Clock />
        <div className="zoom">
          <IconBtn n="zout" title={t("zoomOut") + " (−)"} onClick={() => zoomTo(zoom / 1.4)} />
          <input type="range" min={0} max={1} step={0.001} value={Math.log(zoom / 2) / Math.log(400)} onChange={e => zoomTo(2 * Math.pow(400, +e.target.value))} aria-label={t("zoom")} onWheel={e => e.currentTarget.blur()} />
          <IconBtn n="zin" title={t("zoomIn") + " (+)"} onClick={() => zoomTo(zoom * 1.4)} />
          <IconBtn n="fit" title={t("fitAll")} onClick={fitAll} />
          <IconBtn n="focus" title={t("fitSel")} onClick={fitSel} disabled={!sel.length} />
        </div>
      </div>
      <div className={"tl-scroll tool-" + tool} ref={scroll}>
        <div className="tl-grid" style={{ width: width + HEAD }}>
          <div className="tl-corner" style={{ height: RULER }}><span className="mu small">{tc(dur)}</span></div>
          <div className="tl-ruler" style={{ height: RULER, width }} onPointerDown={scrub}>
            {ticks.map(s => <span key={s} className="tick" style={{ left: toX(s) }}><i>{tc(s, tick < 1 ? 1 : 0).replace(/,0$/, "")}</i></span>)}
            {p.range && <span className="rng" style={{ left: toX(p.range[0]), width: toX(p.range[1] - p.range[0]) }} />}
          </div>
          {tracks.map(tr => (
            <Row key={tr.id} tr={tr} p={p} h={ROW_H[tr.kind]} width={width} t={t} isMain={tr === Mo.mainTrack(p)}
              onLane={e => startLane(e, tr)} onDrop={e => onDrop(e, tr)} setTrack={setTrack}>
              {allItems.filter(x => shown(x.tr, x.it).tr === tr.id).map(({ tr: tr0, it }) => {
                const sh = shown(tr0, it);
                return <Block key={it.id} p={p} tr={tr0} it={it} x={toX(sh.s)} w={Math.max(4, toX(sh.d))} zoom={zoom} sel={sel.includes(it.id)} warn={capWarn.has(it.id)} dragging={!!drag && drag.ids.includes(it.id)}
                  onDown={(e, edge) => startItem(e, tr0, it, edge)} onMenu={e => { e.preventDefault(); if (!sel.includes(it.id)) S.select([it.id]); setMenu({ x: e.clientX, y: e.clientY, id: it.id, at: toT(e.clientX) }); }} />;
              })}
            </Row>
          ))}
          <div className="tl-add-row" style={{ paddingLeft: HEAD }} onDragOver={e => e.preventDefault()} onDrop={async e => { e.preventDefault(); if (e.dataTransfer.files.length) await importFiles(Array.from(e.dataTransfer.files), toast, t, toT(e.clientX)); }}>
            <span className="mu small"><I n="upload" s={14} /> {t("dropHere")}</span>
          </div>
          <Playhead zoom={zoom} />
          {drag && drag.guide != null && <span className="tl-guide" style={{ left: HEAD + toX(drag.guide) }} />}
          {markShown && <span className="tl-markbox" style={{ left: HEAD + toX(markShown[0]), width: toX(markShown[1] - markShown[0]) }} />}
        </div>
      </div>
      {menu && <Menu {...menu} onClose={() => setMenu(null)} />}
    </div>
  );
}

function Clock() { const t = S.useClock(c => c.t); return <span className="tl-clock">{tc(t, 2)}</span>; }
function Playhead({ zoom }: { zoom: number }) { const t = S.useClock(c => c.t); return <span className="tl-head" style={{ transform: `translateX(${HEAD + t * zoom}px)` }}><i /></span>; }

function AddTrack({ onAdd }: { onAdd: (k: TrackKind) => void }) {
  const t = useE(), [open, setOpen] = useState(false);
  useEffect(() => { if (!open) return; const c = () => setOpen(false); setTimeout(() => addEventListener("click", c, { once: true })); return () => removeEventListener("click", c); }, [open]);
  return (
    <div className="dd">
      <button className="btn sm ghost" onClick={() => setOpen(!open)}><I n="plus" s={14} />{t("addTrack")}</button>
      {open && <div className="dd-menu rise">{(["video", "audio", "text", "fx"] as TrackKind[]).map(k => <button key={k} onClick={() => onAdd(k)}><I n={KIND_ICON[k]} s={15} />{t("track_" + k)}</button>)}</div>}
    </div>
  );
}

function Row({ tr, p, h, width, t, isMain, children, onLane, onDrop, setTrack }: { tr: Track; p: Project; h: number; width: number; t: (k: string, ...a: any[]) => string; isMain: boolean; children: React.ReactNode; onLane: (e: React.PointerEvent) => void; onDrop: (e: React.DragEvent) => void; setTrack: (id: string, f: (tr: Track) => void, l: string) => void }) {
  const [hot, setHot] = useState(false);
  const label = tr.kind === "captions" ? t("track_captions") : isMain ? t("mainTrackName") : tr.name;
  return (
    <>
      <div className={"tl-hd k-" + tr.kind + (tr.hidden ? " off" : "")} style={{ height: h }}>
        <I n={KIND_ICON[tr.kind]} s={15} className="k-ic" />
        <span className="tl-hd-n" title={label}>{label}</span>
        {tr.kind !== "audio" && <IconBtn n={tr.hidden ? "eyeoff" : "eye"} s={14} title={tr.hidden ? t("showTrack") : t("hideTrack")} on={tr.hidden} onClick={() => setTrack(tr.id, x => { x.hidden = !x.hidden; }, "trackSet")} />}
        {(tr.kind === "audio" || tr.kind === "video") && <IconBtn n={tr.muted ? "mute" : "vol"} s={14} title={tr.muted ? t("unmute") : t("mute")} on={tr.muted} onClick={() => setTrack(tr.id, x => { x.muted = !x.muted; }, "trackSet")} />}
        <IconBtn n={tr.locked ? "lock" : "unlock"} s={14} title={tr.locked ? t("unlockTrack") : t("lockTrack")} on={tr.locked} onClick={() => setTrack(tr.id, x => { x.locked = !x.locked; }, "trackSet")} />
      </div>
      <div className={"tl-lane k-" + tr.kind + (hot ? " hot" : "") + (tr.locked ? " locked" : "")} style={{ height: h, width }} onPointerDown={onLane}
        onDragOver={e => { e.preventDefault(); setHot(true); }} onDragLeave={() => setHot(false)} onDrop={e => { setHot(false); onDrop(e); }}>
        {children}
        {!tr.items.length && <span className="tl-empty mu small">{tr.kind === "captions" ? t("noCaptionsYet") : isMain ? t("mainEmpty") : t("emptyTrack")}</span>}
      </div>
      {void p}
    </>
  );
}

function Wave({ id, from, len, w, h }: { id: string; from: number; len: number; w: number; h: number }) {
  const ref = useRef<HTMLCanvasElement>(null), p = S.useEd(v => v.p);
  useEffect(() => {
    const m = p.media.find(x => x.id === id); if (!m) return;
    let live = true;
    M.peaksOf(m).then(pk => {
      const c = ref.current; if (!live || !c || !pk) return;
      const cw = Math.max(1, Math.min(3000, Math.round(w))); c.width = cw; c.height = h;
      const g = c.getContext("2d")!; g.clearRect(0, 0, cw, h); g.fillStyle = getComputedStyle(c).color;
      const a = from * M.PEAK_RATE, b = (from + len) * M.PEAK_RATE;
      for (let x = 0; x < cw; x++) { const i0 = Math.floor(a + (b - a) * x / cw), i1 = Math.max(i0 + 1, Math.floor(a + (b - a) * (x + 1) / cw)); let mx = 0; for (let i = i0; i < i1 && i < pk.length; i++) mx = Math.max(mx, pk[i]); const bh = Math.max(1, mx * h * 0.92); g.fillRect(x, (h - bh) / 2, 1, bh); }
    });
    return () => { live = false; };
  }, [id, from, len, w, h, p.media]);
  return <canvas ref={ref} className="wave" style={{ height: h }} />;
}

function Block({ p, tr, it, x, w, zoom, sel, warn, dragging, onDown, onMenu }: { p: Project; tr: Track; it: Item; x: number; w: number; zoom: number; sel: boolean; warn: boolean; dragging: boolean; onDown: (e: React.PointerEvent, edge?: "start" | "end") => void; onMenu: (e: React.MouseEvent) => void }) {
  const t = useE(), m = Mo.mediaOf(p, it.media);
  const label = it.text != null && it.kind !== "sticker" ? it.text : it.src != null || it.trs ? Mo.captionText(p, it) || it.src || "" : it.fx ? t("fx_" + it.fx) : it.st ? t("st_" + it.st) : (m ? m.name : it.name || "");
  const h = ROW_H[tr.kind] - 6, missing = m && !M.has(m.id);
  const style: React.CSSProperties = { left: x, width: w };
  if (m && m.kind !== "audio" && m.thumb) { style.backgroundImage = `url(${m.thumb})`; }
  const cls = "blk k-" + (m ? m.kind : tr.kind) + (sel ? " sel" : "") + (dragging ? " drag" : "") + (warn ? " warn" : "") + (missing ? " missing" : "");
  return (
    <div className={cls} style={style} onPointerDown={e => onDown(e)} onContextMenu={onMenu} onDoubleClick={() => { S.select([it.id]); S.ed.set({ panel: tr.kind === "captions" ? "captions" : S.ed.get().panel }); }} title={label}>
      <span className="edge l" onPointerDown={e => onDown(e, "start")} />
      {m && m.hasAudio && m.kind !== "image" && w > 24 && <Wave id={m.id} from={it.in || 0} len={it.dur * (it.speed || 1)} w={w} h={m.kind === "audio" ? h - 14 : 16} />}
      <span className="blk-t">{m && <I n={m.kind === "image" ? "image" : m.kind === "audio" ? "audio" : "video"} s={12} />}{missing && <I n="warn" s={12} />}<span>{label}</span>{it.speed && it.speed !== 1 ? <em>{it.speed}×</em> : null}{it.removeBg ? <em><I n="person" s={11} /></em> : null}</span>
      {(it.fadeIn || 0) > 0 && <span className="fade in" style={{ width: Math.min(w / 2, (it.fadeIn || 0) * zoom) }} />}
      {(it.fadeOut || 0) > 0 && <span className="fade out" style={{ width: Math.min(w / 2, (it.fadeOut || 0) * zoom) }} />}
      <span className="edge r" onPointerDown={e => onDown(e, "end")} />
    </div>
  );
}

function Menu({ x, y, id, at, onClose }: { x: number; y: number; id: string; at: number; onClose: () => void }) {
  const t = useE(), toast = useToast(), file = useRef<HTMLInputElement>(null);
  useEffect(() => { const c = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest(".ctx")) onClose(); }; setTimeout(() => { addEventListener("pointerdown", c); }); const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => { removeEventListener("pointerdown", c); removeEventListener("keydown", k); }; }, [onClose]);
  const run = (f: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); f(); onClose(); };
  const v = S.ed.get(), sel = v.sel.length ? v.sel : [id], f = Mo.findItem(v.p, id), m = f && Mo.mediaOf(v.p, f.item.media);
  const visual = !!m && m.kind !== "audio", main = !!f && f.track === Mo.mainTrack(v.p);
  const canDetach = !!m && m.kind === "video" && m.hasAudio && !f!.item.detached;
  return (
    <div className="ctx rise" style={{ left: Math.min(x, innerWidth - 250), top: Math.min(y, innerHeight - 330) }}>
      <input ref={file} type="file" hidden accept="image/*,video/*" onChange={async e => {
        const fl = e.target.files && e.target.files[0]; e.target.value = ""; if (!fl || !f) return;
        const md = await M.importFile(fl).catch(() => null); if (!md) { toast(t("cantOpen", fl.name)); return; }
        const a = Math.max(f.item.start, Math.min(at, Mo.end(f.item) - 0.5)), b = Mo.end(f.item);
        S.edit("cover", pr => { const it = Mo.coverWith(pr, md, a, b); S.select([it.id]); });
        onClose();
      }} />
      <button onClick={run(() => S.edit("split", pr => { Mo.splitItem(pr, id, at); }))}><I n="split" s={15} />{t("splitHere")}<kbd>S</kbd></button>
      {canDetach && <button onClick={run(() => S.edit("detach", pr => { const a = Mo.detachAudio(pr, id); if (a) S.select([a.id]); }))}><I n="audio" s={15} />{t("detachAudio")}</button>}
      {visual && main && <button onClick={e => { e.stopPropagation(); file.current && file.current.click(); }}><I n="image" s={15} />{t("coverWith")}</button>}
      {f && <button onClick={run(() => { S.edit("clip", pr => { Mo.addClip(pr, f.item.start, Mo.end(f.item), m ? m.name : undefined); }); S.ed.set({ panel: "clips" }); toast(t("clipAdded")); })}><I n="range" s={15} />{t("makeClip")}</button>}
      <button onClick={run(duplicate)}><I n="dup" s={15} />{t("duplicate")}<kbd>Ctrl D</kbd></button>
      <button className="bad" onClick={run(() => S.edit("delete", pr => Mo.deleteAny(pr, sel, false)))}><I n="trash" s={15} />{main ? t("deleteMain") : t("delete")}<kbd>Del</kbd></button>
    </div>
  );
}
