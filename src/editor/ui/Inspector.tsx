// The settings of what is selected, on the right. With nothing selected: the project (format, background, app zones).
// A caption shows "this caption" and "all captions" apart, so it is always clear what a change affects.
import { useEffect, useRef, useState } from "react";
import type { Item, Project, TextStyle, Track } from "../types";
import * as Mo from "../model";
import * as S from "../store";
import * as PB from "../playback";
import * as M from "../media";
import { I, KIND_ICON } from "./icons";
import { ColorField, Choice, IconBtn, Section, Slider, TimeField, Toggle, Tiles, useE } from "./controls";
import { bgState, initBg, onBgChange, bgError } from "../bgremove";
import { LANGS } from "../speech";
// @ts-ignore engine module
import * as Sc from "@engine/scene.js";
// @ts-ignore engine module
import { WEB_FONTS, SYSTEM_FONTS, ensureFont } from "@engine/ui/fontpick.js";

export const FONTS: string[] = [...WEB_FONTS, ...SYSTEM_FONTS];
const SW = ["#FFFFFF", "#000000", "#FFE600", "#22D3EE", "#7C3AED", "#F43F5E"];
const set = (id: string, label: string, f: (i: Item, p: Project) => void) => S.edit(label, p => { const x = Mo.findItem(p, id); if (x) f(x.item, p); });

export function FontSelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="ctl choice"><span className="ctl-l">{label}</span>
      <select value={value} style={{ fontFamily: `"${value}"` }} onChange={e => { ensureFont(e.target.value); onChange(e.target.value); }}>
        {FONTS.map(f => <option key={f} value={f} style={{ fontFamily: `"${f}"` }}>{f}</option>)}
      </select>
    </label>
  );
}

export default function Inspector() {
  const t = useE(), p = S.useEd(v => v.p), sel = S.useEd(v => v.sel);
  const f = sel.length === 1 ? Mo.findItem(p, sel[0]) : null;
  let body: React.ReactNode, title = t("project"), icon = "layers";
  if (sel.length > 1) { title = t("selected", sel.length); body = <Multi ids={sel} />; }
  else if (f) {
    const m = Mo.mediaOf(p, f.item.media), k = f.track.kind;
    icon = m ? m.kind : KIND_ICON[k];
    title = k === "captions" ? t("caption") : k === "text" ? (f.item.kind === "sticker" ? t("element") : f.item.kind === "image" ? t("logo") : t("title")) : k === "fx" ? t("effect") : m ? (m.kind === "image" ? t("picture") : m.kind === "audio" ? t("sound") : t("video")) : t("item");
    body = k === "captions" ? <CaptionItem p={p} it={f.item} /> : k === "text" ? <TextItem it={f.item} /> : k === "fx" ? <FxItem it={f.item} /> : <MediaItem p={p} it={f.item} tr={f.track} />;
  } else body = <ProjectPanel p={p} />;
  return (
    <aside className="insp" aria-label={t("inspector")}>
      <div className="insp-h"><I n={icon} s={16} /><b>{title}</b><span className="grow" />{f && <IconBtn n="trash" s={15} title={t("delete") + " (Del)"} onClick={() => S.edit("delete", pr => Mo.deleteItems(pr, [f.item.id]))} />}{(f || sel.length > 1) && <IconBtn n="x" s={15} title={t("deselect") + " (Esc)"} onClick={() => S.select([])} />}</div>
      <div className="insp-b" key={sel.join(",")}>{body}</div>
    </aside>
  );
}

function Timing({ it }: { it: Item }) {
  const t = useE();
  return (
    <Section title={t("timing")} icon="speed">
      <div className="two">
        <TimeField label={t("startAt")} value={it.start} onChange={v => S.edit("move", p => { Mo.moveItem(p, it.id, v); })} />
        <TimeField label={t("length")} value={it.dur} onChange={v => S.edit("trim", p => Mo.trimItem(p, it.id, "end", it.start + v))} />
      </div>
      <div className="row"><button className="btn sm ghost" onClick={() => PB.seekTo(it.start)}><I n="start" s={14} />{t("goStart")}</button><button className="btn sm ghost" onClick={() => S.edit("trim", p => Mo.trimItem(p, it.id, "end", S.clock.get().t))} title={t("endHereD")}>{t("endHere")}</button></div>
    </Section>
  );
}

