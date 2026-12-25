// Captions: made from the speech of the whole timeline (so cuts and several clips are heard as they will play), translated
// into any number of languages, styled once for all captions, checked for reading speed, and edited line by line.
import { useEffect, useMemo, useRef, useState } from "react";
import type { CaptionStyle } from "../types";
import * as Mo from "../model";
import * as S from "../store";
import * as PB from "../playback";
import { I } from "./icons";
import { Choice, ColorField, Modal, Section, Slider, Toggle, useE, tc } from "./controls";
import { FontSelect } from "./Inspector";
import { TextPreview } from "./Library";
import { runJob, useJob } from "../jobs";
import { bestEngine, getSet, setSet, listen, wordsToCaptions, alignSegs, LANGS, type EngineId } from "../speech";
import { translateCaptions } from "../translate";
import { mixAudio } from "../exporter";
import { useToast } from "../../components/ui";
// @ts-ignore engine module
import * as Cp from "@engine/captions.js";

const SW = ["#FFFFFF", "#000000", "#FFE600", "#22D3EE", "#7C3AED", "#F43F5E"];
const ANIMS = ["none", "fade", "pop", "bounce", "zoom", "slide", "karaoke", "words", "boxhl", "type", "slam", "rise"];
const name = (c: string) => (LANGS.find(l => l[0] === c) || [c, c])[1];

// the sound of the whole timeline at 16 kHz mono, for the recognition and the sync
export async function timelineAudio16(upd?: (w: string, f: number) => void) {
  const p = S.ed.get().p, d = Mo.duration(p);
  const buf = await mixAudio(p, 0, d, 16000);
  if (!buf) return null;
  const a = buf.getChannelData(0), b = buf.getChannelData(1), out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = (a[i] + b[i]) / 2;
  upd && upd("sound", 0.05);
  return out;
}
function parseSubs(text: string) {
  const out: { s: number; e: number; src: string }[] = [], tm = (x: string) => { const m = x.trim().replace(",", ".").match(/(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)/); return m ? (+(m[1] || 0)) * 3600 + +m[2] * 60 + +m[3] : NaN; };
  for (const block of text.replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = block.split("\n").filter(Boolean), k = lines.findIndex(l => l.includes("-->"));
    if (k < 0) continue;
    const [a, b] = lines[k].split("-->"), s = tm(a), e = tm(b);
    const txt = lines.slice(k + 1).join(" ").replace(/<[^>]+>/g, "").trim();
    if (Number.isFinite(s) && Number.isFinite(e) && e > s && txt) out.push({ s, e, src: txt });
  }
  return out;
}

