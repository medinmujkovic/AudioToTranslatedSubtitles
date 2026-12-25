import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { usePrefs } from "../lib/prefs";
import { useSession } from "../lib/session";
import { ApiError } from "../lib/api";
import { Btn, Icon, Logo } from "../components/ui";
import { BRAND } from "../brand";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function useErr() {
  const { t } = usePrefs();
  return (e: unknown) => {
    const c = e instanceof ApiError ? e.code : "";
    return t({ wrong: "eWrong", exists: "eExists", slow: "eSlow", closed: "eClosed", blocked: "eBlocked", "no-db": "eNoAcc", key: "eKey", email: "eEmail" }[c] || (e instanceof ApiError ? "" : "eNet")) || (e as Error).message;
  };
}
function Shell({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <div className="auth">
      <div className="card authcard rise">
        <div className="auth-h"><Logo size={40} /><h1>{title}</h1><p className="mu">{sub}</p></div>
        {children}
      </div>
      <p className="mu small auth-note"><Icon n="lock" s={13} /> {BRAND.name}</p>
    </div>
  );
}
const Field = ({ label, hint, ...p }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) => (
  <div className="field"><label htmlFor={p.id}>{label}</label><input className="input" {...p} />{hint && <span className="mu small">{hint}</span>}</div>
);

export function Login() {
  const { t } = usePrefs(), { login } = useSession(), nav = useNavigate(), msg = useErr();
  const [email, setEmail] = useState(""), [pw, setPw] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  return (
    <Shell title={t("loginT")} sub={t("loginD")}>
      <form className="form" onSubmit={async e => {
        e.preventDefault(); setErr("");
        if (!EMAIL.test(email.trim())) return setErr(t("eEmail"));
        setBusy(true); try { await login(email.trim(), pw); nav("/projects"); } catch (x) { setErr(msg(x)); } setBusy(false);
      }}>
        <Field id="le" label={t("email")} type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
        <Field id="lp" label={t("password")} type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} />
        <span className="err" aria-live="polite">{err}</span>
        <Btn className="pri wide" disabled={busy}>{busy ? t("working") : t("doLogin")}</Btn>
        <div className="auth-links"><Link to="/register">{t("toRegister")}</Link><Link to="/recover">{t("forgot")}</Link></div>
      </form>
    </Shell>
  );
}

export function Register() {
  const { t } = usePrefs(), { register } = useSession(), nav = useNavigate(), msg = useErr();
  const [email, setEmail] = useState(""), [pw, setPw] = useState(""), [pw2, setPw2] = useState(""), [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [rec, setRec] = useState(""), [kept, setKept] = useState(false), [copied, setCopied] = useState(false);
  if (rec) return (
    <Shell title={t("recT")} sub={t("recD")}>
      <div className="reckey rise" aria-label={t("recKey")}>{rec.split("-").map((g, i) => <span key={i} style={{ animationDelay: i * 60 + "ms" }}>{g}</span>)}</div>
      <div className="row">
        <Btn onClick={async () => { try { await navigator.clipboard.writeText(rec); setCopied(true); } catch { /* not allowed */ } }}><Icon n={copied ? "check" : "copy"} s={16} />{copied ? t("copied") : t("copy")}</Btn>
        <Btn onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([`${BRAND.name}\n${t("recKey")}: ${rec}\n${email}\n`], { type: "text/plain" })); a.download = "subtitle-studio-recovery-key.txt"; a.click(); }}><Icon n="download" s={16} />{t("download")}</Btn>
      </div>
      <label className="check"><input type="checkbox" checked={kept} onChange={e => setKept(e.target.checked)} /><span>{t("recSaved")}</span></label>
      <Btn className="pri wide" disabled={!kept} onClick={() => nav("/projects")}>{t("cont")}<Icon n="arrow" s={16} /></Btn>
    </Shell>
  );
  return (
    <Shell title={t("regT")} sub={t("regD")}>
      <form className="form" onSubmit={async e => {
        e.preventDefault(); setErr("");
        if (!EMAIL.test(email.trim())) return setErr(t("eEmail"));
        if (pw.length < 10) return setErr(t("eShort"));
        if (pw !== pw2) return setErr(t("eMatch"));
        if (!agree) return setErr(t("eAgree"));
        setBusy(true); try { setRec(await register(email.trim(), pw)); } catch (x) { setErr(msg(x)); } setBusy(false);
      }}>
        <Field id="re" label={t("email")} type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
        <Field id="rp" label={t("password")} hint={t("pwHint")} type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} />
        <Field id="rp2" label={t("password2")} type="password" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} />
        <label className="check"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />
          <span>{t("agree", "§T", "§P").split(/(§T|§P)/).map((x, i) => x === "§T" ? <Link key={i} to="/terms" target="_blank">{t("agreeTerms")}</Link> : x === "§P" ? <Link key={i} to="/privacy" target="_blank">{t("agreePrivacy")}</Link> : x)}</span></label>
        <span className="err" aria-live="polite">{err}</span>
        <Btn className="pri wide" disabled={busy}>{busy ? t("working") : t("doRegister")}</Btn>
        <div className="auth-links"><Link to="/login">{t("toLogin")}</Link></div>
      </form>
    </Shell>
  );
}

export function Recover() {
  const { t } = usePrefs(), { recover } = useSession(), nav = useNavigate(), msg = useErr();
  const [email, setEmail] = useState(""), [key, setKey] = useState(""), [pw, setPw] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  return (
    <Shell title={t("forgotT")} sub={t("forgotD")}>
      <form className="form" onSubmit={async e => {
        e.preventDefault(); setErr("");
        if (!EMAIL.test(email.trim())) return setErr(t("eEmail"));
        if (key.replace(/[^A-Za-z0-9]/g, "").length !== 24) return setErr(t("eKey"));
        if (pw.length < 10) return setErr(t("eShort"));
        setBusy(true); try { await recover(email.trim(), key, pw); nav("/projects"); } catch (x) { setErr(msg(x)); } setBusy(false);
      }}>
        <Field id="ve" label={t("email")} type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
        <Field id="vk" label={t("recKey")} placeholder="ABCD-EFGH-JKLM-NPQR-STUV-WXYZ" autoComplete="off" spellCheck={false} value={key} onChange={e => setKey(e.target.value)} className="input mono" />
        <Field id="vp" label={t("newPw")} hint={t("pwHint")} type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} />
        <span className="err" aria-live="polite">{err}</span>
        <Btn className="pri wide" disabled={busy}>{busy ? t("working") : t("setPw")}</Btn>
        <div className="auth-links"><Link to="/login">{t("toLogin")}</Link></div>
      </form>
    </Shell>
  );
}
