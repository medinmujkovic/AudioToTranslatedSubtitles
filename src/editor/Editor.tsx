// The editor page (/editor/:id): top bar, library on the left, preview in the middle, settings of the selection on the
// right, the timeline at the bottom. The project is saved in this browser after every change (and to the account when
// automatic saving is on). Keyboard shortcuts are listed in the help window (? key).
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { Format, Project } from "./types";
import * as Mo from "./model";
import * as S from "./store";
import * as PB from "./playback";
import * as M from "./media";
import * as DB from "./db";
import { runJob, takePending, takePanel, useJob } from "./jobs";
import { I } from "./ui/icons";
import { IconBtn, useE, tc } from "./ui/controls";
import Timeline from "./ui/Timeline";
import Preview from "./ui/Preview";
import Inspector from "./ui/Inspector";
import Library from "./ui/Library";
import ExportDialog from "./ui/ExportDialog";
import SettingsDialog from "./ui/SettingsDialog";
import HelpDialog from "./ui/HelpDialog";
import Start from "./ui/Start";
import TextEdit from "./ui/TextEdit";
import { useSession } from "../lib/session";
import { useToast } from "../components/ui";
import "./editor.css";

// the caption and title fonts of the classic editor (all OFL), loaded once
function useFonts() {
  useEffect(() => {
    if (document.getElementById("ss-fonts")) return;
    const l = document.createElement("link"); l.id = "ss-fonts"; l.rel = "stylesheet"; l.href = "/legacy/css/fonts.css"; document.head.appendChild(l);
  }, []);
}

export async function newWithFiles(files: File[], format: Format = "9:16", name = "") {
  const p = Mo.newProject(name || (files[0] ? files[0].name.replace(/\.[^.]+$/, "") : "Novi projekt"), format);
  const ms = [];
  for (const f of files) { try { ms.push(await M.importFile(f)); } catch { /* an unsupported file is skipped */ } }
  // a horizontal recording keeps its own shape when it is the only file and no format was chosen
  for (const m of ms) Mo.addMedia(p, m);
  await DB.saveProject(p);
  return p;
}

