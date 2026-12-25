// /editor without a project: start a new one (choose the files and the shape of the video, or start empty), open one of
// the recent projects, or go to the classic editor.
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Format } from "../types";
import * as Mo from "../model";
import * as DB from "../db";
import { I } from "./icons";
import { useE, tc } from "./controls";
import { newWithFiles } from "../Editor";
import { ago } from "../../lib/local";
import { usePrefs } from "../../lib/prefs";
import { getTpls, applyTpl } from "./BrandPanel";

export default function Start() {
  const t = useE(), { lang } = usePrefs(), nav = useNavigate(), input = useRef<HTMLInputElement>(null);
  const [fmt, setFmt] = useState<Format>("9:16"), [recent, setRecent] = useState<DB.ProjectMeta[]>([]), [busy, setBusy] = useState(false), [hot, setHot] = useState(false), [tpl, setTpl] = useState("");
  const tpls = getTpls();
  useEffect(() => { DB.listProjects().then(r => setRecent(r.slice(0, 8))).catch(() => {}); }, []);
  async function go(files: File[]) {
    setBusy(true);
    try {
      const p = await newWithFiles(files, fmt);
      const tp = tpls.find(x => x.id === tpl); if (tp) { applyTpl(p, tp); await DB.saveProject(p); }
      nav("/editor/" + p.id);
    } finally { setBusy(false); }
  }
  const empty = async () => { const p = Mo.newProject(t("newProject"), fmt); const tp = tpls.find(x => x.id === tpl); if (tp) applyTpl(p, tp); await DB.saveProject(p); nav("/editor/" + p.id); };
  const FMTS: [Format, string][] = [["9:16", "TikTok · Reels · Shorts"], ["1:1", "Instagram"], ["4:5", "Instagram · Facebook"], ["16:9", "YouTube"], ["original", t("fmtOriginal")]];
  return (
    <div className="ed-start">
      <input ref={input} type="file" multiple hidden accept="video/*,image/*,audio/*" onChange={e => { const fs = Array.from(e.target.files || []); e.target.value = ""; if (fs.length) go(fs); }} />
      <section className="card rise">
        <h1>{t("startT")}</h1>
        <p className="mu">{t("startD")}</p>
        <h4>{t("format")}</h4>
        <div className="fmt-cards">{FMTS.map(([v, d]) => (
          <button key={v} className={"fmt-card" + (fmt === v ? " on" : "")} onClick={() => setFmt(v)}>
            <span className="fmt-shape" style={v === "original" ? { aspectRatio: "16/10", borderStyle: "dashed" } : { aspectRatio: v.replace(":", "/") }} />
            <b>{v === "original" ? t("fmtOriginal") : v}</b><span className="mu small">{d}</span>
          </button>
        ))}</div>
        {tpls.length > 0 && <label className="ctl choice"><span className="ctl-l">{t("useTpl")}</span><select value={tpl} onChange={e => setTpl(e.target.value)}><option value="">{t("none")}</option>{tpls.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
        <button className={"drop" + (hot ? " hot" : "")} disabled={busy} onClick={() => input.current && input.current.click()}
          onDragOver={e => { e.preventDefault(); setHot(true); }} onDragLeave={() => setHot(false)} onDrop={e => { e.preventDefault(); setHot(false); const fs = Array.from(e.dataTransfer.files); if (fs.length) go(fs); }}>
          <span className="drop-ic">{busy ? <span className="spinner" /> : <I n="upload" s={26} />}</span>
          <span><b>{hot ? t("dropHotFiles") : t("chooseFiles")}</b><span className="mu">{t("chooseFilesD")}</span></span>
        </button>
        <div className="row"><button className="btn ghost" onClick={empty} disabled={busy}><I n="plus" s={15} />{t("startEmpty")}</button><span className="grow" /><Link to="/editor/classic" className="small mu">{t("classicEditor")} →</Link></div>
      </section>
      {recent.length > 0 && (
        <section className="card rise" style={{ animationDelay: "60ms" }}>
          <div className="sec-h"><h2>{t("recentProjects")}</h2><Link to="/projects" className="small">{t("seeAll")} →</Link></div>
          <div className="pgrid sm">{recent.map(r => (
            <Link key={r.id} to={"/editor/" + r.id} className="pcard rise">
              <span className="thumb" style={r.thumb ? { backgroundImage: `url(${r.thumb})` } : undefined}><i>{tc(r.dur, 0)}</i></span>
              <b>{r.name}</b><span className="mu small">{ago(r.updated, lang)} · {r.format}</span>
            </Link>
          ))}</div>
        </section>
      )}
    </div>
  );
}
