import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { usePrefs } from "../lib/prefs";
import { useSession } from "../lib/session";
import { ago, clock } from "../lib/local";
import { setPending } from "../editor/jobs";
import { listProjects, type ProjectMeta } from "../editor/db";
import { Icon } from "../components/ui";
import { useUsage } from "../components/Layout";

// choose or drop files: a new project opens in the editor with them; "clips" opens the panel that finds the best parts
export function useOpenVideo() {
  const nav = useNavigate(), input = useRef<HTMLInputElement>(null), panel = useRef("");
  const open = (fs: FileList | File[] | null | undefined, p = panel.current) => { const list = Array.from(fs || []); if (!list.length) return; setPending(list, p); panel.current = ""; nav("/editor"); };
  const picker = <input ref={input} type="file" multiple accept="video/*,audio/*,image/*" hidden onChange={e => { open(e.target.files); e.target.value = ""; }} />;
  return { open, pick: (p = "") => { panel.current = p; input.current && input.current.click(); }, picker };
}

export default function Home() {
  const { t, lang } = usePrefs(), { me } = useSession(), usage = useUsage(), { open, pick, picker } = useOpenVideo();
  const [hot, setHot] = useState(false);
  const [recent, setRecent] = useState<ProjectMeta[]>([]);
  useEffect(() => { listProjects().then(r => setRecent(r.slice(0, 4))).catch(() => {}); }, []);
  return (
    <div className="home">
      {picker}
      <section className="hero card rise">
        <div className="hero-txt">
          <h1>{t("heroT")}</h1>
          <p className="mu">{t("heroD")}</p>
        </div>
        <button className={"drop" + (hot ? " hot" : "")} onClick={() => pick()}
          onDragOver={e => { e.preventDefault(); setHot(true); }} onDragLeave={() => setHot(false)}
          onDrop={e => { e.preventDefault(); setHot(false); open(e.dataTransfer.files); }}>
          <span className="drop-ic"><Icon n="upload" s={26} /></span>
          <span><b>{hot ? t("dropHot") : t("dropT")}</b><span className="mu">{t("dropD")}</span></span>
        </button>
        <div className="choices">
          <button className="choice" onClick={() => pick()}><span className="ci"><Icon n="film" /></span><b>{t("wholeT")}</b><span className="mu small">{t("wholeD")}</span></button>
          <button className="choice" onClick={() => pick("ai")}><span className="ci alt"><Icon n="scissors" /></span><b>{t("clipsT")}</b><span className="mu small">{t("clipsD")}</span></button>
        </div>
      </section>

      <aside className="side">
        <section className="card rise" style={{ animationDelay: "60ms" }}>
          <div className="sec-h"><h2>{t("recent")}</h2><Link to="/projects" className="small">{t("seeAll")} →</Link></div>
          {recent.length ? (
            <div className="plist">
              {recent.map((p, i) => (
                <Link key={p.id} to={"/editor/" + p.id} className="pcard rise" style={{ animationDelay: 80 + i * 60 + "ms" }}>
                  <span className="thumb" style={p.thumb ? { backgroundImage: `url(${p.thumb})` } : undefined}><i>{clock(p.dur)}</i></span>
                  <b>{p.name}</b><span className="mu small">{ago(p.updated, lang)} · {p.captions} {t("captions")}</span>
                </Link>
              ))}
            </div>
          ) : <p className="mu empty">{t("noRecent")}</p>}
        </section>
        <section className="card rise usecard" style={{ animationDelay: "120ms" }}>
          {usage && (
            <>
              <div className="sec-h"><b>{t("todayUse")}</b><span className="mu">{t("useMin", Math.round(usage.asrSec / 60), Math.round(usage.limitSec / 60))}</span></div>
              <div className="bar"><i style={{ width: Math.min(100, usage.asrSec / Math.max(1, usage.limitSec) * 100) + "%" }} /></div>
              <p className="mu small">{t("useMore")}</p>
            </>
          )}
          {!me.user && me.accounts !== false && (
            <>
              <p className="small">{t("guestUse", usage ? Math.round(usage.limitSec / 60) : 5, 15)}</p>
              <Link to="/register" className="btn pri sm"><Icon n="user" s={15} />{t("makeAccount")}</Link>
            </>
          )}
        </section>
      </aside>

      <section className="feats">
        {[["mic", "f1T", "f1D"], ["globe", "f2T", "f2D"], ["phone", "f3T", "f3D"]].map(([ic, a, b], i) => (
          <div key={a} className="feat rise" style={{ animationDelay: 160 + i * 70 + "ms" }}><span className="ci"><Icon n={ic} /></span><b>{t(a)}</b><span className="mu small">{t(b)}</span></div>
        ))}
      </section>
    </div>
  );
}
