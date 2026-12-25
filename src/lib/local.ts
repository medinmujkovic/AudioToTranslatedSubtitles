// Projects saved by the editor in this browser (localStorage keys "ss3:<video name>:<length>:<clip start x10>").
// The same format as public/legacy/js/features/projects.js, read here for the Projects page.
export type LocalProject = { key: string; name: string; full: number; clipS: number | null; clipE: number | null; at: number; n: number; thumb: string; first: string; format: string };

export function parseKey(key: string) {
  if (!key.startsWith("ss3:")) return null;
  const rest = key.slice(4), b = rest.lastIndexOf(":"), a = rest.lastIndexOf(":", b - 1);
  if (a < 1 || b <= a) return null;
  const full = +rest.slice(a + 1, b), t = +rest.slice(b + 1);
  return Number.isFinite(full) && Number.isFinite(t) ? { name: rest.slice(0, a), full, clipS: t / 10 } : null;
}
export function localProjects(): LocalProject[] {
  const out: LocalProject[] = [];
  let keys: string[] = [];
  try { keys = Object.keys(localStorage); } catch { return out; }
  for (const key of keys) {
    const k = parseKey(key); if (!k) continue;
    let d: any; try { d = JSON.parse(localStorage.getItem(key) || "null"); } catch { d = null; }
    if (!d || typeof d !== "object") continue;
    const m = d.meta && typeof d.meta === "object" ? d.meta : {}, segs = Array.isArray(d.segs) ? d.segs : [];
    const first = segs.find((g: any) => g && String(g.tr || g.src || "").trim());
    out.push({ key, name: k.name, full: k.full, clipS: m.clipS ?? null, clipE: m.clipE ?? null, at: +m.at || 0, n: segs.length,
      thumb: typeof m.thumb === "string" && m.thumb.startsWith("data:image/") ? m.thumb : "", first: first ? String(first.tr || first.src).slice(0, 90) : "",
      format: d.scene && d.scene.format ? String(d.scene.format) : "original" });
  }
  return out.sort((a, b) => b.at - a.at);
}
export const rawOf = (key: string) => { try { return localStorage.getItem(key) || ""; } catch { return ""; } };
export const putRaw = (key: string, raw: string) => { try { localStorage.setItem(key, raw); return true; } catch { return false; } };
export const removeLocal = (key: string) => { try { localStorage.removeItem(key); } catch { /* nothing */ } };

export const clock = (s: number) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
export const bytes = (b: number) => b < 1024 ? b + " B" : b < 1048576 ? (b / 1024).toFixed(0) + " KB" : (b / 1048576).toFixed(1).replace(".", ",") + " MB";
export function ago(ms: number, lang: string) {
  const d = (Date.now() - ms) / 1000, bs = lang !== "en";
  if (!ms) return bs ? "nepoznato" : "unknown";
  if (d < 90) return bs ? "upravo" : "just now";
  if (d < 3600) { const n = Math.round(d / 60); return bs ? `prije ${n} min` : `${n} min ago`; }
  if (d < 86400) { const n = Math.round(d / 3600); return bs ? `prije ${n} h` : `${n} h ago`; }
  const n = Math.round(d / 86400); return bs ? (n === 1 ? "juče" : `prije ${n} dana`) : (n === 1 ? "yesterday" : `${n} days ago`);
}
