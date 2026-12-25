// My projects: the projects of the editor in this browser (with their files, so they open at once), the same projects in
// the account (encrypted, for other computers), and the older projects of the classic editor.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { usePrefs } from "../lib/prefs";
import { useSession } from "../lib/session";
import { api } from "../lib/api";
import { decryptJSON } from "../lib/vault";
import { localProjects, rawOf, putRaw, removeLocal, ago, bytes, clock, type LocalProject } from "../lib/local";
import * as bridge from "../lib/bridge";
import * as DB from "../editor/db";
import { cleanProject } from "../editor/model";
import { Btn, Dialog, Icon, useToast } from "../components/ui";
import { useOpenVideo } from "./Home";
import Unlock from "./Unlock";

type Cloud = { id: string; size: number; updated: number; key: string; name: string; at: number; thumb: string };

// one project card (outside the page component, so it is not built anew, and its entrance animation not replayed, on every change)
function Card({ name, thumb, sub, dur, children, cloud: c, to, t }: { name: string; thumb: string; sub: string; dur?: string; children: React.ReactNode; cloud?: boolean; to?: string; t: (k: string) => string }) {
  return (
    <div className="pcard big">
      {to ? <Link to={to} className="thumb" style={thumb ? { backgroundImage: `url(${thumb})` } : undefined}>{dur && <i>{dur}</i>}</Link>
        : <span className="thumb" style={thumb ? { backgroundImage: `url(${thumb})` } : undefined}>{dur && <i>{dur}</i>}{c && <em><Icon n="lock" s={12} /></em>}</span>}
      <b title={name}>{name || t("unknown")}</b><span className="mu small">{sub}</span>
      <div className="pacts">{children}</div>
    </div>
  );
}

