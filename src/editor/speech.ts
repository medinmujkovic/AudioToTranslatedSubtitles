// Speech to captions. Three engines: Groq (the person's own free key, the fastest and most exact), the server (Whisper on
// Cloudflare, counted against the daily minutes of the plan) and this computer (Whisper in the browser, no limit, slower).
// "Automatic" picks the best one available at this moment; when one fails, the next one takes over.
// @ts-ignore engine module
import * as A from "@engine/asr.js";
// @ts-ignore engine module
import * as C from "@engine/core.js";
// @ts-ignore engine module
import * as Sy from "@engine/sync.js";

export type EngineId = "groq" | "cloudflare" | "local";
export type Settings = {
  asr: "auto" | EngineId; groqKey: string; groqModel: string; gkey: string; gmodel: string; model: "tiny" | "base" | "small"; device: "wasm" | "webgpu";
  glossary: string; tr: "best" | "google" | "gemini" | "chrome" | "deepl"; askEngine: boolean; askTr: boolean; lastLangs: string[]; aiServer: boolean;
  deeplKey: string; pexelsKey: string; freesoundKey: string;
};
const KEY = "ss31_set";
export const DEFAULTS: Settings = { asr: "auto", groqKey: "", groqModel: "whisper-large-v3-turbo", gkey: "", gmodel: "gemini-flash-lite-latest", model: "base", device: "wasm", glossary: "", tr: "best", askEngine: true, askTr: true, lastLangs: ["en"], aiServer: true, deeplKey: "", pexelsKey: "", freesoundKey: "" };
export function getSet(): Settings {
  let s: Partial<Settings> = {};
  try { s = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { /* defaults */ }
  // the keys the classic editor kept are taken over, so the person does not type them again
  try { const old = JSON.parse(localStorage.getItem("ss_set3") || "{}"); if (!s.groqKey && old.groqKey) s.groqKey = old.groqKey; if (!s.gkey && old.gkey) s.gkey = old.gkey; } catch { /* none */ }
  return { ...DEFAULTS, ...s };
}
export function setSet(v: Partial<Settings>) { const s = { ...getSet(), ...v }; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } return s; }

export type Health = { ok: boolean; hasAI: boolean };
let health: Promise<Health> | null = null;
export const getHealth = () => health || (health = fetch("/api/health", { cache: "no-store" }).then(r => r.json() as Promise<Health>).catch(() => ({ ok: false, hasAI: false })));
const COOL = "ss31_cool";
const cool = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(COOL) || "{}"); } catch { return {}; } };
const setCool = (id: string, until: number) => { const c = cool(); c[id] = until; try { localStorage.setItem(COOL, JSON.stringify(c)); } catch { /* fine */ } };

export type Usage = { asrSec: number; limitSec: number };
export async function usage(): Promise<Usage | null> { try { const r = await fetch("/api/usage"); const j: any = await r.json(); return j.limitSec !== undefined ? j : null; } catch { return null; } }

// The engine that is best right now for this much sound, and why (shown to the person, who can choose another)
export async function bestEngine(sec: number): Promise<{ id: EngineId; why: string; order: EngineId[] }> {
  const s = getSet(), h = await getHealth(), u = await usage();
  const order: EngineId[] = A.engineOrder({ mode: s.asr === "local" ? "browser" : s.asr, groqKey: s.groqKey, hasCloudflare: h.hasAI, cool: cool() });
  const left = u ? Math.max(0, u.limitSec - u.asrSec) : 0;
  // the server is skipped when today's minutes would not cover this recording
  const list = order.filter(id => id !== "cloudflare" || left >= Math.min(sec, 60));
  const id = (list[0] || "local") as EngineId;
  const why = id === "groq" ? "groqWhy" : id === "cloudflare" ? "serverWhy" : s.groqKey || h.hasAI ? "localWhyLimit" : "localWhy";
  return { id, why, order: list.length ? list : ["local"] };
}

