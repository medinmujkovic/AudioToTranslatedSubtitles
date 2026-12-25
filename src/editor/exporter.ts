// Export: the timeline is drawn frame by frame (compose.ts) and encoded to MP4 (H.264 + AAC) with mediabunny, in the browser.
// Video items are decoded at exactly the frames that are needed, so the result is the same on a slow and a fast computer.
// The sound of every item is read, placed at its time with its volume and fades, and mixed into one stereo track.
import type { Item, Project } from "./types";
import { captionSegs, duration, end, frameSize, mediaOf, srcTime, FPS } from "./model";
import { buildCues, drawProject, type Frame } from "./compose";
import * as M from "./media";
import { cutout, initBg } from "./bgremove";
// @ts-ignore engine module
import * as C from "@engine/core.js";

export type ExportOpts = { short: number; quality: "high" | "medium" | "low"; watermark: boolean; range?: [number, number] | null; onFrac?: (f: number, what: string) => void; cancelled?: () => boolean };
const even = (x: number) => Math.max(2, Math.round(x / 2) * 2);
export function outSize(p: Project, short: number): [number, number] {
  const [W, H] = frameSize(p), k = Math.min(1, short / Math.min(W, H));
  return [even(W * k), even(H * k)];
}
// @ts-ignore engine vendor module
const lib = (): Promise<any> => import("@engine/vendor/mediabunny.min.mjs");
const check = (o: ExportOpts) => { if (o.cancelled && o.cancelled()) throw new Error("cancelled"); };

// the sound of the timeline between a and b, mixed (null when nothing has sound)
export async function mixAudio(p: Project, a: number, b: number, sr = 48000, o?: ExportOpts): Promise<AudioBuffer | null> {
  const len = Math.max(0.05, b - a), ctx = new OfflineAudioContext(2, Math.ceil(len * sr), sr);
  let any = false;
  const parts: { tr: string; it: Item }[] = [];
  for (const tr of p.tracks) if ((tr.kind === "audio" || tr.kind === "video") && !tr.muted && !tr.hidden) for (const it of tr.items) {
    const m = mediaOf(p, it.media);
    if (m && m.kind !== "image" && m.hasAudio && (it.volume ?? 1) > 0 && end(it) > a && it.start < b) parts.push({ tr: tr.id, it });
  }
  let k = 0;
  for (const { it } of parts) {
    if (o) { check(o); o.onFrac && o.onFrac(0.02 + 0.08 * k++ / parts.length, "sound"); }
    const s0 = Math.max(it.start, a), e0 = Math.min(end(it), b), from = srcTime(it, s0), to = srcTime(it, e0);
    const snd = await M.soundOf(it.media!, from, to, sr, false);
    if (!snd || !snd.n) continue;
    const buf = ctx.createBuffer(2, snd.n, sr);
    buf.copyToChannel(snd.chans[0] as Float32Array<ArrayBuffer>, 0); buf.copyToChannel((snd.chans[1] || snd.chans[0]) as Float32Array<ArrayBuffer>, 1);
    const node = ctx.createBufferSource(); node.buffer = buf; node.playbackRate.value = it.speed || 1;
    const g = ctx.createGain(), v = it.volume ?? 1, d = e0 - s0, N = Math.max(2, Math.min(400, Math.ceil(d * 20)));
    const curve = new Float32Array(N);
    for (let i = 0; i < N; i++) { const t = s0 + d * i / (N - 1); const fi = it.fadeIn ? Math.min(1, (t - it.start) / it.fadeIn) : 1, fo = it.fadeOut ? Math.min(1, (end(it) - t) / it.fadeOut) : 1; curve[i] = v * Math.max(0, Math.min(fi, fo)); }
    g.gain.setValueCurveAtTime(curve, s0 - a, Math.max(0.01, d));
    node.connect(g).connect(ctx.destination); node.start(s0 - a);
    any = true;
  }
  if (!any) return null;
  const out = await ctx.startRendering();
  // the mix never clips: when the loudest sample goes over full scale, everything is turned down a little
  let peak = 0; for (let c = 0; c < 2; c++) { const x = out.getChannelData(c); for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > peak) peak = v; } }
  if (peak > 0.99) { const k2 = 0.98 / peak; for (let c = 0; c < 2; c++) { const x = out.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] *= k2; } }
  return out;
}