export default function Projects() {
  const { t, lang } = usePrefs(), { me, dataKey, saveProject } = useSession(), toast = useToast(), { pick, picker } = useOpenVideo(), nav = useNavigate();
  const [mine, setMine] = useState<DB.ProjectMeta[] | null>(null), [old, setOld] = useState<LocalProject[]>(localProjects), [cloud, setCloud] = useState<Cloud[] | null>(null);
  const [q, setQ] = useState(""), [ask, setAsk] = useState<{ name: string; key: string } | null>(null), [confirm, setConfirm] = useState<null | { text: string; run: () => void }>(null);
  const [auto, setAuto] = useState(() => { try { return localStorage.getItem("ss30_autosync") !== "0"; } catch { return true; } });
  const [room, setRoom] = useState({ used: 0, quota: 0 });
  const classicPick = useRef<HTMLInputElement>(null);

  const loadMine = useCallback(() => { DB.listProjects().then(setMine).catch(() => setMine([])); DB.space().then(setRoom); }, []);
  useEffect(loadMine, [loadMine]);
  const loadCloud = useCallback(async () => {
    if (!me.user || !dataKey) { setCloud(null); return; }
    const r = await api<{ projects: { id: string; meta: string; size: number; updated: number }[] }>("/api/projects");
    const out: Cloud[] = [];
    for (const p of r.projects) { try { const m = await decryptJSON(dataKey, p.meta); if (m.key === "ss31:kit") continue; out.push({ id: p.id, size: p.size, updated: p.updated, key: m.key, name: m.name, at: m.at, thumb: m.thumb || "" }); } catch { /* another key: skipped */ } }
    setCloud(out);
  }, [me.user, dataKey]);
  useEffect(() => { loadCloud().catch(() => setCloud([])); }, [loadCloud]);

  const f = q.trim().toLowerCase(), match = (n: string) => !f || n.toLowerCase().includes(f);
  const shownMine = useMemo(() => (mine || []).filter(p => match(p.name)), [mine, f]);
  const shownOld = useMemo(() => old.filter(p => match(p.name)), [old, f]);
  const shownCloud = useMemo(() => (cloud || []).filter(p => match(p.name)), [cloud, f]);
  const cloudKeys = new Set((cloud || []).map(c => c.key));
  const here = new Set([...(mine || []).map(p => "ss31:" + p.id), ...old.map(p => p.key)]);

  async function openCloud(p: Cloud) {
    const r = await api<{ body: string }>("/api/projects/" + p.id);
    const b = await decryptJSON<{ key: string; raw: string }>(dataKey!, r.body);
    if (b.key.startsWith("ss31:")) {
      // a project of the editor: its files are on the computer where it was made; they are asked for when it opens
      const pr = cleanProject(JSON.parse(b.raw)); if (!pr) { toast(t("problem", "format")); return; }
      const local = await DB.loadProject(pr.id);
      if (!local || local.updated < pr.updated) await DB.saveProject(pr);
      nav("/editor/" + pr.id); return;
    }
    putRaw(b.key, b.raw); bridge.send({ type: "project", key: b.key, raw: b.raw }); setOld(localProjects());
    setAsk({ name: p.name, key: p.key });
  }
  async function uploadMine(id: string) {
    const p = await DB.loadProject(id); if (!p) return;
    try { await saveProject("ss31:" + p.id, JSON.stringify({ ...p, media: p.media.map(m => ({ ...m, thumb: m.thumb && m.thumb.length < 9000 ? m.thumb : "" })) }), p.name); toast(t("savedToAcc")); loadCloud(); }
    catch (e: any) { toast(e && e.code === "limit" ? t("limitHit", me.limits && me.limits.maxProjects || 0) : e.message); }
  }
  async function uploadOld(p: LocalProject) {
    try { await saveProject(p.key, rawOf(p.key), p.name); toast(t("savedToAcc")); loadCloud(); }
    catch (e: any) { toast(e && e.code === "limit" ? t("limitHit", me.limits && me.limits.maxProjects || 0) : e.message); }
  }
  const setAutoSync = (v: boolean) => { setAuto(v); try { localStorage.setItem("ss30_autosync", v ? "1" : "0"); } catch { /* ignore */ } };

  return (
    <div className="projects">
      {picker}
      <input ref={classicPick} type="file" accept="video/*,audio/*" hidden onChange={e => { const fl = e.target.files && e.target.files[0]; e.target.value = ""; if (fl) { bridge.openVideo(fl); nav("/editor/classic"); } }} />
      <div className="phead rise">
        <div><h1>{t("projT")}</h1><p className="mu">{t("projD")}</p></div>
        <label className="searchbox"><Icon n="search" s={16} /><input className="input" value={q} onChange={e => setQ(e.target.value)} placeholder={t("search")} /></label>
        <Btn className="pri" onClick={() => pick()}><Icon n="upload" s={16} />{t("newFromFiles")}</Btn>
      </div>

      <section className="psec">
        <div className="sec-h"><h2><Icon n="film" s={18} /> {t("onDevice")} <span className="chip">{(mine || []).length}</span></h2>
          {room.quota > 0 && <span className="mu small">{t("space", bytes(room.used), bytes(room.quota))}</span>}</div>
        {mine === null ? <p className="mu empty">…</p> : shownMine.length ? <div className="pgrid">{shownMine.map(p => (
          <Card t={t} key={p.id} to={"/editor/" + p.id} name={p.name} thumb={p.thumb} sub={`${ago(p.updated, lang)} · ${p.format} · ${p.captions} ${t("captions")}`} dur={clock(p.dur)}>
            <Link className="btn sm pri" to={"/editor/" + p.id}><Icon n="play" s={14} />{t("open")}</Link>
            {me.user && dataKey && (cloudKeys.has("ss31:" + p.id) ? <span className="chip ok" title={t("onAccountD")}><Icon n="check" s={12} />{t("onAccountShort")}</span>
              : <Btn className="sm" onClick={() => uploadMine(p.id)} title={t("toAccountD")}><Icon n="cloud" s={14} />{t("toAccountShort")}</Btn>)}
            <Btn className="sm ghost bad" onClick={() => setConfirm({ text: t("delLocalQ", p.name), run: async () => { await DB.deleteProject(p.id); loadMine(); } })} title={t("del")}><Icon n="trash" s={14} /></Btn>
          </Card>
        ))}</div> : <div className="empty"><p className="mu">{t("noLocal")}</p><Btn className="pri sm" onClick={() => pick()}><Icon n="upload" s={15} />{t("newFromFiles")}</Btn></div>}
      </section>

      <section className="psec">
        <div className="sec-h"><h2><Icon n="cloud" s={18} /> {t("onAccount")} <span className="chip acc"><Icon n="lock" s={11} />{t("encrypted")}</span></h2>
          {me.user && dataKey && <label className="switch"><input type="checkbox" checked={auto} onChange={e => setAutoSync(e.target.checked)} /><i /><span className="small">{t("autoSave")}</span></label>}</div>
        {!me.user ? <div className="tile cta"><span>{t("signInSync")}</span><Link to="/login" className="btn sm pri">{t("signIn")}</Link></div>
          : !dataKey ? <Unlock />
          : shownCloud.length ? <div className="pgrid">{shownCloud.map(p => (
            <Card t={t} key={p.id} cloud name={p.name} thumb={p.thumb} sub={`${ago(p.updated, lang)} · ${bytes(p.size)}${here.has(p.key) ? "" : " · " + t("otherPc")}${p.key.startsWith("ss31:") ? "" : " · " + t("classic")}`}>
              <Btn className="sm pri" onClick={() => openCloud(p).catch(e => toast(t("problem", e.message)))}><Icon n="play" s={14} />{t("open")}</Btn>
              <Btn className="sm ghost bad" onClick={() => setConfirm({ text: t("delCloudQ", p.name), run: async () => { await api("/api/projects/" + p.id, { method: "DELETE" }); loadCloud(); } })} title={t("del")}><Icon n="trash" s={14} /></Btn>
            </Card>
          ))}</div> : <p className="mu empty">{cloud === null ? "…" : t("noCloud")}</p>}
      </section>

      {old.length > 0 && (
        <section className="psec">
          <div className="sec-h"><h2><Icon n="folder" s={18} /> {t("classicProjects")} <span className="chip">{old.length}</span></h2></div>
          <p className="mu small">{t("classicProjectsD")}</p>
          <div className="pgrid">{shownOld.map(p => (
            <Card t={t} key={p.key} name={p.name} thumb={p.thumb} sub={`${ago(p.at, lang)} · ${p.n} ${t("captions")}`} dur={p.clipS != null && p.clipE != null ? clock(p.clipE - p.clipS) : clock(p.full)}>
              <Btn className="sm" onClick={() => setAsk({ name: p.name, key: p.key })}><Icon n="play" s={14} />{t("open")}</Btn>
              {me.user && dataKey && <Btn className="sm" onClick={() => uploadOld(p)} title={t("toAccount")}><Icon n="cloud" s={14} /></Btn>}
              <Btn className="sm ghost bad" onClick={() => setConfirm({ text: t("delLocalQ", p.name), run: () => { removeLocal(p.key); setOld(localProjects()); } })} title={t("del")}><Icon n="trash" s={14} /></Btn>
            </Card>
          ))}</div>
        </section>
      )}

      <Dialog open={!!ask} onClose={() => setAsk(null)} title={t("open")}>
        <p>{ask && t("pickVideo", ask.name)}</p>
        <div className="dlg-a"><Btn className="ghost" onClick={() => setAsk(null)}>{t("cancel")}</Btn><Btn className="pri" onClick={() => { setAsk(null); classicPick.current && classicPick.current.click(); }}><Icon n="upload" s={16} />{t("dropT")}</Btn></div>
      </Dialog>
      <Dialog open={!!confirm} onClose={() => setConfirm(null)} title={t("del")}>
        <p>{confirm && confirm.text}</p>
        <div className="dlg-a"><Btn className="ghost" onClick={() => setConfirm(null)}>{t("cancel")}</Btn><Btn className="pri" onClick={() => { confirm && confirm.run(); setConfirm(null); }}>{t("del")}</Btn></div>
      </Dialog>
    </div>
  );
}
