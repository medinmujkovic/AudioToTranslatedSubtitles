// The brand kit (colours, fonts and a logo, put on any project with one click) and series templates (the look of one
// project saved by name: format, background, caption look, titles and effects, for the next episode of a series).
// Both are kept in this browser and, when signed in, also in the account, encrypted, so they follow the person.
import { useEffect, useRef, useState } from "react";
import type { CaptionStyle, Item, Project } from "../types";
import * as Mo from "../model";
import * as S from "../store";
import { I } from "./icons";
import { ColorField, Choice, Section, Slider, useE } from "./controls";
import { FontSelect } from "./Inspector";
import { useSession } from "../../lib/session";
import { api } from "../../lib/api";
import { decryptJSON } from "../../lib/vault";
import { useToast } from "../../components/ui";

export type Brand = { colors: string[]; titleFont: string; capFont: string; logo: string; logoPos: "tl" | "tr" | "bl" | "br"; logoSize: number };
export type Tpl = { id: string; name: string; at: number; thumb: string; format: Project["format"]; bg: Project["bg"]; safe: string; cap: CaptionStyle; texts: Item[]; fx: Item[] };
const BK = "ss31_brand", TK = "ss31_tpl", KIT = "ss31:kit";
export const DEF_BRAND: Brand = { colors: ["#FFFFFF", "#FFE600", "#7C3AED", "#111827", "#22D3EE"], titleFont: "Anton", capFont: "Montserrat", logo: "", logoPos: "tr", logoSize: 4 };
const read = <T,>(k: string, d: T): T => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v ?? d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
export const getBrand = (): Brand => ({ ...DEF_BRAND, ...read<Partial<Brand>>(BK, {}) });
export const getTpls = (): Tpl[] => read<Tpl[]>(TK, []);

export function applyBrand(p: Project, b: Brand) {
  p.captions.style = { ...p.captions.style, font: b.capFont, textColor: b.colors[0] || "#FFFFFF", hlColor: b.colors[1] || "#FFE600" };
  for (const tr of p.tracks) if (tr.kind === "text") for (const i of tr.items) if (i.kind !== "image" && i.kind !== "sticker" && i.style) i.style = { ...i.style, font: b.titleFont };
  for (const tr of p.tracks) tr.items = tr.items.filter(i => i.name !== "brand-logo");
  if (b.logo) {
    const d = Math.max(1, Mo.duration(p)), x = b.logoPos.endsWith("l") ? 0.12 : 0.88, y = b.logoPos.startsWith("t") ? (p.format === "9:16" ? 0.17 : 0.1) : 0.86;
    const it = Mo.addText(p, 0, "", { kind: "image", img: b.logo, x, y, anim: "fade", out: "none", name: "brand-logo", style: { ...Mo.defaultTextStyle(), size: b.logoSize } });
    it.start = 0; it.dur = d;
  }
  p.brand = true;
}
export function tplFrom(p: Project, name: string, thumb: string): Tpl {
  const texts = p.tracks.filter(t => t.kind === "text").flatMap(t => t.items).filter(i => i.start < 30).map(i => structuredClone(i));
  const fx = p.tracks.filter(t => t.kind === "fx").flatMap(t => t.items).map(i => structuredClone(i));
  return { id: Mo.uid("tp"), name, at: Date.now(), thumb, format: p.format, bg: { ...p.bg }, safe: p.safe, cap: { ...p.captions.style }, texts, fx };
}
export function applyTpl(p: Project, tp: Tpl) {
  p.format = tp.format; p.bg = { ...tp.bg }; p.safe = tp.safe; p.captions.style = { ...p.captions.style, ...tp.cap };
  const d = Mo.duration(p);
  for (const it of tp.texts) {
    if (it.start > d && d > 0) continue;
    const c = structuredClone(it); c.id = Mo.uid();
    if (c.name === "brand-logo" && d > 0) c.dur = d;
    const tr = Mo.trackOf(p, "text"), s = Mo.freeSpot(tr, c.start, c.dur);
    if (s == null) { const nt = Mo.addTrack(p, "text"); nt.items.push(c); } else { c.start = s; tr.items.push(c); tr.items.sort((a, b) => a.start - b.start); }
  }
  for (const it of tp.fx) { const c = structuredClone(it); c.id = Mo.uid(); const tr = Mo.trackOf(p, "fx"), s = Mo.freeSpot(tr, c.start, c.dur); if (s != null) { c.start = s; tr.items.push(c); } }
  p.template = tp.id;
}
const fileToData = (f: File, max = 600) => new Promise<string>((res, rej) => {
  const im = new Image(), u = URL.createObjectURL(f);
  im.onload = () => { const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas"); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext("2d")!.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); res(c.toDataURL("image/png")); };
  im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("image")); }; im.src = u;
});