function MediaItem({ p, it, tr }: { p: Project; it: Item; tr: Track }) {
  const t = useE(), m = Mo.mediaOf(p, it.media)!, rep = useRef<HTMLInputElement>(null);
  const [bg, setBg] = useState(bgState());
  useEffect(() => onBgChange(() => setBg(bgState())), []);
  if (!m) return <p className="mu">{t("noMedia")}</p>;
  const visual = m.kind !== "audio", main = tr === Mo.mainTrack(p);
  return (
    <>
      <input ref={rep} type="file" hidden accept={m.kind === "audio" ? "audio/*,video/*" : m.kind === "image" ? "image/*" : "video/*"} onChange={async e => {
        const file = e.target.files && e.target.files[0]; e.target.value = ""; if (!file) return;
        const nm = await M.importFile(file).catch(() => null); if (!nm) return;
        // the new file takes the place of the old one; position, effects, animation and sound settings stay
        S.edit("replace", pr => { if (!pr.media.some(x => x.id === nm.id)) pr.media.push(nm); const x = Mo.findItem(pr, it.id); if (x) { x.item.media = nm.id; x.item.name = nm.name; x.item.in = Math.min(x.item.in || 0, Math.max(0, nm.dur - 0.5)); if (nm.kind !== "image") x.item.dur = Math.min(x.item.dur, Math.max(Mo.MIN_ITEM, nm.dur - (x.item.in || 0))); } });
      }} />
      <div className="media-card"><span className="thumb" style={m.thumb ? { backgroundImage: `url(${m.thumb})` } : undefined}>{!m.thumb && <I n={m.kind} s={22} />}</span>
        <span><b title={m.name}>{m.name}</b><span className="mu small">{m.w ? m.w + "×" + m.h + " · " : ""}{m.dur ? m.dur.toFixed(1).replace(".", ",") + " s" : t("picture")}</span>
          {m.credit && <a className="mu small credit" href={m.page} target="_blank" rel="noreferrer">{t("author")}: {m.credit}</a>}</span>
        <button className="btn sm" onClick={() => rep.current && rep.current.click()} title={t("replaceD")}><I n="replace" s={14} />{t("replace")}</button>
      </div>
      {visual && (
        <Section title={t("picture")} icon="image">
          <Choice label={t("fit")} value={it.fit || "contain"} onChange={v => set(it.id, "fit", i => { i.fit = v; })} options={[{ v: "contain", label: t("fitContain") }, { v: "cover", label: t("fitCover") }, { v: "fill", label: t("fitFill") }]} />
          <div className="row">
            <button className="btn sm" onClick={() => set(it.id, "place", i => { i.box = Mo.fullBox(); i.fit = "contain"; })}>{t("wholeFrame")}</button>
            <button className="btn sm" onClick={() => set(it.id, "place", i => { i.box = Mo.fullBox(); i.fit = "cover"; })}>{t("fillFrame")}</button>
            <IconBtn n="flip" title={t("flip")} on={!!it.flip} onClick={() => set(it.id, "flip", i => { i.flip = !i.flip; })} />
          </div>
          <Slider label={t("opacity")} value={it.opacity ?? 1} min={0} max={1} onChange={v => set(it.id, "opacity", i => { i.opacity = v; })} fmt={v => Math.round(v * 100) + " %"} />
          <Slider label={t("rounding")} value={it.radius || 0} min={0} max={1} onChange={v => set(it.id, "radius", i => { i.radius = v; })} fmt={v => Math.round(v * 100) + " %"} />
          <Slider label={t("rotation")} value={(it.box && it.box.rot) || 0} min={-180} max={180} step={1} unit="°" onChange={v => set(it.id, "rot", i => { i.box = { ...(i.box || Mo.fullBox()), rot: v }; })} />
          {!main && <p className="mu small">{t("overlayHint")}</p>}
        </Section>
      )}
      {visual && (
        <Section title={t("removeBg")} icon="person" open={!!it.removeBg}>
          <Toggle label={t("removeBgOn")} checked={!!it.removeBg} onChange={v => { if (v) initBg(); set(it.id, "removeBg", i => { i.removeBg = v; }); }} hint={t("removeBgD")} />
          <p className="mu small">{bg === "loading" ? t("bgLoading") : bg === "failed" ? t("bgFailed", bgError()) : t("removeBgD")}</p>
          {it.removeBg && main && <p className="mu small">{t("removeBgTip")}</p>}
        </Section>
      )}
      {visual && (
        <Section title={t("color")} icon="brand" open={!!it.filter && it.filter !== "none"}>
          <Tiles cols={4}>{(Sc.FILTER_IDS as string[]).map(id => <button key={id} className={"tile-f" + ((it.filter || "none") === id ? " on" : "")} onClick={() => set(it.id, "filter", i => { i.filter = id; })}>
            <span className="fprev" style={{ backgroundImage: m.thumb ? `url(${m.thumb})` : undefined, filter: Sc.filterCss(id, 1) || undefined }} /><span>{t("flt_" + id)}</span></button>)}</Tiles>
          {it.filter && it.filter !== "none" && <Slider label={t("strength")} value={it.filterAmt ?? 1} min={0} max={1} onChange={v => set(it.id, "filterAmt", i => { i.filterAmt = v; })} fmt={v => Math.round(v * 100) + " %"} />}
        </Section>
      )}
      {visual && (
        <Section title={t("motion")} icon="fx" open={!!(it.vin && it.vin !== "none") || !!(it.vout && it.vout !== "none") || (it.kb || "none") !== "none"}>
          <Choice label={t("animIn")} value={it.vin || "none"} onChange={v => set(it.id, "vin", i => { i.vin = v; })} options={(Sc.VID_ANIMS as string[]).map(v => ({ v, label: t("va_" + v) }))} />
          <Choice label={t("animOut")} value={it.vout || "none"} onChange={v => set(it.id, "vout", i => { i.vout = v; })} options={(Sc.VID_ANIMS as string[]).map(v => ({ v, label: t("va_" + v) }))} />
          <Choice label={t("slowZoom")} value={it.kb || "none"} onChange={v => set(it.id, "kb", i => { i.kb = v as any; })} options={[{ v: "none", label: t("none") }, { v: "in", label: t("kbIn") }, { v: "out", label: t("kbOut") }]} />
        </Section>
      )}
      {visual && (
        <Section title={t("crop")} icon="crop" open={false}>
          {(["l", "r", "t", "b"] as const).map(e => <Slider key={e} label={t("crop_" + e)} value={(it.crop && it.crop[e]) || 0} min={0} max={0.45} onChange={v => set(it.id, "crop", i => { i.crop = { l: 0, t: 0, r: 0, b: 0, ...(i.crop || {}), [e]: v }; })} fmt={v => Math.round(v * 100) + " %"} />)}
        </Section>
      )}
      {m.kind !== "image" && m.hasAudio && (
        <Section title={t("soundSec")} icon="vol">
          <Slider label={t("volume")} value={it.volume ?? 1} min={0} max={2} onChange={v => set(it.id, "volume", i => { i.volume = v; })} fmt={v => Math.round(v * 100) + " %"} />
          <Slider label={t("fadeIn")} value={it.fadeIn || 0} min={0} max={Math.min(10, it.dur / 2)} onChange={v => set(it.id, "fadeIn", i => { i.fadeIn = v; })} unit=" s" />
          <Slider label={t("fadeOut")} value={it.fadeOut || 0} min={0} max={Math.min(10, it.dur / 2)} onChange={v => set(it.id, "fadeOut", i => { i.fadeOut = v; })} unit=" s" />
        </Section>
      )}
      {m.kind !== "image" && (
        <Section title={t("speedSec")} icon="speed" open={(it.speed || 1) !== 1}>
          <div className="chips">{[0.5, 0.75, 1, 1.25, 1.5, 2].map(s => <button key={s} className={"chip" + ((it.speed || 1) === s ? " acc" : "")} onClick={() => set(it.id, "speed", (i, pr) => { const src = i.dur * (i.speed || 1); i.speed = s; i.dur = Math.max(Mo.MIN_ITEM, +(src / s).toFixed(3)); const x = Mo.findItem(pr, i.id); if (x) { const nxt = x.track.items.find(o => o.start > i.start); if (nxt && i.start + i.dur > nxt.start) i.dur = +(nxt.start - i.start).toFixed(3); } })}>{String(s).replace(".", ",")}×</button>)}</div>
        </Section>
      )}
      <Timing it={it} />
    </>
  );
}