let saveTimer = 0, thumbAt = 0, cloudTimer = 0;
export default function Editor() {
  useFonts();
  const { id } = useParams(), nav = useNavigate(), t = useE(), toast = useToast();
  const { me, dataKey, saveProject } = useSession();
  const [state, setState] = useState<"loading" | "ready" | "missing" | "start">("loading");
  const [missing, setMissing] = useState<string[]>([]);
  const [dlg, setDlg] = useState<"" | "export" | "settings" | "help">("");
  const p = S.useEd(v => v.p), canUndo = S.useEd(v => v.canUndo), canRedo = S.useEd(v => v.canRedo), job = useJob();
  const relinkInput = useRef<HTMLInputElement>(null), relinkId = useRef("");
  // two ways of working on the same project: the timeline (like CapCut) or the text of the speech (like Descript)
  const [mode, setModeS] = useState<"timeline" | "text">(() => (localStorage.getItem("ss31_edmode") === "text" ? "text" : "timeline"));
  const setMode = (m: "timeline" | "text") => { setModeS(m); try { localStorage.setItem("ss31_edmode", m); } catch { /* fine */ } };
  useEffect(() => { const o = () => setDlg("export"); addEventListener("ss-export", o); return () => removeEventListener("ss-export", o); }, []);

  // open the project (or make a new one from files chosen on the home page)
  useEffect(() => {
    let live = true;
    (async () => {
      if (!id) {
        const files = takePending();
        if (files.length) { const np = await newWithFiles(files); if (live) nav("/editor/" + np.id, { replace: true }); return; }
        setState("start"); return;
      }
      setState("loading");
      const pr = await DB.loadProject(id);
      if (!live) return;
      if (!pr) { setState("missing"); return; }
      const miss = await M.ensureAll(pr.media);
      PB.stopAll(); S.load(pr); setMissing(miss); setState("ready");
      const panel = takePanel(); if (panel) S.ed.set({ panel });
    })();
    return () => { live = false; };
  }, [id, nav]);

  // saving: in this browser half a second after the last change; to the account a few seconds later
  const cloudSave = useCallback((pr: Project) => {
    let auto = true; try { auto = localStorage.getItem("ss30_autosync") !== "0"; } catch { /* default on */ }
    if (!me.user || !dataKey || !auto) return;
    clearTimeout(cloudTimer);
    cloudTimer = window.setTimeout(() => {
      const light = { ...pr, media: pr.media.map(m => ({ ...m, thumb: m.thumb && m.thumb.length < 9000 ? m.thumb : "" })) };
      saveProject("ss31:" + pr.id, JSON.stringify(light), pr.name).catch(e => { if (e && e.code === "limit") toast(t("limitHit")); });
    }, 4000);
  }, [me.user, dataKey, saveProject, toast, t]);
  useEffect(() => {
    S.setOnChange(pr => {
      PB.refresh();
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(async () => {
        const cur = S.ed.get().p; if (!cur || cur.id !== pr.id) return;
        // the project's picture for the Projects page: sharp (480 px), and a small one (160 px) that goes encrypted to the account
        if (Date.now() - thumbAt > 8000) { thumbAt = Date.now(); const c = document.querySelector<HTMLCanvasElement>(".pv-canvas"); if (c && c.width > 20) { try {
          const shot = (side: number, q: number) => { const k = Math.min(1, side / Math.max(c.width, c.height)), x = document.createElement("canvas"); x.width = Math.round(c.width * k); x.height = Math.round(c.height * k); const g = x.getContext("2d")!; g.imageSmoothingQuality = "high"; g.drawImage(c, 0, 0, x.width, x.height); return x.toDataURL("image/jpeg", q); };
          cur.thumb = shot(480, 0.82); cur.thumbS = shot(160, 0.7);
        } catch { /* fine */ } } }
        await DB.saveProject(cur).catch(() => toast(t("saveFail")));
        S.ed.set({ saved: Date.now() });
        cloudSave(cur);
      }, 500);
    });
    return () => S.setOnChange(null);
  }, [cloudSave, toast, t]);
  useEffect(() => () => { PB.stopAll(); }, []);

  // keyboard shortcuts (not while typing in a field)
  useEffect(() => {
    if (state !== "ready") return;
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) {
        // Esc leaves a text field, so the shortcuts work again
        if (e.key === "Escape") el.blur();
        return;
      }
      if (document.querySelector(".overlay")) return;
      const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), v = S.ed.get(), now = S.clock.get().t;
      const done = () => { e.preventDefault(); e.stopPropagation(); };
      if (key === " ") { done(); PB.toggle(); }
      else if (mod && key === "z" && !e.shiftKey) { done(); const l = S.undo(); if (l) toast(t("undone", t("ed_" + l))); }
      else if (mod && (key === "y" || (key === "z" && e.shiftKey))) { done(); const l = S.redo(); if (l) toast(t("redone", t("ed_" + l))); }
      else if (key === "s" && !mod) { done(); splitNow(); }
      else if ((key === "delete" || key === "backspace") && v.sel.length) { done(); S.edit("delete", pr => Mo.deleteAny(pr, v.sel, e.shiftKey)); }
      else if (key === "arrowleft") { done(); PB.seekTo(now - (e.shiftKey ? 1 : 1 / Mo.FPS)); }
      else if (key === "arrowright") { done(); PB.seekTo(now + (e.shiftKey ? 1 : 1 / Mo.FPS)); }
      else if (key === "home") { done(); PB.seekTo(0); }
      else if (key === "end") { done(); PB.seekTo(Mo.duration(v.p)); }
      else if (key === "i" && !mod) { done(); const m = v.mark; S.ed.set({ mark: [now, m && m[1] > now ? m[1] : Mo.duration(v.p)] }); }
      else if (key === "o" && !mod) { done(); const m = v.mark; S.ed.set({ mark: [m && m[0] < now ? m[0] : 0, now] }); }
      else if (key === "t" && !mod) { done(); let at = now; S.edit("addText", pr => { const it = Mo.addText(pr, now, t("newTitle")); S.select([it.id]); at = it.start; }); showTitle(at); }
      else if (mod && key === "d" && v.sel.length) { done(); duplicate(); }
      else if (key === "escape") { S.select([]); S.ed.set({ mark: null, tool: "select" }); }
      else if (key === "+" || key === "=") { done(); S.ed.set({ zoom: Math.min(800, v.zoom * 1.25) }); }
      else if (key === "-") { done(); S.ed.set({ zoom: Math.max(2, v.zoom / 1.25) }); }
      else if (key === "?" || (key === "/" && e.shiftKey)) { done(); setDlg("help"); }
      else if (mod && key === "e") { done(); setDlg("export"); }
      else if (key === "m" && !mod) { done(); S.ed.set({ snap: !v.snap }); }
    };
    // Esc leaves a text field first (fields stop their keys from reaching the shortcuts, so this listens before them)
    const esc = (e: KeyboardEvent) => { const el = document.activeElement as HTMLElement | null; if (e.key === "Escape" && el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA") && !document.querySelector(".overlay")) el.blur(); };
    addEventListener("keydown", k); addEventListener("keydown", esc, true);
    return () => { removeEventListener("keydown", k); removeEventListener("keydown", esc, true); };
  }, [state, t, toast]);

  if (state === "start") return <Start />;
  if (state === "missing") return <div className="ed-empty card"><h2>{t("projGone")}</h2><p className="mu">{t("projGoneD")}</p><Link className="btn pri" to="/editor">{t("newProject")}</Link></div>;
  if (state === "loading" || !p) return <div className="ed-empty"><span className="spinner" /></div>;
  const rename = (name: string) => S.edit("rename", pr => { pr.name = name.slice(0, 120) || pr.name; });
  return (
    <div className="ed" onDragOver={e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }} onDrop={async e => {
      if (!e.dataTransfer.files.length || (e.target as HTMLElement).closest(".tl")) return;
      e.preventDefault(); await importFiles(Array.from(e.dataTransfer.files), toast, t);
    }}>
      <input ref={relinkInput} type="file" hidden onChange={async e => {
        const f = e.target.files && e.target.files[0]; e.target.value = ""; if (!f) return;
        const m = p.media.find(x => x.id === relinkId.current); if (!m) return;
        await M.relink(m, f); setMissing(x => x.filter(i => i !== m.id)); PB.refresh();
      }} />
      <header className="ed-top">
        <Link to="/projects" className="ib" title={t("toProjects")} aria-label={t("toProjects")}><I n="back" /></Link>
        <input className="ed-name" value={p.name} onChange={e => rename(e.target.value)} aria-label={t("projName")} />
        <SavedBadge />
        <span className="ed-sep" />
        <IconBtn n="undo" title={t("undo") + " (Ctrl+Z)"} onClick={() => S.undo()} disabled={!canUndo} />
        <IconBtn n="redo" title={t("redo") + " (Ctrl+Y)"} onClick={() => S.redo()} disabled={!canRedo} />
        <span className="ed-sep" />
        <FormatPick />
        <span className="ed-sep" />
        <div className="fmt mode" role="radiogroup" aria-label={t("editMode")}>
          <button role="radio" aria-checked={mode === "timeline"} className={mode === "timeline" ? "on" : ""} onClick={() => setMode("timeline")} title={t("modeTimelineD")}><I n="layers" s={14} />{t("modeTimeline")}</button>
          <button role="radio" aria-checked={mode === "text"} className={mode === "text" ? "on" : ""} onClick={() => setMode("text")} title={t("modeTextD")}><I n="text" s={14} />{t("modeText")}</button>
        </div>
        <span className="grow" />
        {job && <JobBar />}
        <IconBtn n="help" title={t("help") + " (?)"} onClick={() => setDlg("help")} />
        <IconBtn n="gear" title={t("settings")} onClick={() => setDlg("settings")} />
        <button className="btn pri ed-export" onClick={() => setDlg("export")}><I n="download" s={16} />{t("export")}</button>
      </header>
      {missing.length > 0 && (
        <div className="ed-banner warn"><I n="warn" s={16} /><span>{t("mediaMissing", missing.length)}</span>
          {p.media.filter(m => missing.includes(m.id)).slice(0, 4).map(m => <button key={m.id} className="btn sm" onClick={() => { relinkId.current = m.id; relinkInput.current && relinkInput.current.click(); }}><I n="replace" s={14} />{m.name}</button>)}
          <button className="ib" onClick={() => setMissing([])} aria-label={t("close")}><I n="x" s={15} /></button>
        </div>
      )}
      {mode === "timeline" ? (
        <div className="ed-main">
          <Library />
          <Preview />
          <Inspector />
        </div>
      ) : (
        <div className="ed-main text-mode">
          <TextEdit />
          <Preview />
        </div>
      )}
      <Timeline />
      <ExportDialog open={dlg === "export"} onClose={() => setDlg("")} />
      <SettingsDialog open={dlg === "settings"} onClose={() => setDlg("")} />
      <HelpDialog open={dlg === "help"} onClose={() => setDlg("")} />
    </div>
  );
}

