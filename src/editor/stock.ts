// Free outside material, with the person's own free keys (kept in this browser): Pexels photos and videos (free to use,
// the photographer and Pexels are named with every result) and Freesound sounds (only CC0, public domain, so nothing
// has to be credited). The calls go through the site's /api/ext proxy because these services do not answer browser pages.
import { getSet } from "./speech";

const ext = (host: string, path: string) => `/api/ext/${host}${path}`;
async function getJSON(url: string, auth: string) {
  const r = await fetch(url, { headers: { "X-Ext-Auth": auth } });
  if (r.status === 401 || r.status === 403) throw new Error("key");
  if (r.status === 429) throw new Error("rate");
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json() as Promise<any>;
}

export type Stock = { id: string; kind: "image" | "video" | "audio"; thumb: string; file: string; name: string; dur?: number; w?: number; h?: number; credit: string; page: string };
const viaProxy = (u: string) => { try { const x = new URL(u); return ext(x.hostname, x.pathname + x.search); } catch { return ""; } };

export async function pexels(q: string, kind: "image" | "video", orientation: "portrait" | "landscape" | "square"): Promise<Stock[]> {
  const key = getSet().pexelsKey; if (!key) throw new Error("nokey");
  const qs = `?query=${encodeURIComponent(q)}&per_page=24&orientation=${orientation}`;
  if (kind === "image") {
    const j = await getJSON(ext("api.pexels.com", "/v1/search" + qs), key);
    return (j.photos || []).map((p: any) => ({ id: "px" + p.id, kind: "image", thumb: viaProxy(p.src.medium), file: viaProxy(p.src.large2x || p.src.original), name: p.alt || "Pexels " + p.id, w: p.width, h: p.height, credit: `${p.photographer} / Pexels`, page: p.url }));
  }
  const j = await getJSON(ext("api.pexels.com", "/v1/videos/search" + qs), key);
  return (j.videos || []).map((v: any) => {
    // the largest file up to 1080 on its short side (the export never needs more)
    const files = (v.video_files || []).filter((f: any) => f.file_type === "video/mp4" && f.width && Math.min(f.width, f.height) <= 1080).sort((a: any, b: any) => b.width * b.height - a.width * a.height);
    const f = files[0] || (v.video_files || [])[0];
    return { id: "pv" + v.id, kind: "video", thumb: viaProxy(v.image), file: f ? viaProxy(f.link) : "", name: "Pexels " + v.id, dur: v.duration, w: f && f.width, h: f && f.height, credit: `${v.user && v.user.name} / Pexels`, page: v.url };
  }).filter((x: Stock) => x.file);
}

export async function freesound(q: string): Promise<Stock[]> {
  const key = getSet().freesoundKey; if (!key) throw new Error("nokey");
  // only Creative Commons 0 (public domain): free for any use, also commercial, with no credit needed
  const qs = `?query=${encodeURIComponent(q)}&filter=${encodeURIComponent('license:"Creative Commons 0" duration:[0.2 TO 600]')}&fields=id,name,duration,previews,images,username,license,url&page_size=24`;
  const j = await getJSON(ext("freesound.org", "/apiv2/search/text/" + qs), "Token " + key);
  return (j.results || []).filter((s: any) => /publicdomain\/zero/.test(s.license || "")).map((s: any) => ({
    id: "fs" + s.id, kind: "audio", thumb: s.images ? viaProxy(s.images.waveform_m) : "", file: viaProxy(s.previews["preview-hq-mp3"]), name: s.name, dur: s.duration,
    credit: `${s.username} / Freesound (CC0)`, page: s.url,
  }));
}

export async function download(s: Stock): Promise<File> {
  const r = await fetch(s.file);
  if (!r.ok) throw new Error("HTTP " + r.status);
  const b = await r.blob(), ext2 = s.kind === "audio" ? ".mp3" : s.kind === "video" ? ".mp4" : ".jpg";
  return new File([b], (s.name || s.id).replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 60) + ext2, { type: b.type || (s.kind === "audio" ? "audio/mpeg" : s.kind === "video" ? "video/mp4" : "image/jpeg") });
}

// DeepL with the person's own free key (500 000 characters a month free); lines are kept one to one
export async function deepl(text: string, src: string, tgt: string) {
  const key = getSet().deeplKey; if (!key) throw new Error("nokey");
  const host = key.trim().endsWith(":fx") ? "api-free.deepl.com" : "api.deepl.com";
  const T = (c: string) => ({ en: "EN-US", pt: "PT-PT", zh: "ZH", bs: "", sr: "" } as Record<string, string>)[c] ?? c.toUpperCase();
  const target = T(tgt); if (!target) throw new Error("unsupported");
  const lines = text.split("\n");
  const body: any = { text: lines, target_lang: target, preserve_formatting: true };
  if (src && src !== "auto" && T(src)) body.source_lang = T(src).slice(0, 2);
  const r = await fetch(ext(host, "/v2/translate"), { method: "POST", headers: { "Content-Type": "application/json", "X-Ext-Auth": "DeepL-Auth-Key " + key.trim() }, body: JSON.stringify(body) });
  if (r.status === 456) throw new Error("quota");
  if (!r.ok) throw new Error("DeepL HTTP " + r.status);
  const j: any = await r.json();
  return (j.translations || []).map((x: any) => x.text).join("\n");
}