export default function CaptionsPanel() {
  const t = useE(), toast = useToast(), p = S.useEd(v => v.p), job = useJob();
  const cap = Mo.captionTrack(p), has = !!cap && cap.items.length > 0;
  const [lang, setLang] = useState(p.captions.lang || "auto"), [ask, setAsk] = useState(false), [trOpen, setTrOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function make(engine?: EngineId) {
    setAsk(false);
    const r = await runJob(t("jobListen"), async (upd, signal) => {
      upd("sound", 0.01);
      const audio = await timelineAudio16(upd);
      if (!audio) throw new Error(t("noSound"));
      const res = await listen(audio, lang, (w, f) => upd(w, 0.05 + f * 0.9), signal, engine);
      const segs = wordsToCaptions(res.words, res.lang, audio, 0);
      return { segs, lang: res.lang, engine: res.engine, notes: res.notes };
    }).catch(e => { toast(e.message === "cancelled" ? t("cancelled") : t("problem", e.message)); return null; });
    if (!r) return;
    S.edit("captions", pr => Mo.setCaptions(pr, r.segs, r.lang));
    toast(t("capsMade", r.segs.length, t("eng_" + r.engine)));
    if (r.notes.length) setTimeout(() => toast(t("engFallback", r.notes.join("; "))), 3500);
  }
  async function start() {
    if (getSet().askEngine) { setAsk(true); return; }
    make();
  }
  async function translate(langs: string[]) {
    setTrOpen(false);
    for (const tg of langs) {
      const r = await runJob(t("jobTranslate", name(tg)), async (upd, signal) => translateCaptions(S.ed.get().p, tg, f => upd("translating", f), () => signal.aborted))
        .catch(e => { toast(t("problem", e.message)); return null; });
      if (!r) return;
      S.edit("translate", pr => { Mo.setTranslation(pr, tg, r.texts); pr.captions.show = tg; });
      if (r.empty) toast(t("trPartial", r.empty)); else toast(t("trDone", name(tg), r.used.join(", ") || "-"));
    }
    setSet({ lastLangs: langs });
  }
  async function sync() {
    const r = await runJob(t("jobSync"), async upd => { const a = await timelineAudio16(upd); if (!a) return null; const segs = Mo.captionSegs(S.ed.get().p, "src"); return { al: alignSegs(segs, a), segs }; });
    if (!r) { toast(t("noSound")); return; }
    if (!r.al || !r.al.ok) { toast(t("syncNone")); return; }
    S.edit("sync", pr => { const tr = Mo.captionTrack(pr); if (!tr) return; r.segs.forEach((g: any) => { const it = tr.items.find(i => i.id === g.id); if (it) { it.start = Math.max(0, +(+g.s).toFixed(3)); it.dur = Math.max(0.2, +(+g.e - +g.s).toFixed(3)); } }); });
    toast(t("synced", (Math.round(+r.al.shift * 100) / 100).toString().replace(".", ",")));
  }
  function fixWarn() {
    S.edit("fixWarn", pr => {
      const tr = Mo.captionTrack(pr); if (!tr) return;
      const segs = tr.items.map(i => ({ id: i.id, s: i.start, e: Mo.end(i), tr: Mo.captionText(pr, i) || i.src || "" }));
      const r = Cp.autoFix(segs, Mo.duration(pr));
      r.segs.forEach((g: any) => { const it = tr.items.find(i => i.id === g.id); if (it) { it.start = +g.s.toFixed(3); it.dur = Math.max(0.1, +(g.e - g.s).toFixed(3)); } });
      toast(t("fixedWarn", r.total, r.left));
    });
  }
  return (
    <div className="stack">
      <input ref={fileRef} type="file" accept=".srt,.vtt,text/vtt" hidden onChange={async e => {
        const f = e.target.files && e.target.files[0]; e.target.value = ""; if (!f) return;
        const segs = parseSubs(await f.text()); if (!segs.length) { toast(t("subsBad")); return; }
        S.edit("captions", pr => Mo.setCaptions(pr, segs, lang === "auto" ? "en" : lang)); toast(t("subsIn", segs.length));
      }} />
      {!has ? (
        <div className="card-s">
          <p>{t("capIntro")}</p>
          <Choice label={t("spokenLang")} value={lang} onChange={setLang} options={[{ v: "auto", label: t("autoDetect") }, ...LANGS.map(l => ({ v: l[0], label: l[1] }))]} />
          <EngineLine />
          <button className="btn pri wide" disabled={!!job || !Mo.duration(p)} onClick={start}><I n="mic" s={16} />{t("makeCaptions")}</button>
          <button className="btn ghost wide" onClick={() => fileRef.current && fileRef.current.click()}><I n="upload" s={15} />{t("importSubs")}</button>
        </div>
      ) : (
        <>
          <div className="langbar">
            <span className="ctl-l">{t("showLang")}</span>
            <div className="chips">
              <button className={"chip" + (p.captions.show === "src" ? " acc" : "")} onClick={() => S.edit("showLang", pr => { pr.captions.show = "src"; })}>{t("spoken")}{p.captions.lang !== "auto" ? " · " + p.captions.lang.toUpperCase() : ""}</button>
              {p.captions.langs.map(l => <button key={l} className={"chip" + (p.captions.show === l ? " acc" : "")} onClick={() => S.edit("showLang", pr => { pr.captions.show = l; })}>{l.toUpperCase()}</button>)}
              <button className="chip add" onClick={() => setTrOpen(true)} disabled={!!job}><I n="globe" s={13} />{t("translateTo")}</button>
            </div>
            <p className="mu small">{t("showLangD")}</p>
          </div>
          <CapStyle />
          <Section title={t("timingCheck")} icon="warn">
            <Warn />
            <div className="explain"><button className="btn sm" onClick={fixWarn}><I n="check" s={14} />{t("fixWarn")}</button><span className="mu small">{t("fixWarnD")}</span></div>
            <div className="explain"><button className="btn sm" onClick={sync} disabled={!!job}><I n="sync" s={14} />{t("syncSound")}</button><span className="mu small">{t("syncSoundD")}</span></div>
            <div className="explain"><button className="btn sm" onClick={() => S.edit("shift", pr => Mo.shiftCaptions(pr, -0.1))}>−0,1 s</button><button className="btn sm" onClick={() => S.edit("shift", pr => Mo.shiftCaptions(pr, 0.1))}>+0,1 s</button><span className="mu small">{t("shiftAllD")}</span></div>
          </Section>
          <FindReplace />
          <CapList />
          <div className="row">
            <button className="btn sm ghost" onClick={start} disabled={!!job}><I n="mic" s={14} />{t("listenAgain")}</button>
            <button className="btn sm ghost" onClick={() => S.edit("addCaption", pr => { const it = Mo.addCaption(pr, S.clock.get().t); S.select([it.id]); })}><I n="plus" s={14} />{t("addCaption")}</button>
            <button className="btn sm ghost" onClick={() => fileRef.current && fileRef.current.click()}><I n="upload" s={14} />{t("importSubs")}</button>
          </div>
        </>
      )}
      <EngineAsk open={ask} onClose={() => setAsk(false)} onGo={make} />
      <TranslateAsk open={trOpen} onClose={() => setTrOpen(false)} onGo={translate} have={p.captions.langs} src={p.captions.lang} />
    </div>
  );
}

function EngineLine() {
  const t = useE(), p = S.useEd(v => v.p), [b, setB] = useState<{ id: string; why: string } | null>(null);
  useEffect(() => { bestEngine(Mo.duration(p)).then(setB); }, [p.id]);
  if (!b) return null;
  return <p className="eng-line"><I n="star" s={14} /><span>{t("willUse", t("eng_" + b.id))} <span className="mu small">{t(b.why)}</span></span></p>;
}
function EngineAsk({ open, onClose, onGo }: { open: boolean; onClose: () => void; onGo: (e: EngineId) => void }) {
  const t = useE(), p = S.useEd(v => v.p), [best, setBest] = useState<{ id: EngineId; why: string; order: EngineId[] } | null>(null), [pick, setPick] = useState<EngineId>("local"), [never, setNever] = useState(false);
  useEffect(() => { if (open) bestEngine(Mo.duration(p)).then(b => { setBest(b); setPick(b.id); }); }, [open]);
  const s = getSet();
  const opts: { id: EngineId; ok: boolean; d: string }[] = [
    { id: "groq", ok: !!s.groqKey, d: s.groqKey ? t("engGroqD") : t("engGroqNo") },
    { id: "cloudflare", ok: !!best && best.order.includes("cloudflare"), d: t("engServerD") },
    { id: "local", ok: true, d: t("engLocalD") },
  ];
  return (
    <Modal open={open} onClose={onClose} title={t("engAskT")} icon="mic">
      <p className="mu">{best ? t("engRec", t("eng_" + best.id), t(best.why)) : "…"}</p>
      <div className="radio-cards">{opts.map(o => (
        <label key={o.id} className={"rcard" + (pick === o.id ? " on" : "") + (o.ok ? "" : " off")}>
          <input type="radio" name="eng" checked={pick === o.id} disabled={!o.ok} onChange={() => setPick(o.id)} />
          <span><b>{t("eng_" + o.id)}{best && best.id === o.id && <em className="chip acc">{t("recommended")}</em>}</b><span className="mu small">{o.d}</span></span>
        </label>
      ))}</div>
      <label className="check"><input type="checkbox" checked={never} onChange={e => setNever(e.target.checked)} /><span>{t("dontAsk")}</span></label>
      <div className="dlg-a"><button className="btn ghost" onClick={onClose}>{t("cancel")}</button><button className="btn pri" onClick={() => { if (never) setSet({ askEngine: false, asr: pick === (best && best.id) ? "auto" : pick }); onGo(pick); }}><I n="mic" s={15} />{t("makeCaptions")}</button></div>
    </Modal>
  );
}
function TranslateAsk({ open, onClose, onGo, have, src }: { open: boolean; onClose: () => void; onGo: (l: string[]) => void; have: string[]; src: string }) {
  const t = useE(), [sel, setSel] = useState<string[]>(() => getSet().lastLangs.filter(l => !have.includes(l) && l !== src)), [q, setQ] = useState("");
  const list = LANGS.filter(l => l[0] !== src && (!q || (l[1] + l[2]).toLowerCase().includes(q.toLowerCase())));
  const s = getSet();
  return (
    <Modal open={open} onClose={onClose} title={t("translateTo")} icon="globe" wide>
      <p className="mu small">{s.gkey ? t("trEngGemini") : t("trEngFree")}</p>
      <input className="input" placeholder={t("search")} value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.stopPropagation()} />
      <div className="lang-grid">{list.map(l => (
        <label key={l[0]} className={"lchip" + (sel.includes(l[0]) ? " on" : "") + (have.includes(l[0]) ? " have" : "")}>
          <input type="checkbox" checked={sel.includes(l[0])} onChange={e => setSel(e.target.checked ? [...sel, l[0]] : sel.filter(x => x !== l[0]))} />{l[1]}{have.includes(l[0]) && <I n="check" s={12} />}
        </label>
      ))}</div>
      <div className="dlg-a"><span className="mu small">{t("nChosen", sel.length)}</span><span className="grow" /><button className="btn ghost" onClick={onClose}>{t("cancel")}</button><button className="btn pri" disabled={!sel.length} onClick={() => onGo(sel)}><I n="globe" s={15} />{t("translate")}</button></div>
    </Modal>
  );
}

