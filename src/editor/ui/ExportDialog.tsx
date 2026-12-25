// Export in one window: choose what to make (the video, captions as SRT or VTT in every language, the project file),
// the part (everything, the marked part or the export range), the size and quality. "Everything at once" puts all of it
// in one ZIP. The plan decides the largest size and whether the small watermark is drawn.
import { useEffect, useState } from "react";
import * as Mo from "../model";
import * as S from "../store";
import { I } from "./icons";
import { Modal, useE, tc } from "./controls";
import { runJob, useJob } from "../jobs";
import { captionFile, exportMp4, outSize, saveFile, safeName, zip } from "../exporter";
import { LANGS } from "../speech";
import { useSession } from "../../lib/session";
import { useToast } from "../../components/ui";

type Out = { name: string; blob: Blob };
export default function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useE(), toast = useToast(), { me } = useSession(), job = useJob();
  const p = S.useEd(v => v.p), mark = S.useEd(v => v.mark);
  const [plan, setPlan] = useState<{ maxHeight: number; watermark: boolean }>({ maxHeight: 1080, watermark: false });
  useEffect(() => {
    if (me.limits) setPlan({ maxHeight: (me.limits as any).maxHeight || 1080, watermark: !!(me.limits as any).watermark });
    else fetch("/api/config").then(r => r.json()).then((c: any) => c.free && setPlan({ maxHeight: c.free.maxHeight || 1080, watermark: !!c.free.watermark })).catch(() => {});
  }, [me.limits]);
  const caps = !!Mo.captionTrack(p)?.items.length, langs = ["src", ...p.captions.langs];
  const [video, setVideo] = useState(true), [srt, setSrt] = useState(true), [vtt, setVtt] = useState(false), [proj, setProj] = useState(false), [all, setAll] = useState(false);
  const [lsel, setLsel] = useState<string[]>(langs), [short, setShort] = useState(1080), [q, setQ] = useState<"high" | "medium" | "low">("medium");
  const clips = p.clips || [];
  const [part, setPart] = useState<"all" | "mark" | "range" | "clips">(clips.length ? "clips" : p.range ? "range" : mark ? "mark" : "all"), [outs, setOuts] = useState<Out[]>([]);
  useEffect(() => { if (open) { setOuts([]); setPart(clips.length ? "clips" : p.range ? "range" : mark ? "mark" : "all"); setLsel(langs); if (clips.length > 1) setAll(true); } }, [open]);
  const range: [number, number] | null = part === "mark" && mark ? mark : part === "range" && p.range ? p.range : null;
  const len = part === "clips" ? clips.reduce((n, c) => n + c.b - c.a, 0) : range ? range[1] - range[0] : Mo.duration(p), sizes = [1080, 720, 480].filter(s => s <= plan.maxHeight);
  const base = safeName(p.name), ln = (l: string) => (l === "src" ? (p.captions.lang !== "auto" ? p.captions.lang : "orig") : l);
  const [W, H] = outSize(p, Math.min(short, plan.maxHeight));
  async function go() {
    const made = await runJob(t("jobExport"), async (upd, signal) => {
      const list: Out[] = [];
      // every clip is its own video (and its own caption files); otherwise one part
      const jobs: { name: string; r: [number, number] | null }[] = part === "clips" ? clips.map((c, k) => ({ name: `${base} ${String(k + 1).padStart(2, "0")} ${safeName(c.name)}`.slice(0, 90), r: [c.a, c.b] })) : [{ name: base, r: range }];
      for (let k = 0; k < jobs.length; k++) {
        const jb = jobs[k], f0 = k / jobs.length, f1 = (k + 1) / jobs.length;
        if (video) {
          const blob = await exportMp4(p, { short: Math.min(short, plan.maxHeight), quality: q, watermark: plan.watermark, range: jb.r, cancelled: () => signal.aborted, onFrac: (f, w) => upd(jobs.length > 1 ? t("clipN", k + 1, jobs.length) : w, (f0 + (f1 - f0) * f) * 0.97) });
          list.push({ name: jb.name + ".mp4", blob });
        }
        if (caps) for (const l of lsel) {
          if (srt) list.push({ name: `${jb.name}.${ln(l)}.srt`, blob: new Blob([captionFile(p, l, "srt", jb.r)], { type: "text/plain" }) });
          if (vtt) list.push({ name: `${jb.name}.${ln(l)}.vtt`, blob: new Blob([captionFile(p, l, "vtt", jb.r)], { type: "text/vtt" }) });
        }
      }
      if (proj) list.push({ name: base + ".ssproj.json", blob: new Blob([JSON.stringify({ kind: "subtitle-studio-project-v2", project: p })], { type: "application/json" }) });
      upd("done", 1);
      return list;
    }).catch(e => { toast(e.message === "cancelled" ? t("cancelled") : e.message === "noencoder" ? t("noEncoder") : t("problem", e.message)); return null; });
    if (!made || !made.length) return;
    if (all && made.length > 1) { const z = await zip(made.map(o => ({ name: o.name, data: o.blob }))); setOuts([{ name: base + ".zip", blob: z }]); await saveFile(z, base + ".zip"); }
    else { setOuts(made); if (made.length === 1) await saveFile(made[0].blob, made[0].name); }
    toast(t("exportDone"));
  }
  const n = (part === "clips" ? clips.length : 1) * ((video ? 1 : 0) + (caps ? lsel.length * ((srt ? 1 : 0) + (vtt ? 1 : 0)) : 0)) + (proj ? 1 : 0);
  return (
    <Modal open={open} onClose={onClose} title={t("export")} icon="download" wide>
      <div className="exp">
        <div className="exp-col">
          <h4>{t("whatToMake")}</h4>
          <label className="check"><input type="checkbox" checked={video} onChange={e => setVideo(e.target.checked)} /><span><b>{t("expVideo")}</b><span className="mu small">MP4 · H.264 · {W}×{H}</span></span></label>
          <label className={"check" + (caps ? "" : " off")}><input type="checkbox" disabled={!caps} checked={caps && srt} onChange={e => setSrt(e.target.checked)} /><span><b>{t("expSrt")}</b><span className="mu small">{t("expSrtD")}</span></span></label>
          <label className={"check" + (caps ? "" : " off")}><input type="checkbox" disabled={!caps} checked={caps && vtt} onChange={e => setVtt(e.target.checked)} /><span><b>{t("expVtt")}</b><span className="mu small">{t("expVttD")}</span></span></label>
          {caps && (srt || vtt) && <div className="chips">{langs.map(l => <label key={l} className={"lchip" + (lsel.includes(l) ? " on" : "")}><input type="checkbox" checked={lsel.includes(l)} onChange={e => setLsel(e.target.checked ? [...lsel, l] : lsel.filter(x => x !== l))} />{l === "src" ? t("spoken") : (LANGS.find(x => x[0] === l) || [l, l])[1]}</label>)}</div>}
          <label className="check"><input type="checkbox" checked={proj} onChange={e => setProj(e.target.checked)} /><span><b>{t("expProj")}</b><span className="mu small">{t("expProjD")}</span></span></label>
          <label className="check acc"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /><span><b>{t("expAll")}</b><span className="mu small">{t("expAllD")}</span></span></label>
        </div>
        <div className="exp-col">
          <h4>{t("whichPart")}</h4>
          <div className="radio-cards">
            {clips.length > 0 && <label className={"rcard" + (part === "clips" ? " on" : "")}><input type="radio" checked={part === "clips"} onChange={() => setPart("clips")} /><span><b>{t("partClips", clips.length)}</b><span className="mu small">{t("partClipsD")}</span></span></label>}
            <label className={"rcard" + (part === "all" ? " on" : "")}><input type="radio" checked={part === "all"} onChange={() => setPart("all")} /><span><b>{t("partAll")}</b><span className="mu small">{tc(Mo.duration(p))}</span></span></label>
            <label className={"rcard" + (part === "mark" ? " on" : "") + (mark ? "" : " off")}><input type="radio" disabled={!mark} checked={part === "mark"} onChange={() => setPart("mark")} /><span><b>{t("partMark")}</b><span className="mu small">{mark ? tc(mark[0]) + " – " + tc(mark[1]) : t("partMarkNone")}</span></span></label>
            {p.range && <label className={"rcard" + (part === "range" ? " on" : "")}><input type="radio" checked={part === "range"} onChange={() => setPart("range")} /><span><b>{t("partRange")}</b><span className="mu small">{tc(p.range[0])} – {tc(p.range[1])}</span></span></label>}
          </div>
          {video && <>
            <h4>{t("sizeQ")}</h4>
            <div className="chips">{sizes.map(s => <button key={s} className={"chip" + (short === s ? " acc" : "")} onClick={() => setShort(s)}>{s === 2160 ? "4K" : s + "p"}</button>)}</div>
            <div className="chips">{(["low", "medium", "high"] as const).map(x => <button key={x} className={"chip" + (q === x ? " acc" : "")} onClick={() => setQ(x)}>{t("q_" + x)}</button>)}</div>
            <p className="mu small">{t("expTime", tc(len, 0))}{plan.watermark ? " · " + t("wmOn") : ""}</p>
          </>}
        </div>
      </div>
      {outs.length > 0 && <div className="outs rise"><h4>{t("ready")}</h4>{outs.map(o => <button key={o.name} className="out" onClick={() => saveFile(o.blob, o.name)}><I n="download" s={15} /><span>{o.name}</span><span className="mu small">{(o.blob.size / 1048576).toFixed(1).replace(".", ",")} MB</span></button>)}</div>}
      <div className="dlg-a">
        <span className="mu small">{t("expLocal")}</span><span className="grow" />
        <button className="btn ghost" onClick={onClose}>{t("close")}</button>
        <button className="btn pri" disabled={!n || !!job || !Mo.duration(p)} onClick={go}><I n="download" s={16} />{all && n > 1 ? t("makeZip", n) : t("makeN", n)}</button>
      </div>
    </Modal>
  );
}
