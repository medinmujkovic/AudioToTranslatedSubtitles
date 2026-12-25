// Media files of a project: adding a file (its length, size and a small picture), keeping it in the browser,
// and the picture and sound elements the preview uses. The waveform of a sound is read piece by piece (features/audioread.js).
import type { Media, MediaKind } from "./types";
import { uid } from "./model";
import { getMedia, putMedia } from "./db";
// @ts-ignore engine module
import { readSound } from "@engine/features/audioread.js";

const blobs = new Map<string, Blob>(), urls = new Map<string, string>(), imgs = new Map<string, HTMLImageElement>();
const peaks = new Map<string, Promise<Float32Array | null>>();
export const PEAK_RATE = 50;     // waveform values per second

export const kindOf = (f: File): MediaKind | null => {
  const t = f.type || "", n = f.name.toLowerCase();
  if (t.startsWith("video/") || /\.(mp4|mov|webm|mkv|m4v|avi)$/.test(n)) return "video";
  if (t.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|avif)$/.test(n)) return "image";
  if (t.startsWith("audio/") || /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/.test(n)) return "audio";
  return null;
};
const once = (el: HTMLElement, ok: string, ms = 15000) => new Promise<boolean>(res => {
  const t = setTimeout(() => res(false), ms);
  el.addEventListener(ok, () => { clearTimeout(t); res(true); }, { once: true });
  el.addEventListener("error", () => { clearTimeout(t); res(false); }, { once: true });
});
async function hasSound(blob: Blob) {
  try {
    // @ts-ignore engine vendor module
    const mb = await import("@engine/vendor/mediabunny.min.mjs");
    const input = new mb.Input({ source: new mb.BlobSource(blob), formats: mb.ALL_FORMATS });
    const a = await input.getPrimaryAudioTrack(); return !!a;
  } catch { return true; }
}
// a small picture of a video or an image, for the library and the timeline
function thumbFrom(src: CanvasImageSource, w: number, h: number) {
  const k = 192 / Math.max(w, h, 1), c = document.createElement("canvas");
  c.width = Math.max(2, Math.round(w * k)); c.height = Math.max(2, Math.round(h * k));
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  try { return c.toDataURL("image/jpeg", 0.72); } catch { return ""; }
}

export async function importFile(file: File): Promise<Media> {
  const kind = kindOf(file);
  if (!kind) throw new Error("unsupported");
  const id = uid("m"), url = URL.createObjectURL(file);
  const m: Media = { id, kind, name: file.name.replace(/\.[^.]+$/, "").slice(0, 100) || "media", size: file.size, mime: file.type, dur: 0, w: 0, h: 0, hasAudio: kind !== "image", added: Date.now() };
  if (kind === "image") {
    const im = new Image(); im.src = url;
    if (!(await once(im, "load"))) { URL.revokeObjectURL(url); throw new Error("image"); }
    m.w = im.naturalWidth; m.h = im.naturalHeight; m.dur = 0; m.thumb = thumbFrom(im, m.w, m.h); imgs.set(id, im);
  } else {
    const v = document.createElement(kind === "video" ? "video" : "audio") as HTMLVideoElement;
    v.preload = "metadata"; v.muted = true; v.src = url;
    if (!(await once(v, "loadedmetadata"))) { URL.revokeObjectURL(url); throw new Error("media"); }
    if (!Number.isFinite(v.duration)) {            // some recorded WebM files do not say their length until the end is read
      v.currentTime = 1e7; await once(v, "timeupdate", 8000); v.currentTime = 0;
    }
    m.dur = Number.isFinite(v.duration) ? Math.round(v.duration * 1000) / 1000 : 0;
    if (kind === "video") {
      m.w = v.videoWidth; m.h = v.videoHeight;
      if (!m.w) { m.kind = "audio"; }                // a video file with only sound
      else {
        v.currentTime = Math.min(1, m.dur * 0.1); await once(v, "seeked", 8000);
        m.thumb = thumbFrom(v, m.w, m.h);
      }
      m.hasAudio = await hasSound(file);
    }
    v.removeAttribute("src"); v.load();
  }
  blobs.set(id, file); urls.set(id, url);
  await putMedia(id, file).catch(() => { /* the browser has no room: the file works until the page is closed */ });
  return m;
}
// makes a project's media ready after it was opened (read from the browser's storage); returns the ids that are missing
export async function ensureAll(ms: Media[]) {
  const missing: string[] = [];
  await Promise.all(ms.map(async m => {
    if (urls.has(m.id)) return;
    const b = await getMedia(m.id).catch(() => undefined);
    if (!b) { missing.push(m.id); return; }
    blobs.set(m.id, b); urls.set(m.id, URL.createObjectURL(b));
    if (m.kind === "image") { const im = new Image(); im.src = urls.get(m.id)!; imgs.set(m.id, im); await once(im, "load"); }
  }));
  return missing;
}
// a file chosen again for a media entry that is not in this browser (a project synced from another computer)
export async function relink(m: Media, file: File) {
  blobs.set(m.id, file); const old = urls.get(m.id); if (old) URL.revokeObjectURL(old);
  urls.set(m.id, URL.createObjectURL(file)); await putMedia(m.id, file).catch(() => {});
  if (m.kind === "image") { const im = new Image(); im.src = urls.get(m.id)!; imgs.set(m.id, im); await once(im, "load"); }
}
export const has = (id?: string) => !!id && urls.has(id);
export const urlOf = (id?: string) => (id ? urls.get(id) || "" : "");
export const blobOf = (id?: string) => (id ? blobs.get(id) : undefined);
export const imageOf = (id?: string) => (id ? imgs.get(id) : undefined);