// a new title is shown at once: the playhead moves to where its entrance animation has finished
export function showTitle(start: number) { if (!S.clock.get().playing) PB.seekTo(start + 0.6); }
export function splitNow() {
  const v = S.ed.get(), now = S.clock.get().t;
  // selected items are split at the playhead; with nothing selected, every item under the playhead is
  const under = v.p.tracks.filter(tr => !tr.locked).flatMap(tr => Mo.activeAt(tr, now)).map(i => i.id);
  const ids = v.sel.length ? v.sel.filter(id => under.includes(id)) : under;
  if (!ids.length) return;
  S.edit("split", pr => { const made: string[] = []; for (const id of ids) { const b = Mo.splitItem(pr, id, now); if (b) made.push(b.id); } if (made.length) S.select(made); });
}
export function duplicate() {
  const v = S.ed.get();
  S.edit("duplicate", pr => {
    const made: string[] = [];
    for (const id of v.sel) {
      const f = Mo.findItem(pr, id); if (!f) continue;
      const c = structuredClone(f.item); c.id = Mo.uid();
      const s = Mo.freeSpot(f.track, Mo.end(f.item), c.dur); if (s == null) continue;
      c.start = s; f.track.items.push(c); f.track.items.sort((a, b) => a.start - b.start); made.push(c.id);
    }
    S.select(made);
  });
}
export async function importFiles(files: File[], toast: (s: string) => void, t: (k: string, ...a: any[]) => string, at?: number, trackId?: string) {
  await runJob(t("importing"), async upd => {
    let k = 0;
    for (const f of files) {
      upd(f.name, k++ / files.length);
      try {
        const m = await M.importFile(f);
        S.edit("addMedia", pr => { const it = Mo.addMedia(pr, m, at, { trackId }); S.select([it.id]); });
      } catch { toast(t("cantOpen", f.name)); }
    }
  });
}