const PRESET_NAMES = ["classic", "bold", "blackbox", "whitebox", "shadow", "karaoke", "words", "boxhl"];
function CapStyle() {
  const t = useE(), st = S.useEd(v => v.p.captions.style);
  const upd = (s: Partial<CaptionStyle>) => S.edit("capStyle", pr => { pr.captions.style = { ...pr.captions.style, ...s }; });
  return (
    <Section title={t("capLook")} icon="brand" right={<span className="mu small scope">{t("allCaptions")}</span>}>
      <div className="tiles" style={{ gridTemplateColumns: "repeat(2,minmax(0,1fr))" }}>{PRESET_NAMES.map(k => {
        const pr = { ...st, ...Mo.CAPTION_PRESETS[k] };
        return <button key={k} className={"tile-p" + (st.font === pr.font && st.anim === pr.anim && st.textColor === Mo.CAPTION_PRESETS[k].textColor ? " on" : "")} onClick={() => upd(Mo.CAPTION_PRESETS[k])}>
          <TextPreview layer={{ kind: "text", text: t("capSample"), x: 0.5, y: 0.62, size: pr.size * 2.4, font: pr.font, color: pr.anim === "karaoke" || pr.anim === "words" ? pr.hlColor : pr.textColor, outline: pr.outline * 0.6, outlineColor: pr.outlineColor, box: pr.box, boxColor: pr.boxColor, boxOpacity: pr.boxOpacity }} w={140} h={78} />
          <span>{t("cp_" + k)}</span></button>;
      })}</div>
      <FontSelect label={t("font")} value={st.font} onChange={v => upd({ font: v })} />
      <Slider label={t("size")} value={st.size} min={1.2} max={14} step={0.1} onChange={v => upd({ size: v })} />
      <ColorField label={t("textColor")} value={st.textColor} onChange={v => upd({ textColor: v })} swatches={SW} />
      {["karaoke", "words", "boxhl"].includes(st.anim) && <ColorField label={t("hlColor")} value={st.hlColor} onChange={v => upd({ hlColor: v })} swatches={SW} />}
      <Slider label={t("outline")} value={st.outline} min={0} max={10} step={0.5} onChange={v => upd({ outline: v })} />
      <Toggle label={t("boxBehind")} checked={st.box} onChange={v => upd({ box: v })} />
      {st.box && <ColorField label={t("boxColor")} value={st.boxColor} onChange={v => upd({ boxColor: v })} swatches={SW} />}
      <Choice label={t("animation")} value={st.anim} onChange={v => upd({ anim: v })} options={ANIMS.map(a => ({ v: a, label: t("ca_" + a) }))} />
      <Slider label={t("fromBottom")} value={st.bottom} min={2} max={90} step={0.5} unit=" %" onChange={v => upd({ bottom: v, yFree: true })} hint={t("capDragHint")} />
      <Slider label={t("charsLine")} value={st.chars} min={10} max={60} step={1} onChange={v => upd({ chars: v })} />
      <p className="mu small">{t("capDragHint")}</p>
    </Section>
  );
}
function Warn() {
  const t = useE(), p = S.useEd(v => v.p);
  const n = useMemo(() => { const tr = Mo.captionTrack(p); if (!tr) return 0; return (Cp.warnings(tr.items.map(i => ({ s: i.start, e: Mo.end(i), tr: Mo.captionText(p, i) || i.src || "" }))) as string[][]).filter(w => w.some(x => x !== "empty")).length; }, [p]);
  return <p className={"warnline" + (n ? " bad" : " ok")}><I n={n ? "warn" : "check"} s={14} />{n ? t("nWarn", n) : t("noWarn")}</p>;
}
function FindReplace() {
  const t = useE(), [q, setQ] = useState(""), [r, setR] = useState(""), p = S.useEd(v => v.p), field = p.captions.show;
  const cnt = useMemo(() => { if (!q) return 0; const tr = Mo.captionTrack(p); if (!tr) return 0; return Cp.countMatches(tr.items.map(i => ({ tr: Mo.captionText(p, i, field) })), q, ["tr"]); }, [q, p, field]);
  return (
    <Section title={t("findReplace")} icon="search" open={false}>
      <input className="input" value={q} onChange={e => setQ(e.target.value)} placeholder={t("find")} onKeyDown={e => e.stopPropagation()} />
      <input className="input" value={r} onChange={e => setR(e.target.value)} placeholder={t("replaceWith")} onKeyDown={e => e.stopPropagation()} />
      <div className="row between"><span className="mu small">{t("nFound", cnt)}</span><button className="btn sm" disabled={!cnt} onClick={() => S.edit("replaceAll", pr => {
        const tr = Mo.captionTrack(pr); if (!tr) return;
        const segs = tr.items.map(i => ({ tr: Mo.captionText(pr, i, field) }));
        Cp.replaceAll(segs, q, r, ["tr"]);
        tr.items.forEach((i, k) => { if (field === "src") i.src = segs[k].tr; else i.trs = { ...(i.trs || {}), [field]: segs[k].tr }; });
      })}>{t("replaceAll")}</button></div>
    </Section>
  );
}
function CapList() {
  const t = useE(), p = S.useEd(v => v.p), sel = S.useEd(v => v.sel), now = S.useClock(c => Math.floor(c.t * 4) / 4), field = p.captions.show;
  const tr = Mo.captionTrack(p), items = tr ? tr.items : [];
  const box = useRef<HTMLDivElement>(null);
  const cur = items.findIndex(i => now >= i.start && now < Mo.end(i));
  useEffect(() => { const el = box.current && box.current.querySelector(".cap-row.now"); if (el && S.clock.get().playing) el.scrollIntoView({ block: "nearest" }); }, [cur]);
  return (
    <Section title={t("capList", items.length)} icon="cc">
      <div className="caplist" ref={box}>
        {items.map((i, k) => (
          <div key={i.id} className={"cap-row" + (sel.includes(i.id) ? " sel" : "") + (k === cur ? " now" : "")} onClick={() => { S.select([i.id]); PB.seekTo(i.start + 0.01); }}>
            <span className="cap-t mu small">{tc(i.start, 1)}</span>
            <textarea rows={1} value={Mo.captionText(p, i, field)} placeholder={field === "src" ? "" : i.src} onChange={e => S.edit("capText", pr => { const x = Mo.findItem(pr, i.id); if (!x) return; if (field === "src") x.item.src = e.target.value; else x.item.trs = { ...(x.item.trs || {}), [field]: e.target.value }; })} onKeyDown={e => e.stopPropagation()} />
          </div>
        ))}
      </div>
    </Section>
  );
}
