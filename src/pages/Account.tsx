import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { usePrefs, type Look, type Mode } from "../lib/prefs";
import { useSession } from "../lib/session";
import { bytes } from "../lib/local";
import { Btn, Dialog, Icon, Seg, useToast } from "../components/ui";
import Unlock from "./Unlock";

// one look as a small live sample, so the choice is made by seeing it
function LookCard({ l, on, pick }: { l: Look; on: boolean; pick: () => void }) {
  const { t } = usePrefs();
  return (
    <button className={"lookcard" + (on ? " on" : "")} onClick={pick} data-look={l} aria-pressed={on}>
      <span className="lk-prev"><i className="lk-bar" /><i className="lk-a" /><i className="lk-b" /><i className="lk-c" /></span>
      <b>{t("look" + l.toUpperCase())}</b><span className="mu small">{t("look" + l.toUpperCase() + "D")}</span>
    </button>
  );
}

export default function Account() {
  const { t, look, setLook, mode, setMode, lang, setLang } = usePrefs(), s = useSession(), toast = useToast(), nav = useNavigate();
  const [pw, setPw] = useState({ old: "", nw: "" }), [err, setErr] = useState(""), [del, setDel] = useState(false), [delPw, setDelPw] = useState("");
  if (s.ready && !s.me.user) return <Navigate to="/login" replace />;
  const m = s.me, lim = m.limits, use = m.usage;
  return (
    <div className="account">
      <div className="phead rise"><div><h1>{t("accT")}</h1><p className="mu">{m.user && m.user.email}</p></div>
        <Btn onClick={async () => { await s.logout(); nav("/"); }}><Icon n="logout" s={16} />{t("logout")}</Btn></div>
      <div className="acc-grid">
        <section className="card rise">
          <h2>{t("look")}</h2>
          <div className="looks">{(["a", "b", "c"] as Look[]).map(l => <LookCard key={l} l={l} on={look === l} pick={() => setLook(l)} />)}</div>
          <div className="row between"><span className="lbl">{t("mode")}</span>
            <Seg value={mode} onChange={(v: Mode) => setMode(v)} options={[{ v: "dark", label: <><Icon n="moon" s={14} /> {t("modeDark")}</> }, { v: "light", label: <><Icon n="sun" s={14} /> {t("modeLight")}</> }, { v: "auto", label: t("modeAuto") }]} /></div>
          <div className="row between"><span className="lbl">{t("langName")}</span>
            <Seg value={lang} onChange={setLang} options={[{ v: "bs", label: "Bosanski" }, { v: "en", label: "English" }]} /></div>
        </section>
        <section className="card rise" style={{ animationDelay: "60ms" }}>
          <div className="sec-h"><h2>{t("plan")}</h2><span className={"chip" + (m.user && m.user.plan === "pro" ? " acc" : "")}>{m.user && m.user.plan === "pro" ? t("planPro") : t("planFree")}</span></div>
          {lim && <ul className="planlist">
            <li><Icon n="mic" s={16} />{t("planAsr", lim.asrMin)}</li>
            <li><Icon n="folder" s={16} />{lim.maxProjects === null ? t("planProjAll") : t("planProj", lim.maxProjects)}</li>
            <li><Icon n="film" s={16} />{t("planHeight", lim.maxHeight)}</li>
          </ul>}
          {use && lim && <><div className="sec-h"><b>{t("todayUse")}</b><span className="mu">{t("useMin", Math.round(use.asrSec / 60), lim.asrMin)}</span></div>
            <div className="bar"><i style={{ width: Math.min(100, use.asrSec / Math.max(60, lim.asrMin * 60) * 100) + "%" }} /></div>
            <p className="mu small">{t("storage", use.projects, bytes(use.bytes))}</p></>}
          {m.user && m.user.plan !== "pro" && <p className="mu small">{t("proSoon")}</p>}
        </section>
        <section className="card rise" style={{ animationDelay: "120ms" }}>
          <h2>{t("security")}</h2>
          {!s.dataKey ? <Unlock /> : (
            <form className="form" onSubmit={async e => {
              e.preventDefault(); setErr("");
              if (pw.nw.length < 10) return setErr(t("eShort"));
              try { await s.changePassword(pw.old, pw.nw); setPw({ old: "", nw: "" }); toast(t("pwChanged")); } catch { setErr(t("eWrong")); }
            }}>
              <b>{t("changePw")}</b>
              <input className="input" type="password" autoComplete="current-password" placeholder={t("curPw")} aria-label={t("curPw")} value={pw.old} onChange={e => setPw({ ...pw, old: e.target.value })} />
              <input className="input" type="password" autoComplete="new-password" placeholder={t("newPw")} aria-label={t("newPw")} value={pw.nw} onChange={e => setPw({ ...pw, nw: e.target.value })} />
              <span className="err" aria-live="polite">{err}</span>
              <Btn className="pri" disabled={!pw.old || !pw.nw}><Icon n="key" s={16} />{t("changePw")}</Btn>
            </form>
          )}
          <div className="danger">
            <div><b>{t("delAcc")}</b><p className="mu small">{t("delAccD")}</p></div>
            <Btn className="bad" onClick={() => setDel(true)}><Icon n="trash" s={16} />{t("delAcc")}</Btn>
          </div>
        </section>
      </div>
      <Dialog open={del} onClose={() => setDel(false)} title={t("delAcc")}>
        <p>{t("delAccQ")}</p>
        <input className="input" type="password" value={delPw} onChange={e => setDelPw(e.target.value)} aria-label={t("password")} placeholder={t("password")} />
        <div className="dlg-a"><Btn className="ghost" onClick={() => setDel(false)}>{t("cancel")}</Btn>
          <Btn className="pri" disabled={!delPw} onClick={async () => { try { await s.deleteAccount(delPw); toast(t("deleted")); nav("/"); } catch { toast(t("eWrong")); } }}>{t("delAcc")}</Btn></div>
      </Dialog>
      <p className="mu small center"><Link to="/privacy">{t("privacy")}</Link> · <Link to="/terms">{t("terms")}</Link></p>
    </div>
  );
}
