// Small form pieces of the editor. Sliders never change when the page is scrolled over them (only a drag or the keyboard
// moves them), every value can also be typed, and a section can be folded.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { I } from "./icons";
import { usePrefs } from "../../lib/prefs";
import { tr } from "../i18n";

export const useE = () => { const { lang } = usePrefs(); return (k: string, ...a: (string | number)[]) => tr(lang, k, ...a); };

export function Slider({ label, value, min, max, step = 0.01, onChange, unit = "", fmt, hint }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; unit?: string; fmt?: (v: number) => string; hint?: string }) {
  const [txt, setTxt] = useState(""), [edit, setEdit] = useState(false);
  const show = fmt ? fmt(value) : (Math.round(value / step) * step).toFixed(step >= 1 ? 0 : step >= 0.1 ? 1 : 2).replace(".", ",");
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className="ctl slider" title={hint}>
      <span className="ctl-l">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} style={{ ["--p" as any]: pct + "%" }}
        onWheel={e => (e.currentTarget as HTMLInputElement).blur()} onChange={e => onChange(+e.target.value)} />
      <input className="ctl-v" inputMode="decimal" value={edit ? txt : show + unit} onFocus={() => { setEdit(true); setTxt(show); }}
        onChange={e => setTxt(e.target.value)} onBlur={() => { setEdit(false); const v = parseFloat(txt.replace(",", ".")); if (Number.isFinite(v)) onChange(Math.max(min, Math.min(max, v))); }}
        onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); e.stopPropagation(); }} />
    </label>
  );
}
export function Toggle({ label, checked, onChange, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return <label className="ctl tog" title={hint}><span className="ctl-l">{label}</span><span className="switch"><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} /><i /></span></label>;
}
export function ColorField({ label, value, onChange, swatches }: { label: string; value: string; onChange: (v: string) => void; swatches?: string[] }) {
  return (
    <div className="ctl color">
      <span className="ctl-l">{label}</span>
      <span className="sw-row">
        {(swatches || []).slice(0, 6).map(c => <button key={c} type="button" className={"sw" + (c.toLowerCase() === value.toLowerCase() ? " on" : "")} style={{ background: c }} onClick={() => onChange(c)} aria-label={c} />)}
        <label className="sw pick" style={{ background: value }}><input type="color" value={value} onChange={e => onChange(e.target.value)} /></label>
      </span>
    </div>
  );
}
export function Choice<T extends string>({ label, value, options, onChange }: { label?: string; value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <label className="ctl choice">{label && <span className="ctl-l">{label}</span>}
      <select value={value} onChange={e => onChange(e.target.value as T)}>{options.map(o => <option key={o.v} value={o.v}>{o.label}</option>)}</select>
    </label>
  );
}
export function Section({ title, icon, children, open: o = true, right }: { title: string; icon?: string; children: ReactNode; open?: boolean; right?: ReactNode }) {
  const [open, setOpen] = useState(o);
  return (
    <section className={"sec" + (open ? " open" : "")}>
      <div className="sec-t"><button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>{icon && <I n={icon} s={15} />}<span>{title}</span><I n="chev" s={14} className="chev" /></button>{right}</div>
      {open && <div className="sec-b">{children}</div>}
    </section>
  );
}
// seconds as m:ss.s, and back (also accepts plain seconds)
export const tc = (s: number, frac = 1) => { s = Math.max(0, s); const m = Math.floor(s / 60), x = s - m * 60; return m + ":" + (x < 10 ? "0" : "") + x.toFixed(frac).replace(".", ","); };
export const parseTc = (v: string) => { const t = v.trim().replace(",", "."); const m = t.match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/); return m ? (+(m[1] || 0)) * 60 + +m[2] : NaN; };
export function TimeField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [txt, setTxt] = useState(tc(value, 2)), focus = useRef(false);
  useEffect(() => { if (!focus.current) setTxt(tc(value, 2)); }, [value]);
  return (
    <label className="ctl time"><span className="ctl-l">{label}</span>
      <input inputMode="decimal" value={txt} onFocus={() => { focus.current = true; }} onChange={e => setTxt(e.target.value)}
        onBlur={() => { focus.current = false; const v = parseTc(txt); if (Number.isFinite(v)) onChange(v); else setTxt(tc(value, 2)); }}
        onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); e.stopPropagation(); }} />
    </label>
  );
}
export function Tiles({ children, cols = 3 }: { children: ReactNode; cols?: number }) { return <div className="tiles" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>{children}</div>; }
export function IconBtn({ n, title, onClick, on, disabled, className = "", s = 17 }: { n: string; title: string; onClick?: () => void; on?: boolean; disabled?: boolean; className?: string; s?: number }) {
  return <button type="button" className={"ib " + className + (on ? " on" : "")} title={title} aria-label={title} aria-pressed={on} onClick={onClick} disabled={disabled}><I n={n} s={s} /></button>;
}
// a dialog of the editor (same look as the app's): Esc, the X and a click outside close it
export function Modal({ open, onClose, title, children, wide, icon }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean; icon?: string }) {
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }; addEventListener("keydown", k, true); return () => removeEventListener("keydown", k, true); }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="overlay" onPointerDown={e => e.target === e.currentTarget && onClose()}>
      <div className={"dialog ed-dlg" + (wide ? " wide" : "")} role="dialog" aria-modal="true" aria-label={title}>
        <div className="dlg-h"><h3>{icon && <I n={icon} s={18} />}{title}</h3><button className="ib" onClick={onClose} aria-label="Close"><I n="x" /></button></div>
        {children}
      </div>
    </div>
  );
}