export function TextStyleFields({ st, onChange, label = "" }: { st: TextStyle; onChange: (s: Partial<TextStyle>) => void; label?: string }) {
  const t = useE();
  return (
    <>
      <FontSelect label={t("font") + label} value={st.font} onChange={v => onChange({ font: v })} />
      <Slider label={t("size")} value={st.size} min={1} max={20} step={0.1} onChange={v => onChange({ size: v })} />
      <ColorField label={t("textColor")} value={st.color} onChange={v => onChange({ color: v })} swatches={SW} />
      <Slider label={t("outline")} value={st.outline} min={0} max={10} step={0.5} onChange={v => onChange({ outline: v })} />
      {st.outline > 0 && <ColorField label={t("outlineColor")} value={st.outlineColor} onChange={v => onChange({ outlineColor: v })} swatches={SW} />}
      <Toggle label={t("boxBehind")} checked={st.box} onChange={v => onChange({ box: v })} />
      {st.box && <><ColorField label={t("boxColor")} value={st.boxColor} onChange={v => onChange({ boxColor: v })} swatches={SW} /><Slider label={t("boxOpacity")} value={st.boxOpacity} min={0} max={1} onChange={v => onChange({ boxOpacity: v })} fmt={v => Math.round(v * 100) + " %"} /></>}
    </>
  );
}

