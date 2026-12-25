// AI help: the best parts of a long recording (by its sound, scored by what is said when there are captions), a title,
// a description and hashtags for posting, and corrections of the recognized text. Each tool says what it sends and where.
import { useState } from "react";
import * as Mo from "../model";
import * as S from "../store";
import * as PB from "../playback";
import * as DB from "../db";
import { I } from "./icons";
import { Section, Slider, useE, tc } from "./controls";
import { runJob, useJob } from "../jobs";
import { findParts, rateParts, writeMeta, fixCaptions, findSilences, type Part, type Meta } from "../ai";
import { getSet } from "../speech";
import { timelineAudio16 } from "./CaptionsPanel";
import { useToast } from "../../components/ui";
import { useNavigate } from "react-router-dom";

export default function AiPanel() {
  const t = useE(), toast = useToast(), p = S.useEd(v => v.p), job = useJob(), nav = useNavigate();
  const [parts, setParts] = useState<Part[] | null>(null), [len, setLen] = useState(60), [meta, setMeta] = useState<(Meta & { by: string }) | null>(null);
  const hasCaps = !!Mo.captionTrack(p)?.items.length, s = getSet(), aiOn = !!(s.groqKey || s.gkey || s.aiServer);

  async function find() {
    const r = await runJob(t("jobParts"), async upd => {
      const a = await timelineAudio16(upd); if (!a) throw new Error(t("noSound"));
      upd("analysing", 0.5);
      let list = findParts(a, S.ed.get().p, 0, { n: 8, min: Math.max(15, len * 0.6), max: len * 1.5 });
      if (hasCaps && aiOn) { upd("rating", 0.75); try { list = (await rateParts(list, S.ed.get().p.captions.lang)).parts; } catch { /* the sound order stays */ } }
      return list;
    }).catch(e => { toast(t("problem", e.message)); return null; });
    if (r) { setParts(r); if (!r.length) toast(t("noParts")); }
  }
  // a part becomes its own project: the same files, cut to that time, with its captions
  async function asProject(x: Part, k: number) {
    const src = S.ed.get().p, np = structuredClone(src);
    np.id = Mo.uid("p"); np.name = (x.title || src.name + " · " + t("part") + " " + (k + 1)).slice(0, 120); np.created = np.updated = Date.now(); np.range = null; np.thumb = "";
    Mo.removeRange(np, x.e, Mo.duration(np) + 1); Mo.removeRange(np, 0, x.s);
    await DB.saveProject(np);
    toast(t("partMade", np.name), );
    nav("/editor/" + np.id);
  }
  async function writePost() {
    const r = await runJob(t("jobMeta"), async () => writeMeta(S.ed.get().p, document.documentElement.lang)).catch(e => { toast(t("problem", e.message === "no-captions" ? t("needCaptions") : e.message)); return null; });
    if (r) setMeta(r);
  }
  async function fix() {
    const r = await runJob(t("jobFix"), async () => fixCaptions(S.ed.get().p)).catch(e => { toast(t("problem", e.message)); return null; });
    if (!r) return;
    S.edit("aiFix", pr => { const tr = Mo.captionTrack(pr); if (tr) for (const i of tr.items) if (r.texts[i.id] != null) i.src = r.texts[i.id]; });
    toast(t("fixDone", r.changed, r.rejected));
  }
  // pauses in the speech are found by the sound of the whole timeline and removed from every track (jump cuts)
  const [pause, setPause] = useState(0.7);
  async function silences() {
    const r = await runJob(t("jobSilence"), async upd => { const a = await timelineAudio16(upd); if (!a) throw new Error(t("noSound")); upd("analysing", 0.6); return findSilences(a, pause); })
      .catch(e => { toast(t("problem", e.message)); return null; });
    if (!r) return;
    if (!r.length) { toast(t("noSilence")); return; }
    const before = Mo.duration(S.ed.get().p);
    S.edit("silence", pr => { for (const [a, b] of [...r].reverse()) Mo.removeRange(pr, a, b); });
    toast(t("silenceDone", r.length, Math.round(before - Mo.duration(S.ed.get().p))));
  }
  const copy = (s: string) => { navigator.clipboard.writeText(s).then(() => toast(t("copied"))).catch(() => {}); };
  return (
    <div className="stack">
      {!aiOn && <p className="note"><I n="warn" s={14} />{t("aiOff")}</p>}
      <Section title={t("bestParts")} icon="star">
        <p className="mu small">{t("bestPartsD")}</p>
        <Slider label={t("partLen")} value={len} min={15} max={180} step={5} unit=" s" onChange={setLen} />
        <button className="btn pri wide" disabled={!!job || !Mo.duration(p)} onClick={find}><I n="star" s={15} />{t("findParts")}</button>
        {!hasCaps && <p className="mu small">{t("partsNoCaps")}</p>}
        {parts && parts.map((x, k) => (
          <div key={k} className="part rise" style={{ animationDelay: k * 40 + "ms" }}>
            <div className="row between"><b>{x.title || t("part") + " " + (k + 1)}</b>{x.score != null && <span className="chip acc">{x.score}/10</span>}</div>
            <span className="mu small">{tc(x.s, 0)} – {tc(x.e, 0)} · {Math.round(x.e - x.s)} s</span>
            {x.text && <p className="small part-t">{x.text.slice(0, 160)}{x.text.length > 160 ? "…" : ""}</p>}
            <div className="row">
              <button className="btn xs" onClick={() => { PB.seekTo(x.s); PB.play(); }}><I n="play" s={12} />{t("listen")}</button>
              <button className="btn xs" onClick={() => S.ed.set({ mark: [x.s, x.e] })}><I n="range" s={12} />{t("markIt")}</button>
              <button className="btn xs pri" onClick={() => asProject(x, k)}><I n="plus" s={12} />{t("asProject")}</button>
            </div>
          </div>
        ))}
      </Section>
      <Section title={t("silenceT")} icon="range">
        <p className="mu small">{t("silenceD")}</p>
        <Slider label={t("silenceMin")} value={pause} min={0.3} max={3} step={0.1} unit=" s" onChange={setPause} />
        <button className="btn wide" disabled={!!job || !Mo.duration(p)} onClick={silences}><I n="range" s={15} />{t("silenceGo")}</button>
      </Section>
      <Section title={t("postText")} icon="text">
        <p className="mu small">{t("postTextD")}</p>
        <button className="btn wide" disabled={!!job || !hasCaps || !aiOn} onClick={writePost}><I n="wand" s={15} />{t("writePost")}</button>
        {meta && (
          <div className="meta rise">
            {meta.titles.map((x, k) => <button key={k} className="meta-l" onClick={() => copy(x)} title={t("copy")}><b>{x}</b><I n="copy" s={13} /></button>)}
            {meta.description && <button className="meta-l" onClick={() => copy(meta.description)}><span>{meta.description}</span><I n="copy" s={13} /></button>}
            {meta.hashtags.length > 0 && <button className="meta-l" onClick={() => copy(meta.hashtags.join(" "))}><span className="acc-t">{meta.hashtags.join(" ")}</span><I n="copy" s={13} /></button>}
            <span className="mu small">{t("madeBy", meta.by)}</span>
          </div>
        )}
      </Section>
      <Section title={t("fixText")} icon="check" open={false}>
        <p className="mu small">{t("fixTextD")}</p>
        <button className="btn wide" disabled={!!job || !hasCaps || !aiOn} onClick={fix}><I n="check" s={15} />{t("fixNow")}</button>
      </Section>
      <p className="mu small">{t("aiPrivacy")}</p>
    </div>
  );
}