export default function BrandPanel() {
  const t = useE(), toast = useToast(), { me, dataKey, saveProject } = useSession();
  const [b, setB] = useState<Brand>(getBrand), [tpls, setTpls] = useState<Tpl[]>(getTpls), [name, setName] = useState("");
  const logoRef = useRef<HTMLInputElement>(null);
  const sync = (nb: Brand, nt: Tpl[]) => { if (me.user && dataKey) saveProject(KIT, JSON.stringify({ brand: nb, tpls: nt.map(x => ({ ...x, thumb: x.thumb.length < 30000 ? x.thumb : "" })) }), "kit").catch(() => {}); };
  const saveB = (nb: Brand) => { setB(nb); write(BK, nb); sync(nb, tpls); };
  const saveT = (nt: Tpl[]) => { if (!write(TK, nt)) { toast(t("noRoomLocal")); return; } setTpls(nt); sync(b, nt); };
  // on a new computer the kit comes back from the account
  useEffect(() => {
    if (!me.user || !dataKey || localStorage.getItem(BK) || localStorage.getItem(TK)) return;
    (async () => {
      const r = await api<{ projects: { id: string; meta: string }[] }>("/api/projects");
      for (const x of r.projects) { try { const m = await decryptJSON<{ key: string }>(dataKey, x.meta); if (m.key !== KIT) continue; const full = await api<{ body: string }>("/api/projects/" + x.id); const body = await decryptJSON<{ raw: string }>(dataKey, full.body); const kit = JSON.parse(body.raw); if (kit.brand) { setB({ ...DEF_BRAND, ...kit.brand }); write(BK, kit.brand); } if (Array.isArray(kit.tpls)) { setTpls(kit.tpls); write(TK, kit.tpls); } return; } catch { /* other entries */ } }
    })().catch(() => {});
  }, [me.user, dataKey]);
  const snap = () => { const c = document.querySelector<HTMLCanvasElement>(".pv-canvas"); if (!c) return ""; try { const k = 220 / Math.max(c.width, c.height), x = document.createElement("canvas"); x.width = Math.round(c.width * k); x.height = Math.round(c.height * k); x.getContext("2d")!.drawImage(c, 0, 0, x.width, x.height); return x.toDataURL("image/jpeg", 0.75); } catch { return ""; } };
  return (
    <div className="stack">
      <input ref={logoRef} type="file" accept="image/png,image/webp,image/jpeg,image/svg+xml" hidden onChange={async e => { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (!f) return; try { saveB({ ...b, logo: await fileToData(f) }); } catch { toast(t("cantOpen", f.name)); } }} />
      <Section title={t("brandKit")} icon="brand">
        <p className="mu small">{t("brandKitD")}</p>
        <div className="row">{b.colors.map((c, k) => <label key={k} className="sw pick big" style={{ background: c }} title={t("brandColor", k + 1)}><input type="color" value={c} onChange={e => { const cs = [...b.colors]; cs[k] = e.target.value; saveB({ ...b, colors: cs }); }} /></label>)}</div>
        <FontSelect label={t("titleFont")} value={b.titleFont} onChange={v => saveB({ ...b, titleFont: v })} />
        <FontSelect label={t("capFont")} value={b.capFont} onChange={v => saveB({ ...b, capFont: v })} />
        <div className="logo-row">
          <span className="logo-box">{b.logo ? <img src={b.logo} alt="" /> : <I n="image" s={22} />}</span>
          <div className="stack"><button className="btn sm" onClick={() => logoRef.current && logoRef.current.click()}><I n="upload" s={14} />{b.logo ? t("changeLogo") : t("addLogo")}</button>{b.logo && <button className="btn sm ghost" onClick={() => saveB({ ...b, logo: "" })}><I n="trash" s={14} />{t("removeLogo")}</button>}</div>
        </div>
        {b.logo && <><Choice label={t("logoPos")} value={b.logoPos} onChange={v => saveB({ ...b, logoPos: v })} options={[{ v: "tl", label: t("pos_tl") }, { v: "tr", label: t("pos_tr") }, { v: "bl", label: t("pos_bl") }, { v: "br", label: t("pos_br") }]} />
          <Slider label={t("logoSize")} value={b.logoSize} min={1} max={12} step={0.5} onChange={v => saveB({ ...b, logoSize: v })} /></>}
        <p className="note"><I n="warn" s={14} />{t("logoRights")}</p>
        <button className="btn pri wide" onClick={() => { S.edit("brand", p => applyBrand(p, b)); toast(t("brandApplied")); }}><I n="check" s={15} />{t("applyBrand")}</button>
      </Section>
      <Section title={t("seriesTpl")} icon="layers">
        <p className="mu small">{t("seriesTplD")}</p>
        <div className="row"><input className="input" value={name} onChange={e => setName(e.target.value)} placeholder={t("tplName")} onKeyDown={e => e.stopPropagation()} />
          <button className="btn" disabled={!name.trim()} onClick={() => { const tp = tplFrom(S.ed.get().p, name.trim().slice(0, 60), snap()); saveT([tp, ...tpls].slice(0, 30)); setName(""); toast(t("tplSaved", tp.name)); }}><I n="save" s={14} />{t("save")}</button></div>
        {!tpls.length && <p className="mu small">{t("noTpl")}</p>}
        <div className="tiles" style={{ gridTemplateColumns: "repeat(2,minmax(0,1fr))" }}>{tpls.map(tp => (
          <div key={tp.id} className="tile-p tpl">
            <span className="tthumb" style={tp.thumb ? { backgroundImage: `url(${tp.thumb})` } : undefined}><i>{tp.format}</i></span>
            <span>{tp.name}</span>
            <span className="row"><button className="btn xs pri" onClick={() => { S.edit("template", p => applyTpl(p, tp)); toast(t("tplApplied", tp.name)); }}>{t("apply")}</button><button className="ib xs" onClick={() => saveT(tpls.filter(x => x.id !== tp.id))} title={t("delete")} aria-label={t("delete")}><I n="trash" s={13} /></button></span>
          </div>
        ))}</div>
      </Section>
    </div>
  );
}
