// Clips: named parts of the project that are exported as separate videos, all at once. A clip is made from the marked
// time on the timeline, from marked text, from a clip on the timeline (right click) or from the best parts the AI finds.
import { useState } from "react";
import * as Mo from "../model";
import * as S from "../store";
import * as PB from "../playback";
import { I } from "./icons";
import { useE, tc } from "./controls";

export default function ClipsPanel({ onExport }: { onExport?: () => void }) {
  const t = useE(), p = S.useEd(v => v.p), mark = S.useEd(v => v.mark), clips = p.clips || [];
  const [edit, setEdit] = useState("");
  const set = (id: string, f: (c: { name: string; a: number; b: number }) => void) => S.edit("clipEdit", pr => { const c = (pr.clips || []).find(x => x.id === id); if (c) f(c); });
  return (
    <div className="stack">
      <p className="mu small">{t("clipsIntro")}</p>
      <button className="btn wide" disabled={!mark} onClick={() => { if (mark) { S.edit("clip", pr => { Mo.addClip(pr, mark[0], mark[1]); }); S.ed.set({ mark: null }); } }} title={mark ? "" : t("clipsNeedMark")}>
        <I n="plus" s={15} />{mark ? t("clipFromMark", tc(mark[0]), tc(mark[1])) : t("clipsNeedMark")}
      </button>
      {!clips.length && <p className="mu small">{t("noClips")}</p>}
      {clips.map((c, k) => (
        <div key={c.id} className="clip-row">
          <span className="clip-n">{k + 1}</span>
          <span className="clip-b">
            {edit === c.id ? <input className="input sm" autoFocus defaultValue={c.name} onBlur={e => { const v = e.target.value.trim(); if (v) set(c.id, x => { x.name = v.slice(0, 80); }); setEdit(""); }} onKeyDown={e => { e.stopPropagation(); if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
              : <b onDoubleClick={() => setEdit(c.id)} title={t("renameD")}>{c.name}</b>}
            <span className="mu small nw">{tc(c.a)} → {tc(c.b)} ({Math.max(1, Math.round(c.b - c.a))} s)</span>
          </span>
          <button className="ib" title={t("listen")} onClick={() => { PB.seekTo(c.a); PB.play(); }}><I n="play" s={14} /></button>
          <button className="ib" title={t("showOnTimeline")} onClick={() => { S.ed.set({ mark: [c.a, c.b] }); PB.seekTo(c.a); }}><I n="focus" s={14} /></button>
          <button className="ib" title={t("delete")} onClick={() => S.edit("clipEdit", pr => { pr.clips = (pr.clips || []).filter(x => x.id !== c.id); })}><I n="trash" s={14} /></button>
        </div>
      ))}
      {clips.length > 0 && onExport && <button className="btn pri wide" onClick={onExport}><I n="download" s={15} />{t("exportClips", clips.length)}</button>}
    </div>
  );
}
