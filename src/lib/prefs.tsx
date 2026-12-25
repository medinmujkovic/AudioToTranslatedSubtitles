// Look (A/B/C), mode (dark/light/system) and interface language, kept in this browser.
// Changing the language fades the text out and back in, so the switch feels like one movement and not a flash.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { tr, type Lang } from "../i18n";

export type Look = "a" | "b" | "c";
export type Mode = "dark" | "light" | "auto";
type Prefs = { lang: Lang; look: Look; mode: Mode; setLang: (l: Lang) => void; setLook: (l: Look) => void; setMode: (m: Mode) => void; t: (k: string, ...a: (string | number)[]) => string };

const Ctx = createContext<Prefs>(null!);
const read = (k: string, d: string) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
// the old editor keeps its language in its own settings; the first visit follows the browser
function firstLang(): Lang {
  const saved = read("ss30_lang", "");
  if (saved === "bs" || saved === "en") return saved;
  return (navigator.language || "").toLowerCase().startsWith("en") ? "en" : "bs";
}

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [lang, setL] = useState<Lang>(firstLang);
  const [look, setLk] = useState<Look>(() => (["a", "b", "c"].includes(read("ss30_look", "a")) ? read("ss30_look", "a") : "a") as Look);
  const [mode, setM] = useState<Mode>(() => (["dark", "light", "auto"].includes(read("ss30_mode", "dark")) ? read("ss30_mode", "dark") : "dark") as Mode);
  const [sysDark, setSysDark] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => { const m = matchMedia("(prefers-color-scheme: dark)"), f = () => setSysDark(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  // dark by default (an editing studio); "auto" follows the system
  const shown = mode === "auto" ? (sysDark ? "dark" : "light") : mode;
  useEffect(() => { const d = document.documentElement; d.dataset.look = look; d.dataset.mode = shown; d.lang = lang; }, [look, shown, lang]);
  const setLang = useCallback((l: Lang) => {
    if (l === lang) return;
    document.body.classList.add("swapping");
    setTimeout(() => { setL(l); write("ss30_lang", l); requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove("swapping"))); }, 170);
  }, [lang]);
  const v = useMemo<Prefs>(() => ({
    lang, look, mode, setLang,
    setLook: l => { setLk(l); write("ss30_look", l); },
    setMode: m => { setM(m); write("ss30_mode", m); },
    t: (k, ...a) => tr(lang, k, ...a),
  }), [lang, look, mode, setLang]);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
export const usePrefs = () => useContext(Ctx);
export const useT = () => useContext(Ctx).t;