function TextItem({ it }: { it: Item }) {
  const t = useE(), st = it.style || Mo.defaultTextStyle(), ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (it.kind !== "sticker" && ref.current && it.text === t("newTitle")) ref.current.select(); }, []);
  const upd = (s: Partial<TextStyle>) => set(it.id, "textStyle", i => { i.style = { ...(i.style || Mo.defaultTextStyle()), ...s }; });
  return (
    <>
      {it.kind !== "image" && <Section title={t("textSec")} icon="text">
        <textarea ref={ref} className="ta" rows={3} value={it.text || ""} onChange={e => set(it.id, "text", i => { i.text = e.target.value.slice(0, 300); })} placeholder={t("typeText")} onKeyDown={e => e.stopPropagation()} />
      </Section>}
      <Section title={t("look")} icon="brand"><TextStyleFields st={st} onChange={upd} /></Section>
      <Section title={t("position")} icon="align">
        <div className="chips">{[["top", 0.12], ["middle", 0.5], ["low", 0.72]].map(([k, y]) => <button key={k as string} className="chip" onClick={() => set(it.id, "place", i => { i.x = 0.5; i.y = y as number; })}>{t("pos_" + k)}</button>)}</div>
        <Slider label={t("rotation")} value={it.rot || 0} min={-180} max={180} step={1} unit="°" onChange={v => set(it.id, "rot", i => { i.rot = v; })} />
      </Section>
      <Section title={t("animation")} icon="fx">
        <Choice label={t("animIn")} value={it.anim || "none"} onChange={v => set(it.id, "anim", i => { i.anim = v; })} options={(Sc.TEXT_ANIMS as string[]).map(v => ({ v, label: t("ta_" + v) }))} />
        <Choice label={t("animOut")} value={it.out || "none"} onChange={v => set(it.id, "out", i => { i.out = v; })} options={(Sc.TEXT_OUTS as string[]).map(v => ({ v, label: t("ta_" + v) }))} />
        <button className="btn sm ghost" onClick={() => { PB.seekTo(it.start); PB.play(); }}><I n="play" s={13} />{t("seeAnim")}</button>
      </Section>
      <Timing it={it} />
    </>
  );
}