export async function exportMp4(p: Project, o: ExportOpts): Promise<Blob> {
  const mb = await lib();
  const [W, H] = outSize(p, o.short), [a, b] = o.range || p.range || [0, duration(p)];
  const len = Math.max(1 / FPS, b - a), N = Math.max(1, Math.round(len * FPS));
  const vcodec = await mb.getFirstEncodableVideoCodec(["avc", "vp9", "av1"], { width: W, height: H });
  if (!vcodec) throw new Error("noencoder");
  const acodec = await mb.getFirstEncodableAudioCodec(["aac", "opus"], { numberOfChannels: 2, sampleRate: 48000 });
  if (p.tracks.some(t => t.kind === "video" && t.items.some(i => i.removeBg))) await initBg();
  o.onFrac && o.onFrac(0.01, "prepare");
  const sound = acodec ? await mixAudio(p, a, b, 48000, o) : null;
  check(o);

  // one decoder per video item, asked for the frames of that item only, in order
  const iters = new Map<string, { it: AsyncIterator<any>; times: number[]; k: number; last: Frame | null }>();
  const closers: (() => void)[] = [];
  for (const tr of p.tracks) if (tr.kind === "video" && !tr.hidden) for (const it of tr.items) {
    const m = mediaOf(p, it.media); if (!m || m.kind !== "video" || end(it) <= a || it.start >= b) continue;
    const blob = M.blobOf(m.id); if (!blob) continue;
    const input = new mb.Input({ source: new mb.BlobSource(blob), formats: mb.ALL_FORMATS });
    const vt = await input.getPrimaryVideoTrack(); if (!vt) continue;
    const times: number[] = [];
    for (let i = 0; i < N; i++) { const t = a + i / FPS; if (t >= it.start && t < end(it)) times.push(Math.max(0, srcTime(it, t))); }
    const sink = new mb.CanvasSink(vt, { poolSize: 3, ...(Math.max(m.w, m.h) > 2200 ? { width: Math.round(m.w * 1920 / Math.max(m.w, m.h)), height: Math.round(m.h * 1920 / Math.max(m.w, m.h)) } : {}) });
    iters.set(it.id, { it: sink.canvasesAtTimestamps(times)[Symbol.asyncIterator](), times, k: 0, last: null });
    closers.push(() => { try { input.dispose && input.dispose(); } catch { /* fine */ } });
  }
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d")!;
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
  const q = o.quality === "high" ? mb.QUALITY_VERY_HIGH : o.quality === "low" ? mb.QUALITY_MEDIUM : mb.QUALITY_HIGH;
  const vsrc = new mb.CanvasSource(cv, { codec: vcodec, bitrate: q, keyFrameInterval: 2 });
  output.addVideoTrack(vsrc, { frameRate: FPS });
  let asrc: any = null;
  if (sound) { asrc = new mb.AudioBufferSource({ codec: acodec, bitrate: mb.QUALITY_HIGH }); output.addAudioTrack(asrc); }
  await output.start();
  try {
    if (asrc && sound) { await asrc.add(sound); asrc.close(); }
    const cues = buildCues(p, true);
    const frames = new Map<string, Frame | null>();
    const imgFrame = (it: Item): Frame | null => { const im = M.imageOf(it.media); return im && im.naturalWidth ? { el: im, w: im.naturalWidth, h: im.naturalHeight } : null; };
    for (let i = 0; i < N; i++) {
      check(o);
      const t = a + i / FPS;
      frames.clear();
      for (const [id, s] of iters) {
        const f = findById(p, id); if (!f || t < f.start || t >= end(f)) continue;
        const r = await s.it.next(); s.k++;
        const w = r && !r.done ? r.value : null;
        if (w && w.canvas) s.last = { el: w.canvas, w: w.canvas.width, h: w.canvas.height };
        frames.set(id, s.last);
      }
      drawProject(ctx, W, H, p, t, {
        frame: it => (frames.has(it.id) ? frames.get(it.id)! : mediaOf(p, it.media)?.kind === "image" ? imgFrame(it) : null),
        cutout,
      }, { cues, watermark: o.watermark });
      await vsrc.add(i / FPS, 1 / FPS);
      if (i % 3 === 0) o.onFrac && o.onFrac(0.1 + 0.88 * i / N, "frames");
    }
    vsrc.close();
    await output.finalize();
    o.onFrac && o.onFrac(1, "done");
    return new Blob([output.target.buffer], { type: "video/mp4" });
  } catch (e) { try { await output.cancel(); } catch { /* fine */ } throw e; }
  finally { closers.forEach(f => f()); }
}
const idx = new WeakMap<Project, Map<string, Item>>();
function findById(p: Project, id: string) {
  let m = idx.get(p);
  if (!m) { m = new Map(); for (const t of p.tracks) for (const i of t.items) m.set(i.id, i); idx.set(p, m); }
  return m.get(id);
}

/* ---------- captions as files ---------- */
export function captionFile(p: Project, lang: string, kind: "srt" | "vtt", range?: [number, number] | null) {
  const [a, b] = range || p.range || [0, duration(p)];
  const segs = captionSegs(p, lang).filter(g => g.e > a && g.s < b).map(g => ({ ...g, s: Math.max(0, g.s - a), e: Math.min(b, g.e) - a }));
  return kind === "srt" ? C.toSrt(segs, "tr") : C.toVtt(segs, "tr");
}

/* ---------- a zip of several files (stored without compression: video is already compressed) ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(d: Uint8Array) { let c = 0xffffffff; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export async function zip(files: { name: string; data: Blob | string }[]) {
  const enc = new TextEncoder(), parts: BlobPart[] = [], central: Uint8Array<ArrayBuffer>[] = [];
  let off = 0;
  for (const f of files) {
    const data = (typeof f.data === "string" ? enc.encode(f.data) : new Uint8Array(await f.data.arrayBuffer())) as Uint8Array<ArrayBuffer>;
    const name = enc.encode(f.name) as Uint8Array<ArrayBuffer>, crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
    parts.push(h.buffer, name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + data.length;
  }
  const size = central.reduce((n, x) => n + x.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, e.buffer], { type: "application/zip" });
}
// saves a file: with the browser's save window where there is one (the person picks the folder), otherwise as a download
export async function saveFile(blob: Blob, name: string) {
  const w = window as any;
  if (w.showSaveFilePicker && blob.size > 0) {
    try {
      const ext = name.slice(name.lastIndexOf("."));
      const h = await w.showSaveFilePicker({ suggestedName: name, types: [{ description: ext.slice(1).toUpperCase(), accept: { [blob.type || "application/octet-stream"]: [ext] } }] });
      const s = await h.createWritable(); await s.write(blob); await s.close(); return true;
    } catch (e: any) { if (e && e.name === "AbortError") return false; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}
export const safeName = (s: string) => (s.normalize("NFC").replace(/[^\p{L}\p{N} _.-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 80) || "video");
