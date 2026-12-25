import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { usePrefs } from "../lib/prefs";
import { useSession } from "../lib/session";
import { api } from "../lib/api";
import { ago, bytes } from "../lib/local";
import { Btn, Dialog, Icon, useToast } from "../components/ui";

type U = { id: string; email: string; role: string; plan: string; limits: string | null; blocked: number; created: number; last_seen: number | null; projects: number; bytes: number; asr_today: number | null };
type PlanCfg = { asrMin: number; maxProjects: number | null; maxHeight: number; watermark: boolean; aiDay: number };
type Cfg = { free: PlanCfg; pro: PlanCfg; proEnabled: boolean; guestMin: number; guestAi: number; registrationOpen: boolean };

function PlanForm({ name, p, set }: { name: string; p: PlanCfg; set: (p: PlanCfg) => void }) {
  const { t } = usePrefs();
  return (
    <div className="tile planform">
      <b>{name}</b>
      <label>{t("asrMin")}<input className="input" type="number" min={0} value={p.asrMin} onChange={e => set({ ...p, asrMin: +e.target.value })} /></label>
      <label>{t("maxProj")}<input className="input" type="number" min={0} value={p.maxProjects ?? ""} onChange={e => set({ ...p, maxProjects: e.target.value === "" ? null : +e.target.value })} /></label>
      <label>{t("maxHeight")}<select className="input" value={p.maxHeight} onChange={e => set({ ...p, maxHeight: +e.target.value })}>{[720, 1080].map(h => <option key={h} value={h}>{h}p</option>)}</select></label>
      <label>{t("aiDay")}<input className="input" type="number" min={0} value={p.aiDay ?? 0} onChange={e => set({ ...p, aiDay: +e.target.value })} /></label>
      <label className="switch"><input type="checkbox" checked={p.watermark} onChange={e => set({ ...p, watermark: e.target.checked })} /><i /><span>{t("watermark")}</span></label>
    </div>
  );
}