type Upd = (what: string, frac: number) => void;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
function pcmToWav(f: Float32Array, sr = 16000) {
  const n = f.length, buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); dv.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, "data"); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, f[i])); dv.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
  return new Blob([buf], { type: "audio/wav" });
}
const b64 = (blob: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
const err = (kind: string, msg: string, wait = 0) => Object.assign(new Error(msg), { kind, wait });

async function serverSend(blob: Blob, lang: string, signal: AbortSignal) {
  const q: string[] = [], gl = A.glossaryPrompt(getSet().glossary, 200);
  if (lang && lang !== "auto") q.push("language=" + encodeURIComponent(lang));
  if (gl) q.push("prompt=" + encodeURIComponent(gl));
  const body = await b64(blob);
  for (let k = 0; k < 3; k++) {
    let r: Response;
    try { r = await fetch("/api/asr" + (q.length ? "?" + q.join("&") : ""), { method: "POST", body, headers: { "Content-Type": "text/plain" }, signal }); }
    catch { if (signal.aborted) throw new Error("cancelled"); throw err("other", "net"); }
    if (r.ok) return r.json() as Promise<any>;
    let j: any = {}; try { j = await r.json(); } catch { /* none */ }
    const msg = (j.error && j.error.message) || "status " + r.status, code = j.error && j.error.code;
    if (code === "daily-limit") throw err("quota", "daily-limit");
    const kind = A.classifyError(r.status, msg);
    if (kind === "rate" && k < 2) { await sleep(5000); continue; }
    throw err(kind, msg);
  }
}
async function groqSend(blob: Blob, lang: string, signal: AbortSignal) {
  const s = getSet(), fd = new FormData(), gl = A.glossaryPrompt(s.glossary, 200);
  fd.append("file", blob, "audio.wav"); fd.append("model", s.groqModel || "whisper-large-v3-turbo"); fd.append("response_format", "verbose_json");
  fd.append("timestamp_granularities[]", "word"); fd.append("temperature", "0");
  if (lang && lang !== "auto") fd.append("language", lang);
  if (gl) fd.append("prompt", gl);
  for (let k = 0; k < 3; k++) {
    let r: Response;
    try { r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: "Bearer " + s.groqKey.trim() }, body: fd, signal }); }
    catch { if (signal.aborted) throw new Error("cancelled"); throw err("other", "net"); }
    if (r.ok) return r.json() as Promise<any>;
    let msg = ""; try { msg = ((await r.json()) as any).error.message; } catch { /* none */ }
    const wait = +(r.headers.get("Retry-After") || 0) || A.waitFromMessage(msg);
    let kind = A.classifyError(r.status, msg);
    if (kind === "rate" && wait > 30) kind = "quota";
    if (kind === "rate" && k < 2) { await sleep(Math.min(20, wait || 5) * 1000); continue; }
    throw err(kind, kind === "auth" ? "groq-key" : msg || "status " + r.status, wait);
  }
}
const REMOTE: Record<string, { part: number; par: number; send: (b: Blob, l: string, s: AbortSignal) => Promise<any> }> = {
  cloudflare: { part: 40, par: 4, send: serverSend }, groq: { part: 120, par: 2, send: groqSend },
};

async function remote(id: string, audio: Float32Array, langPref: string, upd: Upd, signal: AbortSignal) {
  const eng = REMOTE[id], sr = 16000, parts: [number, number][] = C.splitAudio(audio, eng.part, sr), total = audio.length / sr;
  let lang = langPref, done = 0;
  const results: any[] = new Array(parts.length);
  const one = async (k: number) => {
    const [a, b] = parts[k];
    const res = await eng.send(pcmToWav(audio.subarray(a, b), sr), lang, signal);
    results[k] = A.partWords(res, a / sr, (b - a) / sr); done += (b - a) / sr;
    upd("listening", 0.05 + 0.9 * done / total);
    return res;
  };
  const first = await one(0);
  if (lang === "auto") { const f = A.languageOf(first, C.LANGS); if (f !== "auto") lang = f; }
  let next = 1;
  const worker = async () => { while (next < parts.length) { if (signal.aborted) throw new Error("cancelled"); await one(next++); } };
  await Promise.all(Array.from({ length: Math.min(eng.par, Math.max(0, parts.length - 1)) }, worker));
  const words = C.collapseRepeats(C.dropSilentWords(results.flat(), audio, sr));
  return { words: C.toWords(words, lang), lang };
}

