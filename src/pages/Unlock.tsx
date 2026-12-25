import { useState } from "react";
import { usePrefs } from "../lib/prefs";
import { useSession } from "../lib/session";
import { Btn, Icon } from "../components/ui";

// the browser lost the project key (another browser, private mode, cleared data): the password unlocks it again
export default function Unlock() {
  const { t } = usePrefs(), { unlock } = useSession();
  const [pw, setPw] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  return (
    <form className="tile unlock" onSubmit={async e => { e.preventDefault(); setBusy(true); setErr(""); try { await unlock(pw); } catch { setErr(t("eWrong")); } setBusy(false); }}>
      <span className="ci"><Icon n="lock" /></span>
      <div><b>{t("unlockT")}</b><p className="mu small">{t("unlockD")}</p></div>
      <input className="input" type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} placeholder={t("password")} aria-label={t("password")} />
      <Btn className="pri" disabled={busy || !pw}>{busy ? t("working") : t("unlock")}</Btn>
      <span className="err" aria-live="polite">{err}</span>
    </form>
  );
}