export default function Admin() {
  const { t, lang } = usePrefs(), { me, ready } = useSession(), toast = useToast();
  const [stats, setStats] = useState<any>(null), [users, setUsers] = useState<U[]>([]), [q, setQ] = useState(""), [cfg, setCfg] = useState<Cfg | null>(null), [del, setDel] = useState<U | null>(null);
  const load = useCallback(async () => {
    const [s, u] = await Promise.all([api("/api/admin/stats"), api<{ users: U[] }>("/api/admin/users?q=" + encodeURIComponent(q))]);
    setStats(s); setUsers(u.users); setCfg(c => c || s.config);
  }, [q]);
  useEffect(() => { if (me.user && me.user.role === "admin") load().catch(e => toast(e.message)); }, [me.user, load, toast]);
  if (ready && (!me.user || me.user.role !== "admin")) return <Navigate to="/" replace />;
  const patch = async (u: U, body: any) => { await api("/api/admin/users/" + u.id, { method: "PATCH", body }); load(); toast(t("savedOk")); };
  const own = (u: U) => { try { return u.limits ? JSON.parse(u.limits).asrMin ?? "" : ""; } catch { return ""; } };
  return (
    <div className="admin">
      <div className="phead rise"><div><h1>{t("admT")}</h1><p className="mu">{t("admD")}</p></div></div>
      {stats && <div className="stats">{[
        ["user", "stUsers", stats.users.n], ["spark", "stActive", stats.activeToday], ["mic", "stAsr", Math.round((stats.asr.s || 0) / 60)], ["folder", "stProj", `${stats.projects.n} · ${bytes(stats.projects.b)}`],
      ].map(([ic, k, v], i) => <div key={k} className="stat rise" style={{ animationDelay: i * 50 + "ms" }}><span className="ci"><Icon n={ic} /></span><span className="mu small">{t(k)}</span><b>{v}</b></div>)}</div>}

      <section className="card rise">
        <div className="sec-h"><h2>{t("users")}</h2><label className="searchbox"><Icon n="search" s={16} /><input className="input" value={q} onChange={e => setQ(e.target.value)} placeholder={t("searchUsers")} /></label></div>
        <div className="scroll"><table className="utable">
          <thead><tr><th>{t("colEmail")}</th><th>{t("colPlan")}</th><th>{t("colToday")}</th><th>{t("colOwn")}</th><th>{t("colProj")}</th><th>{t("colSeen")}</th><th /></tr></thead>
          <tbody>{users.map(u => (
            <tr key={u.id} className={u.blocked ? "off" : ""}>
              <td className="name">{u.email} {u.role === "admin" && <span className="chip acc">{t("admin")}</span>} {!!u.blocked && <span className="chip">{t("blocked")}</span>}</td>
              <td><button className={"chip" + (u.plan === "pro" ? " acc" : "")} onClick={() => patch(u, { plan: u.plan === "pro" ? "free" : "pro" })} title={u.plan === "pro" ? t("makeFree") : t("makePro")}>{u.plan === "pro" ? "Pro" : t("planFree")}</button></td>
              <td>{Math.round((u.asr_today || 0) / 60)} min</td>
              <td><input className="input mini" type="number" min={0} defaultValue={own(u)} placeholder="—" onBlur={e => { const v = e.target.value; if (String(v) !== String(own(u))) patch(u, { limits: v === "" ? null : { asrMin: +v } }); }} aria-label={t("colOwn")} /></td>
              <td>{u.projects} · {bytes(u.bytes)}</td>
              <td className="mu">{u.last_seen ? ago(u.last_seen, lang) : t("never")}</td>
              <td className="acts">{u.id !== me.user!.id && <><Btn className="sm ghost" onClick={() => patch(u, { blocked: !u.blocked })}>{u.blocked ? t("unblock") : t("block")}</Btn>
                <button className="ib" onClick={() => setDel(u)} aria-label={t("del")}><Icon n="trash" s={16} /></button></>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>

      {cfg && <section className="card rise">
        <div className="sec-h"><h2>{t("plans")}</h2><Btn className="pri sm" onClick={async () => { setCfg(await api("/api/admin/settings", { method: "PUT", body: cfg })); toast(t("savedOk")); }}><Icon n="check" s={15} />{t("save")}</Btn></div>
        <div className="plans">
          <PlanForm name={t("planFree")} p={cfg.free} set={p => setCfg({ ...cfg, free: p })} />
          <PlanForm name="Pro" p={cfg.pro} set={p => setCfg({ ...cfg, pro: p })} />
          <div className="tile planform">
            <label>{t("guestMin")}<input className="input" type="number" min={0} value={cfg.guestMin} onChange={e => setCfg({ ...cfg, guestMin: +e.target.value })} /></label>
            <label>{t("guestAi")}<input className="input" type="number" min={0} value={cfg.guestAi ?? 0} onChange={e => setCfg({ ...cfg, guestAi: +e.target.value })} /></label>
            <label className="switch"><input type="checkbox" checked={cfg.proEnabled} onChange={e => setCfg({ ...cfg, proEnabled: e.target.checked })} /><i /><span>{t("proOn")}</span></label>
            <label className="switch"><input type="checkbox" checked={cfg.registrationOpen} onChange={e => setCfg({ ...cfg, registrationOpen: e.target.checked })} /><i /><span>{t("regOpen")}</span></label>
          </div>
        </div>
      </section>}
      <Dialog open={!!del} onClose={() => setDel(null)} title={t("del")}>
        <p>{del && t("delUserQ", del.email)}</p>
        <div className="dlg-a"><Btn className="ghost" onClick={() => setDel(null)}>{t("cancel")}</Btn>
          <Btn className="pri" onClick={async () => { await api("/api/admin/users/" + del!.id, { method: "DELETE" }); setDel(null); load(); }}>{t("del")}</Btn></div>
      </Dialog>
    </div>
  );
}
