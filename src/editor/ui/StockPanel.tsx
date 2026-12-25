// Searching free material inside the editor: Pexels photos and videos (in the Media panel) and Freesound CC0 sounds (in the
// Sound panel). Each result shows its author and source; a click downloads it into the project like a file of one's own.
import { useRef, useState } from "react";
import * as Mo from "../model";
import * as S from "../store";
import * as M from "../media";
import { I } from "./icons";
import { Section, useE, tc } from "./controls";
import { pexels, freesound, download, type Stock } from "../stock";
import { getSet } from "../speech";
import { useToast } from "../../components/ui";

export default function StockPanel({ source }: { source: "pexels" | "freesound" }) {
  const t = useE(), toast = useToast(), fmt = S.useEd(v => v.p.format);
  const [q, setQ] = useState(""), [kind, setKind] = useState<"video" | "image">("video"), [res, setRes] = useState<Stock[] | null>(null), [busy, setBusy] = useState(""), [adding, setAdding] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null), [playing, setPlaying] = useState("");
  const hasKey = source === "pexels" ? !!getSet().pexelsKey : !!getSet().freesoundKey;
  const orient = fmt === "16:9" ? "landscape" : fmt === "1:1" ? "square" : "portrait";
  async function search() {
    if (!q.trim()) return;
    setBusy("search");
    try { setRes(source === "pexels" ? await pexels(q.trim(), kind, orient) : await freesound(q.trim())); }
    catch (e: any) { toast(e.message === "key" || e.message === "nokey" ? t("stockKeyBad") : e.message === "rate" ? t("stockRate") : t("problem", e.message)); }
    finally { setBusy(""); }
  }
  async function add(s: Stock) {
    setAdding(s.id);
    try {
      const f = await download(s), m = await M.importFile(f);
      m.credit = s.credit; m.page = s.page; m.name = s.name.slice(0, 100);
      S.edit("addMedia", pr => { const it = Mo.addMedia(pr, m, m.kind === "audio" ? S.clock.get().t : undefined); S.select([it.id]); });
      toast(t("stockAdded", s.credit));
    } catch (e: any) { toast(t("problem", e.message)); }
    finally { setAdding(""); }
  }
  const listen = (s: Stock) => {
    if (audio.current) { audio.current.pause(); audio.current = null; }
    if (playing === s.id) { setPlaying(""); return; }
    const a = new Audio(s.file); a.volume = 0.8; a.play().catch(() => {}); a.onended = () => setPlaying(""); audio.current = a; setPlaying(s.id);
  };
  return (
    <Section title={source === "pexels" ? t("stockPexels") : t("stockFreesound")} icon={source === "pexels" ? "image" : "music"} open={hasKey}>
      {!hasKey ? <p className="mu small">{source === "pexels" ? t("stockNeedPexels") : t("stockNeedFreesound")}</p> : <>
        {source === "pexels" && <div className="chips">{(["video", "image"] as const).map(k => <button key={k} className={"chip" + (kind === k ? " acc" : "")} onClick={() => { setKind(k); setRes(null); }}>{t(k === "video" ? "video" : "picture")}</button>)}</div>}
        <div className="row"><input className="input" value={q} onChange={e => setQ(e.target.value)} placeholder={source === "pexels" ? t("stockQ") : t("stockQs")} onKeyDown={e => { e.stopPropagation(); if (e.key === "Enter") search(); }} />
          <button className="btn" onClick={search} disabled={!!busy || !q.trim()}>{busy ? <span className="spinner sm" /> : <I n="search" s={15} />}</button></div>
        {res && !res.length && <p className="mu small">{t("stockNone")}</p>}
        {res && res.length > 0 && <div className={source === "pexels" ? "mgrid" : "stack"}>{res.map(s => source === "pexels" ? (
          <div key={s.id} className="mcard" title={s.name}>
            <span className="thumb" style={{ backgroundImage: `url(${s.thumb})` }}>{s.dur ? <i>{tc(s.dur, 0)}</i> : null}</span>
            <a className="small mu credit" href={s.page} target="_blank" rel="noreferrer">{s.credit}</a>
            <button className="btn xs" disabled={!!adding} onClick={() => add(s)}>{adding === s.id ? <span className="spinner sm" /> : <I n="plus" s={13} />}{t("add")}</button>
          </div>
        ) : (
          <div key={s.id} className="row between mrow">
            <button className="ib" onClick={() => listen(s)} title={t("listen")}><I n={playing === s.id ? "pause" : "play"} s={14} /></button>
            <span className="grow" style={{ minWidth: 0 }}><b className="small ell">{s.name}</b><span className="mu small"> {tc(s.dur || 0, 0)} · <a href={s.page} target="_blank" rel="noreferrer">{s.credit}</a></span></span>
            <button className="btn xs" disabled={!!adding} onClick={() => add(s)}>{adding === s.id ? <span className="spinner sm" /> : <I n="plus" s={13} />}{t("add")}</button>
          </div>
        ))}</div>}
        <p className="mu small">{source === "pexels" ? <>{t("stockPexelsNote")} <a href="https://www.pexels.com" target="_blank" rel="noreferrer">Pexels</a></> : t("stockFreesoundNote")}</p>
      </>}
    </Section>
  );
}