// The waveform: the loudest value in every 1/50 s (0..1). Long files are read in pieces, the page stays responsive.
export function peaksOf(m: Media) {
  if (!blobs.has(m.id) || m.kind === "image" || !m.hasAudio) return Promise.resolve(null);
  let p = peaks.get(m.id);
  if (!p) {
    p = (async () => {
      try {
        const r = await readSound(blobs.get(m.id), { rate: 4000, mono: true });
        if (!r) return null;
        const a: Float32Array = r.chans[0], step = 4000 / PEAK_RATE, n = Math.ceil(a.length / step), out = new Float32Array(n);
        let top = 0.01;
        for (let k = 0; k < n; k++) { let mx = 0; const s = k * step, e = Math.min(a.length, s + step); for (let i = s; i < e; i++) { const v = Math.abs(a[i]); if (v > mx) mx = v; } out[k] = mx; if (mx > top) top = mx; }
        for (let k = 0; k < n; k++) out[k] = Math.min(1, out[k] / top);
        return out;
      } catch { return null; }
    })();
    peaks.set(m.id, p);
  }
  return p;
}
// the sound of a media file between two times, at a given rate (16000 mono for speech, 48000 stereo for the export)
export async function soundOf(id: string, from: number, to: number, rate: number, mono: boolean, onFrac?: (f: number) => void, cancelled?: () => boolean) {
  const b = blobs.get(id); if (!b) return null;
  try {
    const r = await readSound(b, { from, to, rate, mono, onFrac, cancelled });
    if (r) return r as { chans: Float32Array[]; n: number; sr: number };
  } catch (e: any) { if (e && e.message === "cancelled") throw e; }
  // fallback: the browser's own decoder for the whole file (small files only)
  if (b.size > 800 * 1024 * 1024) return null;
  const ac = new OfflineAudioContext(mono ? 1 : 2, 1, rate);
  try {
    const ab = await ac.decodeAudioData(await b.arrayBuffer());
    const a0 = Math.max(0, Math.floor(from * rate)), n = Math.max(0, Math.min(ab.length - a0, Math.ceil((Math.min(to, ab.duration) - from) * rate)));
    const ch = (k: number) => ab.getChannelData(Math.min(k, ab.numberOfChannels - 1)).slice(a0, a0 + n);
    if (mono) { const o = new Float32Array(n); for (let c = 0; c < ab.numberOfChannels; c++) { const d = ab.getChannelData(c); for (let i = 0; i < n; i++) o[i] += d[a0 + i] / ab.numberOfChannels; } return { chans: [o], n, sr: rate }; }
    return { chans: [ch(0), ch(1)], n, sr: rate };
  } catch { return null; }
}