function SavedBadge() {
  const t = useE(), saved = S.useEd(v => v.saved);
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick(x => x + 1), 15000); return () => clearInterval(i); }, []);
  return <span className="ed-saved mu small" title={t("savedLocal")}>{saved ? <><I n="check" s={13} />{t("saved")}</> : t("autoSaved")}</span>;
}
function FormatPick() {
  const t = useE(), f = S.useEd(v => v.p.format);
  const opts: [Format, string][] = [["9:16", "9:16"], ["1:1", "1:1"], ["4:5", "4:5"], ["16:9", "16:9"], ["original", t("fmtOriginal")]];
  return (
    <div className="fmt" role="radiogroup" aria-label={t("format")}>
      {opts.map(([v, l]) => <button key={v} role="radio" aria-checked={f === v} className={f === v ? "on" : ""} title={t("fmt_" + v.replace(":", ""))} onClick={() => S.edit("format", pr => { pr.format = v; })}>
        <span className="fmt-ic" style={v === "original" ? {} : { aspectRatio: v.replace(":", "/") }} />{l}</button>)}
    </div>
  );
}
function JobBar() {
  const j = useJob(), t = useE();
  if (!j) return null;
  const sec = (Date.now() - j.started) / 1000, left = j.frac > 0.05 ? sec / j.frac - sec : 0;
  return (
    <div className="jobbar" role="status">
      <span className="spinner sm" />
      <span className="jb-t"><b>{j.label}</b><span className="mu small">{t("job_" + j.what) !== "job_" + j.what ? t("job_" + j.what) : j.what}{left > 3 ? " · " + t("left", tc(left, 0)) : ""}</span></span>
      <span className="bar"><i style={{ width: (j.frac * 100).toFixed(1) + "%" }} /></span>
      <button className="ib" onClick={j.cancel} title={t("cancel")} aria-label={t("cancel")}><I n="x" s={15} /></button>
    </div>
  );
}
