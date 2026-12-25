// Small shared pieces: icons, the logo, a segmented switch with a sliding pill, buttons with a press ripple, toasts, a dialog.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from "react";

const P: Record<string, string> = {
  home: '<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>', cloud: '<path d="M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  play: '<path d="M7 4l13 8-13 8z"/>', scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>', trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4-4"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', check: '<path d="M5 12l5 5 9-10"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', logout: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l-5-5 5-5M5 12h11"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>', spark: '<path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/>', arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
};
export function Icon({ n, s = 18, className }: { n: keyof typeof P | string; s?: number; className?: string }) {
  return <svg className={className} width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: P[n] || "" }} />;
}

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <span className="logo-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 32 32" width={size * 0.62} height={size * 0.62}><rect x="3" y="6" width="26" height="20" rx="5" fill="none" stroke="#fff" strokeWidth="2.6" /><path d="M8 17h7M18 17h6M11 21h10" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" /></svg>
    </span>
  );
}

// a button with a short ripple where it was pressed
export function Btn({ className = "", children, onPointerDown, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button className={"btn " + className} {...rest} onPointerDown={e => {
      const b = e.currentTarget, r = b.getBoundingClientRect(), d = document.createElement("span"), s = Math.max(r.width, r.height);
      d.className = "ripple"; d.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
      b.appendChild(d); setTimeout(() => d.remove(), 600); onPointerDown && onPointerDown(e);
    }}>{children}</button>
  );
}

// a segmented switch whose highlight slides to the chosen option
export function Seg<T extends string>({ value, options, onChange, accent, label }: { value: T; options: { v: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; accent?: boolean; label?: string }) {
  const box = useRef<HTMLDivElement>(null), pill = useRef<HTMLSpanElement>(null);
  const place = useCallback(() => {
    const on = box.current && box.current.querySelector<HTMLButtonElement>("button.on");
    if (on && pill.current) { pill.current.style.left = on.offsetLeft + "px"; pill.current.style.width = on.offsetWidth + "px"; }
  }, []);
  useLayoutEffect(place, [value, options.length, place]);
  useEffect(() => { const ro = new ResizeObserver(place); if (box.current) ro.observe(box.current); return () => ro.disconnect(); }, [place]);
  return (
    <div className={"seg" + (accent ? " acc" : "")} ref={box} role="radiogroup" aria-label={label}>
      <span className="pill" ref={pill} />
      {options.map(o => <button key={o.v} type="button" role="radio" aria-checked={o.v === value} className={o.v === value ? "on" : ""} title={o.title} onClick={() => onChange(o.v)}>{o.label}</button>)}
    </div>
  );
}

/* toasts: short messages at the bottom, one at a time, with an optional action */
type Toast = { id: number; text: string; act?: { label: string; run: () => void } };
const ToastCtx = createContext<(text: string, act?: Toast["act"]) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<Toast | null>(null), timer = useRef(0);
  const show = useCallback((text: string, act?: Toast["act"]) => {
    clearTimeout(timer.current); setT({ id: Date.now(), text, act });
    timer.current = window.setTimeout(() => setT(null), act ? 6000 : 3200);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className={"toast" + (t ? " show" : "")} role="status" aria-live="polite">
        {t && <><span>{t.text}</span>{t.act && <button onClick={() => { t.act!.run(); setT(null); }}>{t.act.label}</button>}</>}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/* a dialog over the page, closed with Esc, the X or a click outside */
export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="overlay" onPointerDown={e => e.target === e.currentTarget && onClose()}>
      <div className={"dialog" + (wide ? " wide" : "")} role="dialog" aria-modal="true" aria-label={title}>
        <div className="dlg-h"><h3>{title}</h3><button className="ib" onClick={onClose} aria-label="Close"><Icon n="x" /></button></div>
        {children}
      </div>
    </div>
  );
}
