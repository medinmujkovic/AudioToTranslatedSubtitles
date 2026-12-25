// The signed-in account: who it is, the plan and today's use, and the project key (held in memory and in this browser).
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, type Me } from "./api";
import * as V from "./vault";

type Session = {
  me: Me; ready: boolean; dataKey: V.U8 | null;
  refresh: () => Promise<void>;
  register: (email: string, password: string) => Promise<string>;
  login: (email: string, password: string) => Promise<void>;
  unlock: (password: string) => Promise<void>;
  logout: () => Promise<void>;
  recover: (email: string, key: string, password: string) => Promise<void>;
  changePassword: (oldPw: string, newPw: string) => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
  saveProject: (localKey: string, raw: string, name: string) => Promise<void>;
};
const Ctx = createContext<Session>(null!);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me>({ user: null });
  const [ready, setReady] = useState(false);
  const [dataKey, setKey] = useState<V.U8 | null>(null);

  const refresh = useCallback(async () => {
    try {
      const m = await api<Me>("/api/auth/me"); setMe(m);
      if (m.user) { const k = await V.loadKey(m.user.id); setKey(k); } else setKey(null);
    } catch { setMe({ user: null, accounts: false }); }
    setReady(true);
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const keep = async (userId: string, key: V.U8) => { setKey(key); await V.keepKey(userId, key); };

  const register = useCallback(async (email: string, password: string) => {
    const a = await V.newAccount(password);
    await api("/api/auth/register", { body: { email, salt: a.salt, auth: a.auth, wrap: a.wrap, recAuth: a.recAuth, rwrap: a.rwrap } });
    const m = await api<Me>("/api/auth/me"); setMe(m);
    if (m.user) await keep(m.user.id, a.dataKey);
    return a.recovery;
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const s = await api<{ salt: string; iters: number }>("/api/auth/salt?email=" + encodeURIComponent(email.trim().toLowerCase()));
    const p = await V.fromPassword(password, s.salt, s.iters);
    const r = await api<{ wrap: string }>("/api/auth/login", { body: { email, auth: p.auth } });
    const key = await V.unwrap(p.kek, r.wrap);
    const m = await api<Me>("/api/auth/me"); setMe(m);
    if (m.user) await keep(m.user.id, key);
  }, []);

  const unlock = useCallback(async (password: string) => {
    if (!me.user || !me.unlock) throw new ApiError(401, "Not signed in", "auth");
    const p = await V.fromPassword(password, me.unlock.salt, me.unlock.iters);
    let key: V.U8;
    try { key = await V.unwrap(p.kek, me.unlock.wrap); } catch { throw new ApiError(401, "Wrong password", "wrong"); }
    await keep(me.user.id, key);
  }, [me]);

  const logout = useCallback(async () => {
    await api("/api/auth/logout", { body: {} }).catch(() => {});
    await V.keepKey("", null); setKey(null); setMe({ user: null, accounts: true });
  }, []);

  const recover = useCallback(async (email: string, key: string, password: string) => {
    const r = await V.fromRecovery(key); if (!r) throw new ApiError(400, "Bad key", "key");
    const start = await api<{ rwrap: string }>("/api/auth/recover/start", { body: { email, recAuth: r.recAuth } });
    const dk = await V.unwrap(r.rkek, start.rwrap);
    const salt = V.toHex(crypto.getRandomValues(new Uint8Array(16))), p = await V.fromPassword(password, salt);
    await api("/api/auth/recover/finish", { body: { email, recAuth: r.recAuth, salt, auth: p.auth, wrap: await V.rewrap(p.kek, dk) } });
    const m = await api<Me>("/api/auth/me"); setMe(m);
    if (m.user) await keep(m.user.id, dk);
  }, []);

  const changePassword = useCallback(async (oldPw: string, newPw: string) => {
    if (!me.unlock || !dataKey) throw new ApiError(401, "Locked", "auth");
    const old = await V.fromPassword(oldPw, me.unlock.salt, me.unlock.iters);
    const salt = V.toHex(crypto.getRandomValues(new Uint8Array(16))), p = await V.fromPassword(newPw, salt);
    await api("/api/auth/password", { body: { oldAuth: old.auth, salt, auth: p.auth, wrap: await V.rewrap(p.kek, dataKey) } });
    await refresh();
  }, [me, dataKey, refresh]);

  const deleteAccount = useCallback(async (password: string) => {
    if (!me.unlock) throw new ApiError(401, "Not signed in", "auth");
    const p = await V.fromPassword(password, me.unlock.salt, me.unlock.iters);
    await api("/api/auth/delete", { body: { auth: p.auth } });
    await V.keepKey("", null); setKey(null); setMe({ user: null, accounts: true });
  }, [me]);

  // a project from the editor goes to the account, encrypted; the name is in the encrypted "meta" part too
  const saveProject = useCallback(async (localKey: string, raw: string, name: string) => {
    if (!me.user || !dataKey) return;
    let thumb = "", at = Date.now();
    try { const d = JSON.parse(raw); thumb = (d.meta && d.meta.thumb) || d.thumbS || ""; at = (d.meta && d.meta.at) || d.updated || at; } catch { /* keep defaults */ }
    const id = await V.projectId(dataKey, localKey);
    const meta = await V.encryptJSON(dataKey, { key: localKey, name, at, thumb: thumb.length < 14000 ? thumb : "" });
    await api("/api/projects/" + id, { method: "PUT", body: { meta, body: await V.encryptJSON(dataKey, { key: localKey, raw }) } });
  }, [me.user, dataKey]);

  const v = useMemo(() => ({ me, ready, dataKey, refresh, register, login, unlock, logout, recover, changePassword, deleteAccount, saveProject }),
    [me, ready, dataKey, refresh, register, login, unlock, logout, recover, changePassword, deleteAccount, saveProject]);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
export const useSession = () => useContext(Ctx);