function CaptionItem({ p, it }: { p: Project; it: Item }) {
  const t = useE(), langs = p.captions.langs, own = it.own || {}, hasOwn = Object.keys(own).length > 0;
  const name = (c: string) => (LANGS.find(l => l[0] === c) || [c, c])[1];
  return (
    <>
      <div className="scope-note"><I n="cc" s={14} /><span>{t("thisCaptionNote")}</span><button className="btn sm ghost" onClick={() => S.ed.set({ panel: "captions" })}>{t("allCaptions")}</button></div>
      <Section title={t("captionText")} icon="text">
        <label className="ctl-l">{t("spoken")} ({p.captions.lang === "auto" ? t("auto") : name(p.captions.lang)})</label>
        <textarea className="ta" rows={2} value={it.src || ""} onChange={e => set(it.id, "capText", i => { i.src = e.target.value; })} onKeyDown={e => e.stopPropagation()} />
        {langs.map(l => (
          <div key={l}><label className="ctl-l">{name(l)}</label>
            <textarea className="ta" rows={2} value={(it.trs && it.trs[l]) || ""} onChange={e => set(it.id, "capText", i => { i.trs = { ...(i.trs || {}), [l]: e.target.value }; })} onKeyDown={e => e.stopPropagation()} /></div>
        ))}
        <div className="row">
          <button className="btn sm ghost" onClick={() => S.edit("split", pr => { Mo.splitItem(pr, it.id, Math.max(it.start + 0.2, Math.min(Mo.end(it) - 0.2, S.clock.get().t))); })}><I n="split" s={14} />{t("splitCaption")}</button>
          <button className="btn sm ghost" onClick={() => { PB.seekTo(it.start); PB.play(); }}><I n="play" s={13} />{t("listen")}</button>
        </div>
      </Section>
      <Section title={t("ownLook")} icon="brand" open={hasOwn}>
        <Toggle label={t("ownLookOn")} checked={hasOwn} onChange={v => set(it.id, "own", i => { i.own = v ? { textColor: "#FFE600" } : undefined; })} hint={t("ownLookD")} />
        {hasOwn && <>
          <ColorField label={t("textColor")} value={own.textColor || p.captions.style.textColor} onChange={v => set(it.id, "own", i => { i.own = { ...(i.own || {}), textColor: v }; })} swatches={SW} />
          <Slider label={t("size")} value={own.size ?? p.captions.style.size} min={1.2} max={14} step={0.1} onChange={v => set(it.id, "own", i => { i.own = { ...(i.own || {}), size: v }; })} />
          <Toggle label={t("boxBehind")} checked={!!own.box} onChange={v => set(it.id, "own", i => { i.own = { ...(i.own || {}), box: v }; })} />
        </>}
      </Section>
      <Timing it={it} />
    </>
  );
}

function FxItem({ it }: { it: Item }) {
  const t = useE();
  return (
    <>
      <Section title={t("effect")} icon="fx">
        <Choice label={t("kind")} value={it.fx || "vignette"} onChange={v => set(it.id, "fxKind", i => { i.fx = v; i.name = v; })} options={FX_LIST.map(v => ({ v, label: t("fx_" + v) }))} />
        <Slider label={t("strength")} value={it.amount ?? 0.7} min={0.05} max={1} onChange={v => set(it.id, "fxAmt", i => { i.amount = v; })} fmt={v => Math.round(v * 100) + " %"} />
        <p className="mu small">{t("fxRangeD")}</p>
      </Section>
      <Timing it={it} />
    </>
  );
}
export const FX_LIST = ["vignette", "grain", "vhs", "leak", "bars", "glitch", "shake", "zoom", "pulse", ...(Sc.FILTER_IDS as string[]).filter(x => x !== "none")];

function Multi({ ids }: { ids: string[] }) {
  const t = useE();
  return (
    <div className="stack">
      <p className="mu small">{t("multiD")}</p>
      <button className="btn" onClick={() => S.edit("delete", p => Mo.deleteItems(p, ids))}><I n="trash" s={15} />{t("delete")}</button>
      <button className="btn" onClick={() => S.edit("delete", p => Mo.deleteItems(p, ids, true))}><I n="range" s={15} />{t("deleteClose")}</button>
    </div>
  );
}

function ProjectPanel({ p }: { p: Project }) {
  const t = useE();
  return (
    <>
      <Section title={t("frame")} icon="layers">
        <p className="mu small">{t("fmt_" + p.format.replace(":", ""))}</p>
        <ColorField label={t("bgColor")} value={p.bg.color} onChange={v => S.edit("bg", pr => { pr.bg.color = v; })} swatches={["#000000", "#FFFFFF", "#111827", "#1E1B4B", "#F43F5E", "#FFE600"]} />
        <Toggle label={t("bgBlur")} checked={p.bg.blur} onChange={v => S.edit("bg", pr => { pr.bg.blur = v; })} hint={t("bgBlurD")} />
      </Section>
      {p.format === "9:16" && (
        <Section title={t("zonesT")} icon="zones">
          <Choice value={p.safe} onChange={v => S.edit("safe", pr => { pr.safe = v; })} options={(Sc.SAFE_IDS as string[]).map(v => ({ v, label: t("zone_" + v) }))} />
          <p className="mu small">{t("zonesD")}</p>
        </Section>
      )}
      <Section title={t("tips")} icon="help">
        <ul className="tips"><li>{t("tip1")}</li><li>{t("tip2")}</li><li>{t("tip3")}</li><li>{t("tip4")}</li></ul>
      </Section>
    </>
  );
}
