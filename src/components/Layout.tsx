// The frame of every page: the header (brand, navigation with a sliding marker, today's minutes, language, account),
// the page itself, and the editor frame, which stays loaded while the person visits other pages.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { usePrefs } from "../lib/prefs";
import { useSession } from "../lib/session";
import { api } from "../lib/api";
import * as bridge from "../lib/bridge";
import { BRAND } from "../brand";
import { Icon, Logo, Seg, useToast } from "./ui";

export function useUsage() {
  const { me } = useSession();
  const [u, setU] = useState<{ asrSec: number; limitSec: number } | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => api<any>("/api/usage").then(r => live && r.limitSec !== undefined && setU({ asrSec: r.asrSec, limitSec: r.limitSec })).catch(() => {});
    load(); const id = setInterval(load, 60000); return () => { live = false; clearInterval(id); };
  }, [me.user && me.user.id]);
  return u;
}

function Nav() {
  const { t } = usePrefs(), { me } = useSession(), loc = useLocation();
  const box = useRef<HTMLElement>(null), pill = useRef<HTMLSpanElement>(null);
  const items = [{ to: "/", n: "home", k: "navHome" }, { to: "/projects", n: "folder", k: "navProjects" }, { to: "/editor", n: "film", k: "navEditor" },
    ...(me.user && me.user.role === "admin" ? [{ to: "/admin", n: "shield", k: "navAdmin" }] : [])];
  useLayoutEffect(() => {
    const on = box.current && box.current.querySelector<HTMLElement>("a.active");
    if (pill.current) { pill.current.style.opacity = on ? "1" : "0"; if (on) { pill.current.style.left = on.offsetLeft + "px"; pill.current.style.width = on.offsetWidth + "px"; } }
  });
  return (
    <nav className="nav" ref={box} aria-label="Main">
      <span className="pill" ref={pill} />
      {items.map(i => <NavLink key={i.to} to={i.to} end={i.to === "/"}><Icon n={i.n} s={16} /><span className="lang-fade">{t(i.k)}</span></NavLink>)}
      <span hidden>{loc.pathname}</span>
    </nav>
  );
}

function EditorHost({ visible }: { visible: boolean }) {
  const { t, lang } = usePrefs(), { me, dataKey, saveProject } = useSession(), toast = useToast();
  const [loaded, setLoaded] = useState(false), [opened, setOpened] = useState(visible);
  useEffect(() => { if (visible) setOpened(true); }, [visible]);
  useEffect(() => { bridge.send({ type: "lang", lang }); }, [lang]);
  // the plan's export rules go to the editor (guests follow the free plan's watermark setting through /api/config)
  useEffect(() => { if (me.limits) bridge.send({ type: "plan", plan: me.limits }); else fetch("/api/config").then(r => r.json()).then((c: any) => c.free && bridge.send({ type: "plan", plan: c.free })).catch(() => {}); }, [me.limits]);
  // with automatic saving on (the default when signed in), each project the editor saves also goes to the account
  useEffect(() => {
    bridge.onSaved((key, raw, name) => {
      let auto = true; try { auto = localStorage.getItem("ss30_autosync") !== "0"; } catch { /* default on */ }
      if (me.user && dataKey && auto) saveProject(key, raw, name).catch(e => { if (e && e.code === "limit") toast(t("limitHit", me.limits && me.limits.maxProjects ? me.limits.maxProjects : 0)); });
    });
  }, [me, dataKey, saveProject, toast, t]);
  if (!opened) return null;
  return (
    <div className={"edhost" + (visible ? " on" : "")} aria-hidden={!visible}>
      {!loaded && <div className="edload"><span className="spinner" />{t("edLoading")}</div>}
      <iframe ref={f => bridge.attach(f)} title={t("navEditor")} src="/legacy/index.html?embedded=1" onLoad={() => { setLoaded(true); bridge.send({ type: "lang", lang }); }} allow="fullscreen; clipboard-write" />
    </div>
  );
}

export default function Layout() {
  const { t, lang, setLang } = usePrefs(), { me } = useSession(), loc = useLocation(), nav = useNavigate(), usage = useUsage();
  // the new editor fills the page under the header; the classic one (/editor/classic) runs in its frame
  const classic = loc.pathname === "/editor/classic", onEditor = loc.pathname.startsWith("/editor") && !classic;
  useEffect(() => { document.title = BRAND.name + (loc.pathname === "/" ? "" : " · " + t((loc.pathname.startsWith("/editor") ? "navEditor" : { "/projects": "navProjects", "/admin": "navAdmin", "/account": "account", "/login": "signIn" }[loc.pathname]) || "navHome")); }, [loc.pathname, t]);
  const min = (s: number) => Math.round(s / 60);
  const hot = usage && usage.limitSec > 0 && usage.asrSec / usage.limitSec > 0.85;
  return (
    <div className={"shell" + (classic ? " editing" : "") + (onEditor ? " editor2" : "")}>
      <header className="hdr">
        <Link to="/" className="brand" aria-label={BRAND.name}><Logo /><span>{BRAND.name}</span></Link>
        <Nav />
        <span className="grow" />
        {usage && usage.limitSec > 0 && (
          <Link to={me.user ? "/account" : "/login"} className={"usage" + (hot ? " hot" : "")} title={t("useMore")}>
            <Icon n="mic" s={14} /><span className="lang-fade">{t("usageChip", min(usage.asrSec), min(usage.limitSec))}</span>
            <span className="bar"><i style={{ width: Math.min(100, usage.asrSec / usage.limitSec * 100) + "%" }} /></span>
          </Link>
        )}
        <Seg label={t("langName")} value={lang} onChange={setLang} accent options={[{ v: "bs", label: "BS" }, { v: "en", label: "EN" }]} />
        {me.user
          ? <button className="avatar" onClick={() => nav("/account")} title={me.user.email} aria-label={t("account")}>{me.user.email[0].toUpperCase()}</button>
          : <Link to="/login" className="btn sm pri"><Icon n="user" s={15} /><span className="lang-fade">{t("signIn")}</span></Link>}
      </header>
      {onEditor ? <main className="edmain"><Outlet /></main> : <main className="main lang-fade" hidden={classic}>
        <div key={loc.pathname} className="page"><Outlet /></div>
        <footer className="foot">
          <span>{BRAND.name} · {t("version", BRAND.version)}</span>
          <Link to="/terms">{t("terms")}</Link><Link to="/privacy">{t("privacy")}</Link>
          <a href={BRAND.repo} target="_blank" rel="noreferrer">GitHub</a>
        </footer>
      </main>}
      <EditorHost visible={classic} />
    </div>
  );
}