let wk: Worker | null = null;
function callWorker(msg: any, onProgress?: (m: any) => void, signal?: AbortSignal): Promise<any> {
  if (!wk) wk = new Worker("/legacy/js/whisper-worker.js", { type: "module" });
  const w = wk;
  return new Promise((res, rej) => {
    const done = () => { w.removeEventListener("message", on); w.removeEventListener("error", bad); };
    const on = (e: MessageEvent) => { const m = e.data; if (m.type === "progress") { onProgress && onProgress(m); return; } done(); if (m.type === "error") rej(new Error(m.message)); else res(m); };
    const bad = (e: ErrorEvent) => { done(); wk = null; rej(new Error("worker: " + (e.message || "failed"))); };
    if (signal) signal.addEventListener("abort", () => { done(); try { w.terminate(); } catch { /* fine */ } wk = null; rej(new Error("cancelled")); }, { once: true });
    w.addEventListener("message", on); w.addEventListener("error", bad);
    w.postMessage(msg);
  });
}
async function local(audio: Float32Array, langPref: string, upd: Upd, signal: AbortSignal) {
  const s = getSet();
  upd("loadingModel", 0.02);
  await callWorker({ type: "load", size: s.model, device: s.device, host: location.origin + "/api/hf" }, m => upd("downloadingModel", 0.02 + 0.3 * (m.pct || 0)), signal);
  let lang = langPref;
  if (lang === "auto") { upd("detectingLang", 0.33); lang = C.bestLanguage((await callWorker({ type: "detect", audio }, undefined, signal)).scores); }
  const r = await callWorker({ type: "transcribe", audio, lang }, m => upd("listening", 0.35 + 0.63 * (m.pct || 0)), signal);
  return { words: C.toWords(r.words, lang), lang };
}

// Hears the sound (16 kHz mono). Returns the words with their times, the language and the engine that did it.
export async function listen(audio: Float32Array, langPref: string, upd: Upd, signal: AbortSignal, first?: EngineId): Promise<{ words: any[]; lang: string; engine: EngineId; notes: string[] }> {
  const { order } = await bestEngine(audio.length / 16000), notes: string[] = [];
  const list = first ? [first, ...order.filter(x => x !== first)] : order;
  if (!list.includes("local")) list.push("local");
  for (const id of list) {
    if (signal.aborted) throw new Error("cancelled");
    try {
      if (id === "local") return { ...(await local(audio, langPref, upd, signal)), engine: id, notes };
      return { ...(await remote(id, audio, langPref, upd, signal)), engine: id, notes };
    } catch (e: any) {
      if (e.message === "cancelled" || signal.aborted) throw new Error("cancelled");
      if (id === "local") throw e;
      if (e.kind === "quota") setCool(id, id === "cloudflare" ? A.nextUtcMidnight() : Date.now() + Math.max((e.wait || 0) * 1000, 30 * 60e3));
      notes.push(id + ": " + e.message);
    }
  }
  throw new Error("no engine");
}
// words (times inside the sound) to caption segments on the timeline: offset is where the sound starts on the timeline
export function wordsToCaptions(words: any[], lang: string, audio: Float32Array, offset: number) {
  const segs = C.wordsToSegs(words, lang);
  for (const g of segs) {
    const ws = words.filter((w: any) => w.s >= +g.s - 0.006 && w.e <= +g.e + 0.006);
    if (ws.length && ws.length === String(g.src || "").split(/\s+/).filter(Boolean).length) g.w = ws.map((w: any) => [w.s, w.e]);
  }
  const al = Sy.alignToAudio(segs, audio), sh = al && al.ok ? +al.shift : 0;
  C.retimeSegs(segs, audio.length / 16000);
  return segs.map((g: any) => ({ s: C.round2(+g.s + offset), e: C.round2(+g.e + offset), src: g.src, w: g.w ? g.w.map(([a, b]: number[]) => [C.round2(a + sh + offset), C.round2(b + sh + offset)]) : undefined }));
}
// lines its speech starts and ends match the sound better: a small shift and the edges moved to where the voice is
export function alignSegs(segs: any[], audio: Float32Array) { return Sy.alignToAudio(segs, audio); }
export const LANGS: [string, string, string][] = C.LANGS;
