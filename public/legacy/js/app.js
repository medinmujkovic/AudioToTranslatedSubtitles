// Subtitle Studio, the page. This file only connects the page to the logic; the rules live in the other modules:
//   core.js (captions, timing)  asr.js (engine choice)  finder.js, clipper.js (clips)  captions.js (warnings, auto fix)
//   scene.js (format, background, video box, texts)     render.js (drawing a frame)   translate.js   i18n.js (all texts)
// Steps shown in the bar: 1 Open (home, chooser, clips)  2 Frame  3 Captions  4 Export. Every step can be done first.
// Rules for changes: user text only goes into the page as textContent; every change of captions or scene calls snap()
// (undo); anything stored or typed by the user passes a check before use (scene.js cleanScene, okHost for addresses).
// Speech recognition: Whisper (own key at Groq, the Worker, or in the browser). Export: WebCodecs frame by frame.
import * as C from "./core.js";
import { t, setUi, getUi, applyI18n } from "./i18n.js";
import { dbFrames, findClips } from "./finder.js";
import * as K from "./clipper.js";
import * as Cap from "./captions.js";
import { peaks } from "./wave.js";
import * as A from "./asr.js";
import { previewFx, drawFrame, cellRatio, rgba, coverVisible, captionZone, captionXRange, captionInAppZone, typeCount, typedLines, WORD_ANIMS, makeMeasure, PADX, PADY, RAD } from "./render.js";
import * as Sc from "./scene.js";
import { googleTranslate, myMemoryTranslate, chain, withTimeout } from "./translate.js";
import * as Sy from "./sync.js";
import { paintIcons, icon, LOGO } from "./icons.js";
import { ask } from "./ui/modal.js";
import { enhanceRanges } from "./ui/numfield.js";
import { tour } from "./ui/tour.js";
import { makePlayer } from "./ui/player.js";
import { enhanceColors } from "./ui/colors.js";
import { fontPicker, ensureFont, WEB_FONTS, SYSTEM_FONTS } from "./ui/fontpick.js";
import { readSound } from "./features/audioread.js";
import * as AF from "./features/audiofx.js";
import * as CL from "./features/cloud.js";
import { STICKERS, STICKER_TEXT, elementSize, drawElement, imageFor } from "./stickers.js";
import * as P from "./features/projects.js";
import * as X from "./features/cuts.js";
import * as U from "./features/usage.js";
import { init as init_sound } from "./panels/sound.js";
import { init as init_crop } from "./panels/crop.js";
import { init as init_effects } from "./panels/effects.js";
import { init as init_titleanims } from "./panels/titleanims.js";
import { init as init_elements } from "./panels/elements.js";
import { init as init_languages } from "./panels/languages.js";
import { init as init_aicard } from "./panels/aicard.js";
import { init as init_fxtrack } from "./panels/fxtrack.js";
import { layoutRows } from "./features/lanes.js";

// the app's own question window: a question, a main button, Cancel (no browser dialogs)
const confirmBox = (q, o = {}) => ask({ title: q, ok: o.ok || t("yesGo"), cancel: t("cancel"), danger: !!o.danger, ic: o.ic || (o.danger ? "trash" : "help") });
const promptBox = (q, o = {}) => ask({ title: q, ok: o.ok || t("save"), cancel: t("cancel"), input: o.ph || "", value: o.value || "", ic: o.ic || "edit" });

const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d = 0) => { const f = parseFloat(v); return Number.isFinite(f) ? f : d; };
const uid = () => Math.random().toString(36).slice(2, 9);
const even = x => Math.max(2, Math.round(x / 2) * 2);
const fmt = x => { x = Math.max(0, x || 0); const m = Math.floor(x / 60); return m + ":" + (x - m * 60).toFixed(1).padStart(4, "0"); };
const fmtH = x => { x = Math.max(0, Math.round(x || 0)); const h = Math.floor(x / 3600), m = Math.floor(x % 3600 / 60), s = x % 60; return (h ? h + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(s).padStart(2, "0"); };
const parseT = str => { str = String(str).trim().replace(",", "."); if (!str) return NaN; const p = str.split(":").map(Number); if (p.some(x => !Number.isFinite(x))) return NaN; return p.reduce((a, x) => a * 60 + x, 0); };

const LONG_SECS = 480;
// Models and the Cloudflare engine live behind one Worker. In the normal setup the same Worker serves this page and the /api paths.
// Older setups used two separate Workers on the same account (asr-proxy, hf-proxy): those are found from the address of this page.
const AUTO = { asr: "", hf: "", noAI: false, ready: null };
async function discoverHosts() {
  if (window.__ASR_HOST__ !== undefined || window.__HF_HOST__ !== undefined) { AUTO.asr = window.__ASR_HOST__ || ""; AUTO.hf = window.__HF_HOST__ || ""; return; }
  try {
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 5000);
    const r = await fetch("/api/health", { cache: "no-store", signal: ac.signal });
    clearTimeout(tm);
    const j = r.ok && /json/.test(r.headers.get("content-type") || "") ? await r.json() : null;
    if (j && j.ok) { AUTO.asr = location.origin + "/api/asr"; AUTO.hf = location.origin + "/api/hf"; AUTO.noAI = j.hasAI === false; return; }
  } catch (e) {}
  AUTO.asr = A.siblingHost(location.hostname, "asr-proxy"); AUTO.hf = A.siblingHost(location.hostname, "hf-proxy");
}
AUTO.ready = discoverHosts();
const store = {
  get(k, d = "") { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};

/* ---------- constants for the look ---------- */
const FONTS = [...WEB_FONTS, ...SYSTEM_FONTS, "Segoe UI Black", "Calibri", "Comic Sans MS", "Bahnschrift", "Consolas"];
const BASE = { bottom: 24, chars: 26, hlColor: "#FFE600" };
const PRESETS = {
  "Classic": { font: "Arial", size: 3.4, textColor: "#FFFFFF", outlineColor: "#000000", outline: 4, shadow: 0, box: false, boxColor: "#000000", boxOpacity: 0.7, anim: "fade" },
  "Bold yellow": { font: "Impact", size: 4.0, textColor: "#FFE600", outlineColor: "#000000", outline: 6, shadow: 2, box: false, boxColor: "#000000", boxOpacity: 0.7, anim: "pop" },
  "Black box": { font: "Arial", size: 3.2, textColor: "#FFFFFF", outlineColor: "#000000", outline: 0, shadow: 0, box: true, boxColor: "#000000", boxOpacity: 0.75, anim: "fade" },
  "White box": { font: "Arial", size: 3.2, textColor: "#111111", outlineColor: "#000000", outline: 0, shadow: 0, box: true, boxColor: "#FFFFFF", boxOpacity: 0.95, anim: "pop" },
  "Clean shadow": { font: "Segoe UI", size: 3.4, textColor: "#FFFFFF", outlineColor: "#000000", outline: 0, shadow: 5, box: false, boxColor: "#000000", boxOpacity: 0.7, anim: "slide" },
  "Word highlight": { font: "Arial", size: 3.8, textColor: "#FFFFFF", hlColor: "#FFE600", outlineColor: "#000000", outline: 6, shadow: 2, box: false, boxColor: "#000000", boxOpacity: 0.7, anim: "karaoke" },
};
const TPL_NAMES = { "Classic": ["Klasični", "Classic"], "Bold yellow": ["Podebljani žuti", "Bold yellow"], "Black box": ["Crna kutija", "Black box"], "White box": ["Bijela kutija", "White box"], "Clean shadow": ["Čista sjena", "Clean shadow"], "Word highlight": ["Isticanje riječi", "Word highlight"] };
const tplLabel = n => (TPL_NAMES[n] ? TPL_NAMES[n][getUi() === "en" ? 1 : 0] : n);
function defaultStyle() {
  let st = {};
  try { st = JSON.parse(store.get("ss_style", "{}")); } catch (e) {}
  delete st.anchor; delete st.x; delete st.yFree;
  return Object.assign({}, BASE, PRESETS["Classic"], st);
}

/* ---------- settings ---------- */
let SET = { ui: "bs", lang: "auto", tgt: "en", model: "base", engine: "best", auto: true, fast: true, gkey: "", gmodel: "gemini-flash-lite-latest", polish: false, device: "auto", host: "", asr: "auto", asrHost: "", groqKey: "", groqModel: "whisper-large-v3-turbo", glossary: "", fixText: true, view: "normal" };
const FIRST_RUN = !store.get("ss_set3", "");   // nothing saved yet: the welcome window asks for the language and offers the tour
try { Object.assign(SET, JSON.parse(store.get("ss_set3", "{}"))); } catch (e) {}
if (FIRST_RUN) SET.ui = (() => { try { const l = localStorage.getItem("ss30_lang"); if (l === "bs" || l === "en") return l; } catch (e) { /* default below */ } return (navigator.language || "").toLowerCase().startsWith("en") ? "en" : "bs"; })();
// v29: "best available" translation is the default (Gemini with a key, otherwise Google)
if (!SET.v29) { if (SET.engine === "online") SET.engine = "best"; SET.v29 = true; }
// v26: both Gemini improvements are on by default (they only run when a Gemini key exists)
if (!SET.v26) { SET.polish = true; SET.fixText = true; SET.v26 = true; }
if (SET.device === "wasm") SET.device = "auto";
// earlier versions saved the automatic addresses as if the person had typed them: clear those, the page finds them again
if (/^https:\/\/(asr|hf)-proxy\.[a-z0-9-]+\.workers\.dev\/?$/i.test(SET.asrHost || "")) SET.asrHost = "";
if (/^https:\/\/(asr|hf)-proxy\.[a-z0-9-]+\.workers\.dev\/?$/i.test(SET.host || "")) SET.host = "";
if (SET.translate === undefined) SET.translate = true;
if (SET.keepScene === undefined) SET.keepScene = true;
// Keys: kept in this browser, or (setting "do not remember") only for this tab, never written to localStorage.
const KEY_FIELDS = ["gkey", "groqKey"];
const ses = { get(k) { try { return sessionStorage.getItem(k) || ""; } catch (e) { return ""; } }, set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} } };
if (SET.noKeep) KEY_FIELDS.forEach(k => { SET[k] = ses.get("ss_" + k); });
const saveSet = () => {
  const o = { ...SET };
  if (SET.noKeep) KEY_FIELDS.forEach(k => { ses.set("ss_" + k, SET[k] || ""); o[k] = ""; });
  store.set("ss_set3", JSON.stringify(o));
};
setUi(SET.ui);

const S = {
  file: null, url: "", full: null, video: null, audio16: null, audioFor: "", view: "home", cands: [], carry: null,
  segs: [], cues: [], covers: [], sel: null, tab: "lines", newType: "solid", newColor: "#000000", imgFor: null, pvEnd: 0,
  style: defaultStyle(), srcLang: "", imgs: {}, down: {}, worker: null, abort: null, cancelled: false, busy: false, expCancel: false,
  scene: null, trim: null, selText: null, exCaps: "with", safe: "tikreels",
};
window.__ss = S; // for tests
// which kind of thing was picked last (for the Delete key): set whenever a caption, a title or a cover-up is picked
for (const [k, tag] of [["selText", "text"], ["sel", "cover"], ["openSeg", "cap"], ["selFx", "fx"], ["selMain", "main"]]) {
  let v = S[k];
  Object.defineProperty(S, k, { get: () => v, set: x => { v = x; if (x) S.lastPick = tag; queueMicrotask(() => { try { renderSelChip(); } catch (e) { /* the page is still starting */ } }); }, enumerable: true, configurable: true });
}

const vid = $("#vid"), stage = $("#stage"), layer = $("#layer");
let curCue = null, lastKey = "", lastCv = "", lastSeg = -1, noAnim = false, kara = [], saveTimer = null;
const ct = () => S.video ? vid.currentTime - S.video.off : 0;
const seek = x => { if (S.video) vid.currentTime = x + S.video.off; };

/* ---------- languages ---------- */
const langName = c => { const e = C.LANGS.find(l => l[0] === c); return e ? (getUi() === "en" ? e[2] : e[1]) : c; };
function fillLangSelect(sel, value, withAuto) {
  sel.innerHTML = "";
  if (withAuto) { const o = document.createElement("option"); o.value = "auto"; o.textContent = t("auto"); sel.appendChild(o); }
  const list = C.LANGS.slice().sort((a, b) => {
    const pri = c => (c === "bs" ? 0 : c === "hr" ? 1 : c === "sr" ? 2 : c === "en" ? 3 : 9);
    return pri(a[0]) - pri(b[0]) || langName(a[0]).localeCompare(langName(b[0]), getUi());
  });
  for (const l of list) { const o = document.createElement("option"); o.value = l[0]; o.textContent = langName(l[0]); sel.appendChild(o); }
  sel.value = value;
}
function syncLangs() {
  fillLangSelect($("#hLang"), SET.lang, true); fillLangSelect($("#hTgt"), SET.tgt, false);
  fillLangSelect($("#setLang"), SET.lang, true); fillLangSelect($("#setTgt"), SET.tgt, false);
}

/* ---------- toast, modals, busy ---------- */
// A short message at the bottom. The same message is not shown twice at once, and messages given while dragging
// (key) replace each other instead of piling up.
function toast(msg, ms = 4500, key) {
  const box = $("#toast");
  let d = key ? box.querySelector('[data-key="' + key + '"]') : [...box.children].find(x => x.textContent === msg);
  if (!d) { d = document.createElement("div"); d.className = "t"; if (key) d.dataset.key = key; box.appendChild(d); }
  d.textContent = msg; clearTimeout(d._t); d._t = setTimeout(() => d.remove(), ms);
  while (box.children.length > 3) box.firstChild.remove();
}
const show = id => { $("#" + id).hidden = false; };
// a closed window stops any video or sound playing inside it (the export result, a preview)
const stopMedia = el => el && el.querySelectorAll("video, audio").forEach(m => { try { m.pause(); } catch (e) {} });
const hide = id => { const el = $("#" + id); el.hidden = true; stopMedia(el); };
// every window, however it is closed (button, Escape, Back), stops its media
new MutationObserver(ms => ms.forEach(m => { if (m.target.hidden) stopMedia(m.target); })).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
$$("[data-close]").forEach(b => b.addEventListener("click", () => {
  hide(b.dataset.close);
  if (b.dataset.close === "mdClip") $("#clipVid").pause();
  if (b.dataset.close === "mdExport") setStep(viewStep());
}));
document.addEventListener("click", e => { const b = e.target.closest("button"); if (b) b.blur(); });
// The working window: what is being done, a ring with the share done, the time so far and an estimate of the time left.
const BUSY = { t0: 0, f: 0, timer: 0 };
function busyShow(text, hint = "") {
  S.busy = true; $("#busyText").textContent = text; $("#busyBar").style.width = "0%"; $("#busyPct").textContent = ""; $("#busyHint").textContent = hint;
  $("#busyRing").classList.add("spin"); setArc(0); BUSY.t0 = performance.now(); BUSY.f = 0; $("#busyEta").textContent = ""; $("#busyEl").textContent = "";
  clearInterval(BUSY.timer); BUSY.timer = setInterval(busyTimes, 500);
  show("mdBusy");
}
function setArc(f) { const c = 2 * Math.PI * 19; $("#busyArc").style.strokeDasharray = c; $("#busyArc").style.strokeDashoffset = c * (1 - clamp(f, 0, 1)); }
function busyTimes() {
  const el = (performance.now() - BUSY.t0) / 1000;
  $("#busyEl").textContent = t("busyEl", fmtDur(el));
  // the time left is shown once there is enough progress to say something honest about it
  $("#busyEta").textContent = BUSY.f > 0.06 && el > 3 ? t("busyEta", fmtDur(el * (1 - BUSY.f) / BUSY.f)) : "";
}
function busyUpdate(text, frac) {
  if (text) $("#busyText").textContent = text;
  if (frac !== undefined) {
    const p = Math.round(clamp(frac, 0, 1) * 100); $("#busyBar").style.width = p + "%"; $("#busyPct").textContent = p + "%";
    BUSY.f = clamp(frac, 0, 1); setArc(BUSY.f); $("#busyRing").classList.toggle("spin", BUSY.f < 0.01);
  }
}
function busyHide() { S.busy = false; clearInterval(BUSY.timer); hide("mdBusy"); }
$("#btnCancel").onclick = () => {
  S.cancelled = true; S.expCancel = true;
  $("#busyText").textContent = t("cancelling");
  if (S.worker) { S.worker.terminate(); S.worker = null; }
  if (S.abort) S.abort(new Error("cancelled"));
};
function checkCancel() { if (S.cancelled) throw new Error("cancelled"); }
async function runJob(label, fn, hint = "") {
  S.cancelled = false; S.expCancel = false;
  busyShow(label, hint);
  try { return await fn(busyUpdate); } finally { busyHide(); S.abort = null; }
}
function reportError(e) { if (e.message === "cancelled") toast(t("cancelled")); else toast(t("problem", e.message), 14000); }

const fmtDur = s => { s = Math.max(0, Math.round(s)); return s >= 3600 ? Math.floor(s / 3600) + " h " + Math.round(s % 3600 / 60) + " min" : s >= 60 ? Math.floor(s / 60) + " min " + String(s % 60).padStart(2, "0") + " s" : s + " s"; };
/* ---------- whisper worker ---------- */
const LIB_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";
const HF_MODELS = { tiny: "onnx-community/whisper-tiny_timestamped", base: "onnx-community/whisper-base_timestamped", small: "onnx-community/whisper-small_timestamped" };
const ORT_BASE = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/";
// only secure addresses, and this computer while developing (wrangler dev runs on http://localhost:8787)
const okHost = v => /^https:\/\//.test(v) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(v);
const hfHost = () => { const v = String(SET.host || AUTO.hf || "").trim().replace(/\/+$/, ""); return okHost(v) ? v : ""; };
function getWorker() {
  if (!S.worker) S.worker = new Worker(window.__WORKER_URL__ || new URL("./whisper-worker.js", import.meta.url), { type: "module" });
  return S.worker;
}
async function probeList(items) {
  const out = [];
  for (const [label, url, opts, needJs] of items) {
    const t0 = performance.now();
    try {
      const r = await fetch(url, opts);
      let ok = r.ok;
      if (needJs) ok = ok && /javascript|ecmascript/.test(r.headers.get("content-type") || "");
      out.push(`${label}: ${ok ? "u redu" : "problem"} (status ${r.status}, ${Math.round(performance.now() - t0)} ms)`);
    } catch (e) { out.push(`${label}: BLOKIRANO ili nedostupno (${e.message})`); }
  }
  return out.join("\n");
}
async function diagnose() {
  let out = await probeList([["whisper-worker.js", new URL("./whisper-worker.js", import.meta.url).href, { cache: "no-store" }, true], ["core.js", new URL("./core.js", import.meta.url).href, { cache: "no-store" }, true], ["biblioteka (jsDelivr)", LIB_URL, {}, true]]);
  if (navigator.brave) out += "\nBrave: probaj isključiti Shields za ovaj sajt.";
  return out;
}
async function netDiagnose(size) {
  await AUTO.ready;
  const repo = HF_MODELS[size] || HF_MODELS.base, hf = hfHost() || "https://huggingface.co";
  return "Adresa za model: " + hf + "\n" + await probeList([
    ["Model, config.json", `${hf}/${repo}/resolve/main/config.json`, {}],
    ["Model, veliki fajl", `${hf}/${repo}/resolve/main/onnx/encoder_model.onnx`, { headers: { Range: "bytes=0-0" } }],
    ["jsDelivr, ONNX runtime (.mjs)", ORT_BASE + "ort-wasm-simd-threaded.asyncify.mjs", {}],
    ["jsDelivr, ONNX runtime (.wasm)", ORT_BASE + "ort-wasm-simd-threaded.asyncify.wasm", { headers: { Range: "bytes=0-0" } }],
  ]);
}
function call(msg, onProgress) {
  return new Promise((resolve, reject) => {
    let w;
    try { w = getWorker(); } catch (e) { S.worker = null; reject(new Error("Modul za govor se ne može napraviti: " + e.message)); return; }
    const cleanup = () => { w.removeEventListener("message", onMsg); w.removeEventListener("error", onErr); S.abort = null; };
    const onMsg = ev => {
      const m = ev.data;
      if (m.type === "progress") { if (onProgress) onProgress(m); return; }
      cleanup();
      if (m.type === "error") {
        if (/Model se nije mogao/.test(m.message)) netDiagnose(msg.size).then(d => reject(new Error(m.message + "\nProvjera veze:\n" + d)));
        else reject(new Error(m.message));
      } else resolve(m);
    };
    const onErr = async ev => {
      cleanup(); S.worker = null;
      const d = await diagnose();
      reject(new Error("Modul za govor se nije pokrenuo.\n" + d + (ev && ev.message ? "\nPoruka preglednika: " + ev.message : "")));
    };
    S.abort = e => { cleanup(); reject(e); };
    w.addEventListener("message", onMsg); w.addEventListener("error", onErr);
    w.postMessage(msg);
  });
}

// Decodes the whole file once to 16 kHz mono (used by the clip finder, language detection and speech recognition)
async function getAudio(upd) {
  if (S.audio16 && S.audioFor === S.url) return S.audio16;
  // the waveform and the recognition can ask at the same moment: decode only once
  if (S.audioP && S.audioPFor === S.url) return S.audioP;
  const p = decodeAudio(upd);
  S.audioP = p; S.audioPFor = S.url;
  try { return await p; } finally { if (S.audioP === p) S.audioP = null; }
}
async function decodeAudio(upd) {
  if (upd) upd(t("readingAudio"), 0.02);
  // first the piece-by-piece reader (works for long recordings); the whole-file decoder only when it cannot
  try {
    const r = await readSound(S.file, { rate: 16000, mono: true, onFrac: f => upd && upd(t("readingAudio"), 0.02 + f * 0.1), cancelled: () => !!S.cancelled });
    if (r) { S.audio16 = r.chans[0]; S.audioFor = S.url; return S.audio16; }
  } catch (e) { if (e.message === "cancelled") throw e; }
  if (S.file.size > BIG_FILE) throw new Error(t("tooBig"));
  const buf = await S.file.arrayBuffer();
  checkCancel();
  const ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
  try {
    const ab = await ac.decodeAudioData(buf);
    const n = ab.length, ch = ab.numberOfChannels, out = new Float32Array(n);
    for (let c = 0; c < ch; c++) { const d = ab.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[i] / ch; }
    S.audio16 = out; S.audioFor = S.url;
    return out;
  } catch (e) { throw new Error(t("noAudio")); }
  finally { ac.close(); }
}
// a copy, so that only this part is sent to the worker (a view would copy the whole underlying buffer)
const sliceAudio = (a, s, e) => a.slice(Math.max(0, Math.floor(s * 16000)), Math.min(a.length, Math.ceil(e * 16000)));

/* ---------- recognition engines: Groq (own key), Cloudflare (the Worker), the computer. asr.js picks the order; when one fails, the next one is tried ---------- */
const asrHost = () => { const v = String(SET.asrHost || AUTO.asr || "").trim().replace(/\/+$/, ""); return okHost(v) ? v : ""; };
// the Cloudflare engine is offered only when there is an address and the Worker has the AI binding (or the person typed their own address)
const cfAvailable = () => !!asrHost() && !(AUTO.noAI && !String(SET.asrHost || "").trim());
const GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
function pcmToWav(f, sr = 16000) {
  const n = f.length, buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); dv.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, "data"); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, f[i])); dv.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
  return new Blob([buf], { type: "audio/wav" });
}
const blobToB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
const langCode = name => A.languageOf({ language: name }, C.LANGS);
const asrErr = (kind, msg, wait = 0) => Object.assign(new Error(msg), { kind, wait });
const glossShort = () => A.glossaryPrompt(SET.glossary, 200);
// engines that rest: the free daily allowance is used up (kept in the browser), or a failure in this session
const coolMap = () => { try { return JSON.parse(store.get("ss_cool", "{}")); } catch (e) { return {}; } };
const setCool = (id, until) => { const c = coolMap(); c[id] = until; store.set("ss_cool", JSON.stringify(c)); };
const resetAsr = () => { S.down = {}; store.del("ss_cool"); };

// Every send() takes a WAV piece and returns the raw answer of the engine
async function cloudflareSend(blob, lang, signal) {
  const body = await blobToB64(blob), q = [], gl = glossShort();
  if (lang && lang !== "auto") q.push("language=" + encodeURIComponent(lang));
  if (gl) q.push("prompt=" + encodeURIComponent(gl));
  const url = asrHost() + (q.length ? "?" + q.join("&") : "");
  for (let attempt = 0; attempt < 3; attempt++) {
    let r;
    try { r = await fetch(url, { method: "POST", body, headers: { "Content-Type": "text/plain" }, signal }); }
    catch (e) { if (signal.aborted) throw new Error("cancelled"); throw asrErr("other", t("asrNoNet")); }
    if (r.ok) return r.json();
    let msg = ""; try { msg = (await r.json()).error.message; } catch (e) {}
    const kind = A.classifyError(r.status, msg);
    if (kind === "rate" && attempt < 2) { await sleep(Math.min(20, +r.headers.get("Retry-After") || 5) * 1000); continue; }
    throw asrErr(kind, kind === "quota" ? t("asrQuota") : msg || "status " + r.status);
  }
}
async function groqSend(blob, lang, signal) {
  const fd = new FormData(), gl = glossShort();
  fd.append("file", blob, "audio.wav");
  fd.append("model", SET.groqModel || "whisper-large-v3-turbo");
  fd.append("response_format", "verbose_json");
  fd.append("timestamp_granularities[]", "word");
  fd.append("temperature", "0");
  if (lang && lang !== "auto") fd.append("language", lang);
  if (gl) fd.append("prompt", gl);
  for (let attempt = 0; attempt < 3; attempt++) {
    let r;
    try { r = await fetch(GROQ_URL, { method: "POST", headers: { Authorization: "Bearer " + String(SET.groqKey).trim() }, body: fd, signal }); }
    catch (e) { if (signal.aborted) throw new Error("cancelled"); throw asrErr("other", t("groqNoNet")); }
    if (r.ok) return r.json();
    let msg = ""; try { msg = (await r.json()).error.message; } catch (e) {}
    const wait = +r.headers.get("Retry-After") || A.waitFromMessage(msg);
    let kind = A.classifyError(r.status, msg);
    if (kind === "rate" && wait > 30) kind = "quota";   // a long wait: not worth waiting for here, the next engine takes over
    if (kind === "rate" && attempt < 2) { await sleep(Math.min(20, wait || 5) * 1000); continue; }
    throw asrErr(kind, kind === "auth" ? t("groqBadKey") : kind === "quota" ? t("groqQuota") : msg || "status " + r.status, wait);
  }
}
const REMOTE = {
  cloudflare: { name: "Cloudflare", part: 40, par: 4, send: cloudflareSend },
  groq: { name: "Groq", part: 120, par: 2, send: groqSend },
};
async function listenRemote(id, audio, langPref, upd, p0, p1) {
  const eng = REMOTE[id], ctrl = new AbortController(); S.abort = () => ctrl.abort();
  const sr = 16000, parts = C.splitAudio(audio, eng.part, sr), total = audio.length / sr;
  let lang = langPref !== "auto" ? langPref : (S.full && S.full.lang) || "auto", doneSec = 0;
  const show = () => upd(t("listening", langName(lang)) + " [" + eng.name + "]", p0 + (p1 - p0) * (0.05 + 0.9 * doneSec / total));
  upd(t("asrSending", eng.name), p0);
  const results = new Array(parts.length);
  const one = async k => {
    const [a, b] = parts[k];
    const res = await eng.send(pcmToWav(audio.subarray(a, b), sr), lang, ctrl.signal);
    results[k] = A.partWords(res, a / sr, (b - a) / sr);
    doneSec += (b - a) / sr;
    return res;
  };
  try {
    const first = await one(0);
    if (lang === "auto") {   // the answer tells the language when the engine knows it; otherwise every piece finds it by itself
      const found = A.languageOf(first, C.LANGS);
      if (found !== "auto") { lang = found; if (S.full) S.full.lang = lang; }
    }
    show();
    let next = 1;
    const worker = async () => { while (next < parts.length) { const k = next++; await one(k); show(); checkCancel(); } };
    await Promise.all(Array.from({ length: Math.min(eng.par, Math.max(0, parts.length - 1)) }, worker));
  } catch (e) { if (S.cancelled) throw new Error("cancelled"); throw e; }
  const words = C.collapseRepeats(C.dropSilentWords(results.flat(), audio, sr));
  return { words: C.toWords(words, lang), lang };
}

// Picks the engines in the best order, tries them one after another, ends with the computer. Returns {words, lang, engine}
async function listen(audio, langPref, upd, p0, p1, size) {
  await AUTO.ready;
  const cool = coolMap();
  for (const [id, until] of Object.entries(S.down)) cool[id] = Math.max(cool[id] || 0, until);
  const order = A.engineOrder({ mode: SET.asr, groqKey: SET.groqKey, hasCloudflare: cfAvailable(), cool });
  for (const id of order) {
    if (id === "local") break;
    try { const r = { ...(await listenRemote(id, audio, langPref, upd, p0, p1)), engine: id }; noteUsage(id, audio.length / 16000); return r; }
    catch (e) {
      if (e.message === "cancelled") throw e;
      if (e.kind === "quota") setCool(id, id === "cloudflare" ? A.nextUtcMidnight() : Date.now() + Math.max(e.wait * 1000, 30 * 60e3));
      else S.down[id] = Date.now() + 15 * 60e3;
      toast(t("asrFallback", REMOTE[id].name + ": " + e.message), 14000);
    }
  }
  const r = { ...(await listenLocal(audio, langPref, upd, p0, p1, size)), engine: "local" }; noteUsage("local", audio.length / 16000); return r;
}
// minutes of sound each engine heard from this browser today (shown on the start screen and in Settings)
const usage = () => { try { return JSON.parse(store.get("ss_usage", "null")); } catch (e) { return null; } };
function noteUsage(id, secs) { store.set("ss_usage", JSON.stringify(U.addUsage(usage(), id, secs))); renderEng(); renderUsePill(true); }
/* the usage meter in the header: Cloudflare minutes used today from this browser against the daily free amount; it moves after every recognition */
// Cloudflare minutes used today from this browser: one source for the header meter and the engine card on the home screen
function cfMeter() {
  const u = U.todayUsage(usage()), min = (+u.cloudflare || 0) / 60, frac = Math.min(1, min / U.CF_MIN_DAY);
  const shown = min < 10 ? (Math.round(min * 10) / 10).toString().replace(".", ",") : String(Math.round(min));
  return { min, frac, txt: t("useT", shown, U.CF_MIN_DAY), day: t("useDay", shown, U.CF_MIN_DAY), cls: frac >= 0.9 ? "bad" : frac >= 0.6 ? "warn" : "" };
}
function renderUsePill(bump) {
  const pill = $("#usePill"); if (!pill) return;
  const u = U.todayUsage(usage()), cm = cfMeter(), cfMin = cm.min, gMin = (+u.groq || 0) / 60, pcMin = (+u.browser || 0) / 60;
  const show = cfAvailable() || cfMin > 0;
  pill.hidden = !show; if (!show) return;
  const frac = cm.frac;
  $("#usePillT").textContent = cm.txt;
  $("#usePillBar").style.width = (frac * 100).toFixed(1) + "%";
  pill.classList.toggle("warn", cm.cls === "warn"); pill.classList.toggle("bad", cm.cls === "bad");
  pill.title = t("useTip", Math.round(cfMin * 10) / 10, U.CF_MIN_DAY, Math.round(gMin * 10) / 10, Math.round(pcMin * 10) / 10);
  if (bump) { pill.classList.remove("bump"); void pill.offsetWidth; pill.classList.add("bump"); }
}
$("#usePill").onclick = () => { $("#btnSettings").click(); const b = $('#setNav [data-sec="asr"]'); if (b) b.click(); };
setInterval(() => renderUsePill(false), 60000);   // a new day (UTC midnight) starts the count again
async function listenLocal(audio, langPref, upd, p0, p1, size) {
  await AUTO.ready;
  upd(t("loadingModel"), p0);
  const lr = await call({ type: "load", size: size || SET.model, device: SET.device, host: hfHost() },
    m => upd(t("downloadingModel", Math.round(m.pct * 100), m.mb), p0 + (p1 - p0) * 0.35 * m.pct));
  S.device = lr && lr.device || "";
  checkCancel();
  let lang = langPref;
  if (lang === "auto") {
    lang = S.full && S.full.lang;
    if (!lang) {
      upd(t("detectingLang"), p0 + (p1 - p0) * 0.4);
      try { lang = C.bestLanguage((await call({ type: "detect", audio })).scores); }
      catch (e) { if (e.message === "cancelled") throw e; throw new Error(t("detectFail") + " (" + e.message + ")"); }
      if (S.full) S.full.lang = lang;
    }
  }
  checkCancel();
  const t0 = performance.now(); let lastSec = 0, lastEta = "";
  const r = await call({ type: "transcribe", audio, lang }, m => {
    // speed: seconds of work per second of speech, measured on the parts that are finished; shows the remaining time and warns when it is slow
    const el = (performance.now() - t0) / 1000;
    let txt = t("listening", langName(lang)) + (S.device ? " [" + (S.device === "webgpu" ? "GPU" : "CPU") + "]" : "");
    if (m.done > 0 && m.total) {
      const speed = el / m.done, left = speed * (m.total - m.done);
      txt += " · " + fmtDur(m.done) + " / " + fmtDur(m.total) + (left > 5 ? " · " + t("etaLeft", fmtDur(left)) : "");
      $("#busyHint").textContent = speed > 2 && m.total > 60 ? t("slowHint") : "";
    }
    upd(txt, p0 + (p1 - p0) * (0.45 + 0.55 * m.pct));
  });
  $("#busyHint").textContent = "";
  return { words: C.toWords(r.words, lang), lang };
}

/* ---------- the name the person gives a recording ---------- */
const titleKey = info => info.name + ":" + Math.round(info.full || info.dur || 0);
function titles() { try { return JSON.parse(store.get("ss_titles", "{}")); } catch (e) { return {}; } }
const fileTitle = info => (info && titles()[titleKey(info)]) || (info ? info.name : "");
// for file names of exports: the given name, or the file name without its extension
const baseName = () => fileTitle(S.video || S.full).replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, "-").trim() || "video";
function headerName() {
  const info = S.view === "editor" ? S.video : (S.view === "home" ? null : S.full);
  const el = $("#fileName"); el.innerHTML = "";
  if (!info) return;
  const nm = document.createElement("span"); nm.className = "fn-t"; nm.textContent = fileTitle(info); nm.title = t("renameTip");
  const pen = document.createElement("span"); pen.className = "fn-pen"; pen.innerHTML = icon("pen", 13);
  const ex = document.createElement("span"); ex.className = "fn-x mu";
  if (S.view === "editor") ex.textContent = info.windowed ? "  " + t("clipOf", fmtH(info.clipS != null ? info.clipS : info.t0), fmtH(info.clipE != null ? info.clipE : info.t0 + info.dur)) : "  " + info.w + "x" + info.h + ", " + Math.round(info.dur) + " s";
  el.append(nm, pen, ex);
}
$("#fileName").addEventListener("click", e => {
  const info = S.view === "editor" ? S.video : S.full; if (!info || e.target.closest("input")) return;
  const inp = document.createElement("input"); inp.className = "fn-in"; inp.value = fileTitle(info); inp.maxLength = 80;
  const el = $("#fileName"); el.innerHTML = ""; el.appendChild(inp); inp.focus(); inp.select();
  let done = false;
  const finish = ok => {
    if (done) return; done = true;
    const v = inp.value.trim(), all = titles();
    if (ok) { if (v && v !== info.name) all[titleKey(info)] = v; else delete all[titleKey(info)]; store.set("ss_titles", JSON.stringify(all)); }
    headerName(); if (S.view === "clips") $("#cvTitle").textContent = fileTitle(info); if (S.view === "choose") $("#chName").textContent = fileTitle(info);
  };
  inp.onkeydown = k => { if (k.key === "Enter") finish(true); else if (k.key === "Escape") finish(false); k.stopPropagation(); };
  inp.onblur = () => finish(true);
});

/* ---------- views and the browser's Back button ----------
   Every change of screen is one step in the browser history, so Back goes to the previous screen
   (editor -> clips -> choice -> home) instead of leaving the app. */
// NAV.stack mirrors the history entries of this tab (one per screen); NAV.i is where we are in it.
// Going to a screen that is already behind us steps back in the history instead of adding a new entry,
// so Back never returns to a screen the person just left with an in-app button.
const NAV = { pop: false, skip: 0, stack: ["home"], i: 0 };
history.replaceState({ v: "home", i: 0 }, "");
function navTo(v) {
  if (NAV.pop) return;
  if (NAV.stack[NAV.i] === v) return;
  const j = NAV.stack.lastIndexOf(v, NAV.i - 1);
  if (j >= 0) { NAV.skip++; history.go(j - NAV.i); NAV.i = j; return; }   // the popstate this causes is ours: it is skipped
  NAV.stack = NAV.stack.slice(0, NAV.i + 1).concat(v); NAV.i++;
  history.pushState({ v, i: NAV.i }, "");
}
function leftEditor() {
  saveNow(); vid.pause();
  if (S.segs.length) toast(t("savedLeft"), 5000);   // the work is kept: where to find it again
}
addEventListener("popstate", e => {
  if (NAV.skip) { NAV.skip--; return; }
  const st = e.state || { v: "home", i: 0 }, v = st.v || "home";
  // while something is being made, or a window is open, Back does not change the screen
  const openWin = $$(".overlay:not([hidden])").filter(o => o.id && o.id !== "mdBusy");
  if (S.busy || openWin.length) {
    history.pushState({ v: S.view, i: NAV.i }, "");
    if (S.busy) toast(t("busyBack"), 4000); else openWin.forEach(o => { o.hidden = true; });
    return;
  }
  NAV.i = Number.isInteger(st.i) ? st.i : 0;
  if (!NAV.stack[NAV.i]) NAV.stack[NAV.i] = v;
  NAV.pop = true;
  try {
    if (S.view === "editor" && v !== "editor") leftEditor();
    if (v === "editor" && S.video) showView("editor");
    else if (v === "editor" && S.lastEd) loadEditor(S.lastEd, false);     // Forward after Back: the same clip opens again with its saved work
    else if (v === "clips" && S.full) enterClips(S.full);
    else if (v === "choose" && S.full) showChooser(S.full);
    else showView("home");
  } finally { NAV.pop = false; }
});
function closeOverlays() { $$(".overlay:not([hidden])").forEach(o => { if (o.id) o.hidden = true; }); }
function goHome() { if (S.view === "editor") leftEditor(); showView("home"); }
$("#brandHome").onclick = goHome;

/* ---------- views ---------- */
function setStep(n) {
  $$("#steps li").forEach(li => { const k = +li.dataset.step; li.classList.toggle("on", k === n); li.classList.toggle("done", k < n); });
  renderSteps();
}
// steps: 1 Open (home, chooser, clips), 2 Frame, 3 Captions, 4 Export (set while the export dialog is open)
const viewStep = () => S.view === "editor" ? 2 : 1;
function showView(v) {
  if (S.view !== v) navTo(v);
  S.view = v;
  $("#home").hidden = v !== "home"; $("#chooseView").hidden = v !== "choose"; $("#clipsView").hidden = v !== "clips"; $("#editor").hidden = v !== "editor";
  $("#btnExport").hidden = v !== "editor";
  $("#btnBack").hidden = !(v === "editor" && S.video && S.video.windowed);
  $("#btnUndo").hidden = $("#btnRedo").hidden = v !== "editor";
  if (v === "home") renderProjects();
  headerName();
  if (v !== "clips") $("#pvid").pause();
  if (v !== "editor") vid.pause();
  if (v === "editor") requestAnimationFrame(fit);
  setStep(viewStep());
  // the editor part of the tour runs by itself once, the first time the editor opens (the home part ran on the first visit)
  if (v === "editor" && !SET.touredEd && !window.__autoDialog && !S.quietOpen) setTimeout(() => { if (S.view === "editor" && !S.busy && !SET.touredEd) runTour("editor"); }, 1200);
}

/* ---------- opening a video ---------- */
const fileIn = $("#fileIn");
$("#drop").onclick = () => fileIn.click();
$("#drop").onkeydown = e => { if (e.key === "Enter" || e.key === " ") fileIn.click(); };
$("#btnOpen").onclick = () => fileIn.click();
fileIn.onchange = () => { const f = fileIn.files[0]; fileIn.value = ""; if (f) openFile(f); };
["dragenter", "dragover"].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); $("#drop").classList.add("over"); }));
["dragleave", "drop"].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); $("#drop").classList.remove("over"); }));
document.addEventListener("drop", e => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) openFile(f); });


// Recordings made in a browser often have no length stored; seeking far forward makes the browser work it out
async function fixDuration(v) {
  v.currentTime = 1e7;
  await new Promise(res => { const done = () => res(); v.addEventListener("durationchange", () => { if (Number.isFinite(v.duration)) done(); }); v.addEventListener("seeked", done, { once: true }); setTimeout(done, 6000); });
  v.currentTime = 0;
}
function encodeWav(ab) {
  const ch = Math.min(ab.numberOfChannels, 2), n = ab.length, sr = ab.sampleRate;
  const buf = new ArrayBuffer(44 + n * ch * 2), dv = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); dv.setUint32(4, 36 + n * ch * 2, true); str(8, "WAVE"); str(12, "fmt "); dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); dv.setUint16(22, ch, true); dv.setUint32(24, sr, true); dv.setUint32(28, sr * ch * 2, true);
  dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true); str(36, "data"); dv.setUint32(40, n * ch * 2, true);
  const chans = []; for (let c = 0; c < ch; c++) chans.push(ab.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const s = Math.max(-1, Math.min(1, chans[c][i])); dv.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
  return new Blob([buf], { type: "audio/wav" });
}
async function audioToWav(file) {
  if (file.size > 400 * 1024 * 1024) return null;
  const AC = window.AudioContext || window.webkitAudioContext, ac = new AC();
  try { return encodeWav(await ac.decodeAudioData(await file.arrayBuffer())); }
  catch (e) { return null; }
  finally { ac.close(); }
}

async function openFile(file) {
  if (S.busy) return;
  if (!/^(video|audio)\//.test(file.type) && !/\.(mp4|mov|m4v|webm|mkv|avi|mp3|wav|m4a|ogg)$/i.test(file.name)) { toast(t("noVideoFile")); return; }
  if (S.view === "editor" && !(await confirmBox(t("openAnother")))) return;
  saveNow();
  if (file.size > 1.5 * 1024 ** 3) toast(t("bigFile"), 9000);
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.preload = "metadata"; v.playsInline = true; v.src = url;
  busyShow(t("loading"));
  try {
    await new Promise((res, rej) => {
      v.onloadedmetadata = res; v.onerror = () => rej(new Error(t("cantOpen")));
      setTimeout(() => rej(new Error(t("cantOpen"))), 20000);
    });
  } catch (e) { busyHide(); URL.revokeObjectURL(url); toast(e.message, 9000); return; }
  let useFile = file, useUrl = url, hasVideo = v.videoWidth > 0;
  try {
    if (!hasVideo) {
      // audio only: make a clean WAV, so that seeking and playing are reliable (browser made .webm audio often has no length)
      busyUpdate(t("preparingAudio"));
      const wav = await audioToWav(file);
      if (wav) { useFile = new File([wav], file.name, { type: "audio/wav" }); useUrl = URL.createObjectURL(useFile); URL.revokeObjectURL(url); v.src = useUrl; await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error(t("cantOpen"))); }); }
    } else if (!Number.isFinite(v.duration)) {
      await fixDuration(v);
    }
  } catch (e) { busyHide(); toast(e.message, 9000); return; }
  busyHide();
  if (S.url) URL.revokeObjectURL(S.url);
  S.file = useFile; S.url = useUrl; S.audio16 = null; S.audioFor = "";
  const dur = v.duration || 0;
  if (!(dur > 0) || !Number.isFinite(dur)) { toast(t("cantOpen"), 9000); return; }
  if (!hasVideo) toast(t("audioOnly"), 9000);
  const info = { name: file.name, w: v.videoWidth || 1280, h: v.videoHeight || 720, full: dur, dur, t0: 0, off: 0, url: useUrl, windowed: false, long: dur > LONG_SECS, canPreview: true, lang: null, hasVideo };
  S.full = info; S.carry = null; S.preWords = null;
  if (await openPendingProject(info)) return;
  showChooser(info);
}

/* ---------- chooser: what do you want to do with this recording ---------- */
const pipeSteps = () => (SET.translate ? ["transcribe", "translate"] : ["transcribe"]);
function showChooser(info) {
  S.full = info; S.video = null;
  $("#chName").textContent = fileTitle(info);
  $("#chInfo").textContent = (info.hasVideo ? t("chInfo", fmtH(info.full), t("chVideo"), info.w, info.h) : fmtH(info.full) + ", " + t("chAudio")) + (info.long ? "  " + t("chLongNote", fmtH(info.full)) : "");
  $("#chAuto").checked = !!SET.auto; $("#chTr").checked = !!SET.translate;
  renderChOpts();
  showView("choose");
}
$("#chAuto").onchange = e => { SET.auto = e.target.checked; saveSet(); renderChOpts(); };
$("#chTr").onchange = e => { SET.translate = e.target.checked; saveSet(); renderChOpts(); };
// Before anything is made: how the speech is recognised and how the captions are translated, said in plain words.
// "Do not ask again" folds this into one line with a Change button.
function trEngineLine() {
  const gem = !!String(SET.gkey || "").trim(), e = SET.engine;
  if (e === "chrome") return t("chEngChrome");
  if ((e === "best" || e === "gemini") && gem) return t("chEngGemini");
  if (e === "gemini") return t("chEngGemNoKey");
  return t("chEngGoogle");
}
function renderChOpts() {
  fillLangSelect($("#chLang"), SET.lang, true); fillLangSelect($("#chTgt"), SET.tgt, false);
  $("#chLang").disabled = !SET.auto; $("#chTgt").disabled = !SET.translate;
  $("#chEng").textContent = SET.translate ? trEngineLine() : t("chNoTr");
  $("#chQuiet").checked = !!SET.chQuiet;
  const quiet = !!SET.chQuiet; $("#chOpts").hidden = quiet; $("#chSum").hidden = !quiet;
  if (quiet) $("#chSumT").textContent = (SET.auto ? t("chSumAsr", SET.lang === "auto" ? t("auto") : langName(SET.lang)) : t("chSumNoAsr")) + "  ·  " + (SET.translate ? t("chSumTr", langName(SET.tgt), trEngineLine().split(".")[0]) : t("chNoTr"));
}
$("#chLang").onchange = e => { SET.lang = e.target.value; saveSet(); syncLangs(); };
$("#chTgt").onchange = e => { SET.tgt = e.target.value; saveSet(); syncLangs(); renderChOpts(); };
$("#chQuiet").onchange = e => { SET.chQuiet = e.target.checked; saveSet(); renderChOpts(); };
$("#chSumEdit").onclick = () => { SET.chQuiet = false; saveSet(); renderChOpts(); };
$("#chEngSet").onclick = () => { $("#btnSettings").click(); setTimeout(() => showSec("tr"), 50); };
async function openWhole() {
  const info = S.full; if (!info) return;
  const restored = await loadEditor({ ...info, t0: 0, off: 0, dur: info.full, windowed: false }, false);
  if (!restored && SET.auto) await runPipeline(pipeSteps());
}
$("#chWhole").onclick = openWhole;
$("#chFind").onclick = () => { if (S.full) enterClips(S.full); };

/* ---------- clip finder ---------- */
const candKey = () => "ss3_cands:" + S.full.name + ":" + Math.round(S.full.full);
function loadCands() { try { return JSON.parse(store.get(candKey(), "[]")); } catch (e) { return []; } }
function saveCands() { store.set(candKey(), JSON.stringify(S.cands)); }
function enterClips(info) {
  S.full = info; S.video = null;
  $("#cvTitle").textContent = fileTitle(info);
  $("#cvSub").textContent = t("longSub", fmtH(info.full), info.w, info.h);
  const pv = $("#pvid");
  pv.hidden = !info.canPreview; $("#noPv").hidden = info.canPreview;
  if (info.canPreview && pv.dataset.src !== info.url) { pv.src = info.url; pv.dataset.src = info.url; }
  S.cands = loadCands(); renderCands();
  showView("clips");
}
function renderCands() {
  const box = $("#cands"); box.innerHTML = "";
  // filters: length, which ones (not opened yet, with recognised text), and words in the text or title
  const F = S.cf || (S.cf = { len: "all", show: "all", q: "" }), q = F.q.trim().toLowerCase();
  const list = S.cands.filter(c => {
    const L = c.e - c.s;
    if (F.len === "s" && L > 30) return false; if (F.len === "m" && (L <= 30 || L > 60)) return false; if (F.len === "l" && L <= 60) return false;
    if (F.show === "new" && c.done) return false; if (F.show === "text" && !c.text) return false;
    if (q && !((c.text || "") + " " + (c.title || "")).toLowerCase().includes(q)) return false;
    return true;
  });
  if ($("#cSort").checked) list.sort((a, b) => a.s - b.s);
  $("#candEmpty").hidden = list.length > 0;
  $("#candEmpty").textContent = S.cands.length && !list.length ? t("cfNone") : t("noSuggestions");
  $("#cFilters").hidden = !S.cands.length;
  const strip = $("#cstrip"); strip.innerHTML = ""; $("#cstripWrap").hidden = !S.cands.length || !S.full;
  if (S.full) S.cands.forEach(c => {
    const m = document.createElement("i"); if (c.done) m.className = "done";
    m.style.left = (c.s / S.full.full * 100) + "%"; m.style.width = Math.max((c.e - c.s) / S.full.full * 100, 0.4) + "%";
    m.title = "#" + (c.rank || "") + "  " + fmtH(c.s) + " - " + fmtH(c.e);
    m.dataset.i = S.cands.indexOf(c); if (S.candSel === S.cands.indexOf(c)) m.classList.add("sel");
    m.onclick = ev => { ev.stopPropagation(); selectCand(S.cands.indexOf(c), true); };
    strip.appendChild(m);
  });
  list.forEach(c => {
    const i = S.cands.indexOf(c);
    const d = document.createElement("div"); d.className = "cand" + (c.done ? " done" : "") + (S.candSel === i ? " sel" : ""); d.dataset.i = i;
    d.innerHTML = '<div class="ctop"><b>#' + (c.rank || "") + "</b><span>" + fmtH(c.s) + " - " + fmtH(c.e) + '</span><span class="mu small">' + Math.round(c.e - c.s) + ' s' + (c.snapped ? " " + t("smartSnapped") : "") + '</span><span class="sp"></span>' + (c.score != null ? '<span class="cscore">' + c.score + '/10</span>' : "") + '</div>' +
      (c.title ? '<div class="ctitle"></div>' : "") +
      (c.text ? '<div class="ctext"></div>' : "") +
      '<div class="cbtns"><label class="cpick"><input type="checkbox" data-a="pick"' + (S.batchSel && S.batchSel.has(i) ? " checked" : "") + '><span></span></label><button class="mini" data-a="pv"></button><button class="mini" data-a="peek"></button><button class="mini primary" data-a="edit"></button></div>';
    d.querySelector("[data-a=pv]").textContent = t("preview"); d.querySelector("[data-a=peek]").textContent = t("readStart"); d.querySelector("[data-a=edit]").textContent = t("editClip");
    if (c.text) d.querySelector(".ctext").textContent = c.text;
    if (c.title) d.querySelector(".ctitle").textContent = c.title;
    d.querySelector(".cpick span").textContent = t("batchPick");
    box.appendChild(d);
  });
  renderBatchBar();
}
// One suggestion is the chosen one: marked on the strip and in the list, and played in the preview.
function selectCand(i, play) {
  const c = S.cands[i]; if (!c) return;
  S.candSel = i;
  $$("#cstrip i").forEach(m => m.classList.toggle("sel", +m.dataset.i === i));
  $$("#cands .cand").forEach(d => d.classList.toggle("sel", +d.dataset.i === i));
  const el = $("#cands").querySelector('[data-i="' + i + '"]'); if (el) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  if (play) previewRange(c.s, c.e);
}
// a click anywhere on the strip: the suggestion at that time is chosen, or the preview jumps there
$("#cstrip").addEventListener("click", e => {
  if (!S.full) return;
  const r = $("#cstrip").getBoundingClientRect(), tm = clamp((e.clientX - r.left) / r.width, 0, 1) * S.full.full;
  const i = S.cands.findIndex(c => tm >= c.s - 0.5 && tm <= c.e + 0.5);
  if (i >= 0) selectCand(i, true); else { const pv = $("#pvid"); if (pv.src) pv.currentTime = tm; }
});
// while the preview plays, the strip shows where it is and the suggestion being played is marked
$("#pvid").addEventListener("timeupdate", () => {
  if (S.view !== "clips" || !S.full) return;
  const tm = $("#pvid").currentTime, ph = $("#cstripPh"); if (ph) ph.style.left = (tm / S.full.full * 100) + "%";
  const i = S.cands.findIndex(c => tm >= c.s && tm <= c.e);
  if (i >= 0 && i !== S.candSel) { S.candSel = i; $$("#cstrip i").forEach(m => m.classList.toggle("sel", +m.dataset.i === i)); $$("#cands .cand").forEach(d => d.classList.toggle("sel", +d.dataset.i === i)); }
});
$("#cSort").onchange = renderCands;
$("#cfLen").onclick = e => { const b = e.target.closest("[data-l]"); if (!b) return; S.cf.len = b.dataset.l; $$("#cfLen button").forEach(x => x.classList.toggle("on", x === b)); renderCands(); };
$("#cfShow").onclick = e => { const b = e.target.closest("[data-w]"); if (!b) return; S.cf.show = b.dataset.w; $$("#cfShow button").forEach(x => x.classList.toggle("on", x === b)); renderCands(); };
$("#cfQ").oninput = e => { S.cf.q = e.target.value; renderCands(); };
$("#cands").addEventListener("change", e => {
  const c = e.target.closest("[data-a=pick]"); if (!c) return;
  S.batchSel = S.batchSel || new Set(); const i = +c.closest(".cand").dataset.i;
  if (c.checked) S.batchSel.add(i); else S.batchSel.delete(i); renderBatchBar();
});
$("#cands").addEventListener("click", e => {
  if (e.target.closest("button, input, label")) return;
  const d = e.target.closest(".cand"); if (d) selectCand(+d.dataset.i, true);
});
$("#cands").addEventListener("click", async e => {
  const b = e.target.closest("button[data-a]"); if (!b) return;
  const i = +b.closest(".cand").dataset.i, c = S.cands[i], a = b.dataset.a;
  if (a === "pv") previewRange(c.s, c.e);
  else if (a === "edit") { c.done = true; saveCands(); S.preWords = c.words ? { from: c.s, to: c.e, lang: c.lang, engine: c.engine, words: c.words } : null; await openClip(c.s, c.e); }
  else if (a === "peek") {
    try {
      const text = await runJob(t("readingStart"), async upd => {
        const audio = sliceAudio(await getAudio(upd), c.s, c.s + 15);
        const r = await listen(audio, SET.lang, upd, 0.05, 0.95, "base");
        return r.words.map(w => w.w).join(" ").trim();
      }, t("qNote"));
      c.text = text || t("noSpeech15"); saveCands(); renderCands();
    } catch (err) { reportError(err); }
  }
});
function previewRange(s, e) {
  if (!S.full || !S.full.canPreview) { toast(t("noPvToast"), 8000); return; }
  const pv = $("#pvid"); S.pvEnd = e; if (PV) PV.setRange(s, e);
  const go = () => { pv.currentTime = s; pv.play().catch(() => {}); };
  if (pv.readyState >= 1) go(); else pv.addEventListener("loadedmetadata", go, { once: true });
}
$("#pvid").addEventListener("timeupdate", () => { const pv = $("#pvid"); if (S.pvEnd && pv.currentTime >= S.pvEnd) { pv.pause(); S.pvEnd = 0; } });
$("#btnFind").onclick = async () => {
  if (S.cands.length && !(await confirmBox(t("findAgainQ")))) return;
  const [lo, hi] = $("#cLen").value.split("-").map(Number);
  try {
    const clips = await runJob(t("scanning"), async upd => {
      const audio = await getAudio(upd);
      upd(t("scanning"), 0.6); await sleep(30);
      return findClips(dbFrames(audio), { n: num($("#cN").value, 10), min: lo, max: hi });
    });
    if (!clips.length) { toast(t("noCands"), 9000); return; }
    S.cands = clips; saveCands(); renderCands();
    toast(t("foundN", clips.length));
  } catch (e) { reportError(e); }
};
// Smart clipping: the audio finder picks the candidates, speech is recognized in those stretches only, the borders move to sentence
// borders, and with a Gemini key the clips are rated and named. The recognized words are kept, so opening a clip does not recognize it again.
$("#btnSmart").onclick = async () => {
  if (S.cands.length && !(await confirmBox(t("findAgainQ")))) return;
  const [lo, hi] = $("#cLen").value.split("-").map(Number);
  try {
    const res = await runJob(t("scanning"), async upd => {
      const audio = await getAudio(upd);
      upd(t("scanning"), 0.08); await sleep(30);
      const base = findClips(dbFrames(audio), { n: num($("#cN").value, 10), min: lo, max: hi });
      if (!base.length) return { items: [] };
      const wins = K.windows(base, S.full.full, 8);
      const items = [];
      let lang = SET.lang, failed = 0, skipped = 0, lastErr = "", engine = "";
      for (let i = 0; i < base.length; i++) {
        checkCancel();
        const c = base[i], w = wins[i], p0 = 0.1 + 0.78 * i / base.length, p1 = 0.1 + 0.78 * (i + 1) / base.length;
        const label = t("smartRun", i + 1, base.length);
        let r;
        try { r = await listen(sliceAudio(audio, w.from, w.to), lang, (m, f) => upd(label + " " + m, f), p0, p1); }
        catch (e) { if (e.message === "cancelled") throw e; failed++; lastErr = e.message; continue; }
        if (r.lang && SET.lang === "auto") lang = r.lang;
        engine = r.engine;
        const words = r.words.map(x => ({ w: x.w, s: x.s + w.from, e: x.e + w.from }));
        if (!words.length) { skipped++; continue; }
        const sn = K.snapClip(words, c.s, c.e, { startBack: w.startBack, endFwd: w.endFwd, minLen: Math.max(15, lo - 10), maxLen: hi + 10 });
        items.push({ n: items.length + 1, arank: i + 1, s: sn.s, e: sn.e, snapped: sn.snappedS || sn.snappedE, text: K.clipText(words, sn.s, sn.e, 200), full: K.clipText(words, sn.s, sn.e, 700), words: K.packWords(words, sn.s, sn.e), lang: r.lang || lang, engine });
      }
      let ratings = {}, ratingErr = "";
      if (SET.gkey && items.length) {
        upd(t("smartRate"), 0.92);
        try { ratings = K.parseRatings(await geminiText(K.ratePrompt(items.map(c => ({ n: c.n, text: c.full })), lang === "auto" ? "" : (C.LANG_EN[lang] || lang)))); }
        catch (e) { if (e.message === "cancelled") throw e; ratingErr = e.message; }
      }
      const ordered = K.orderClips(items, ratings).map(c => {
        const q = ratings[c.n];
        const out = { rank: c.rank, s: c.s, e: c.e, snapped: c.snapped, text: c.text, words: c.words, lang: c.lang, engine: c.engine };
        if (q) { out.score = q.score; if (q.title) out.title = q.title; }
        return out;
      });
      return { items: ordered, failed, skipped, lastErr, engine, rated: Object.keys(ratings).length > 0, ratingErr, total: base.length };
    }, t("qNote"));
    if (!res.items.length) {
      toast(res.failed && res.failed === res.total ? t("smartAllFailed", res.lastErr) : res.total ? t("smartNoSpeech") : t("noCands"), 9000);
      return;
    }
    S.cands = res.items; saveCands(); renderCands();
    const notes = [t("smartDone", res.items.length)];
    if (res.rated) notes.push(t("smartRated"));
    if (res.ratingErr) notes.push("Gemini: " + res.ratingErr);
    if (res.skipped) notes.push(t("smartSkipped", res.skipped));
    if (res.failed) notes.push(t("smartFailed", res.failed));
    notes.push(t("engineUsed", res.engine === "local" ? t("engLocal", S.device === "webgpu" ? "GPU" : "CPU") : REMOTE[res.engine].name));
    toast(notes.join(" "), 10000);
  } catch (e) { reportError(e); }
};
$("#mSetS").onclick = () => { $("#mFrom").value = fmtH($("#pvid").currentTime); };
$("#mSetE").onclick = () => { $("#mTo").value = fmtH($("#pvid").currentTime); };
$("#mOpen").onclick = () => {
  const s = parseT($("#mFrom").value), e = parseT($("#mTo").value);
  if (!Number.isFinite(s) || !Number.isFinite(e)) { toast(t("typeTimes")); return; }
  if (e <= s + 1) { toast(t("endAfterStart")); return; }
  openClip(s, e);
};
async function openClip(s, e) {
  const full = S.full;
  s = clamp(s, 0, Math.max(full.full - 1, 0)); e = clamp(e, s + 1, full.full);
  if (e - s > 300 && !S.quietOpen && !(await confirmBox(t("longRangeQ", fmtH(e - s))))) return;
  $("#pvid").pause();
  // the clip opens inside the whole recording: its part is marked, and its edges can be dragged anywhere in the recording
  const off = 0, end = full.full;
  const restored = await loadEditor({ ...full, t0: off, off, dur: end - off, windowed: true, clipS: s, clipE: e }, false);
  requestAnimationFrame(() => requestAnimationFrame(zoomToTrim));
  // a clip from smart clipping already has its words: the captions appear at once (translation as set), nothing is recognized again
  if (!restored && S.preWords && SET.auto) return runPipeline(pipeSteps());
}
$("#btnBack").onclick = () => { leftEditor(); if (S.full) enterClips(S.full); };

/* ---------- editor: loading, history, saving ---------- */
const HIST = { stack: [], idx: -1 };
const projKey = () => "ss3:" + S.video.name + ":" + Math.round(S.video.full) + ":" + Math.round((S.video.clipS != null ? S.video.clipS : S.video.t0) * 10);
const L = (bs, en) => (getUi() === "en" ? en : bs);
S.tgtLang = SET.tgt; S.imgData = {};

function loadImg(id, dataUrl) {
  const im = new Image();
  im.onload = () => { lastCv = ""; pvT = -1; };
  im.src = dataUrl;
  S.imgs[id] = im; S.imgData[id] = dataUrl;
}

// Moves every time of a saved project by dt seconds (a clip that is now opened with room before it).
function shiftSaved(d, dt) {
  const sh = v => +(num(v) + dt).toFixed(3);
  (d.segs || []).forEach(g => { g.s = sh(g.s); g.e = sh(g.e); });
  (d.covers || []).forEach(c => { if (c.from != null) c.from = sh(c.from); if (c.to != null) c.to = sh(c.to); });
  ((d.scene && d.scene.texts) || []).forEach(x => { if (x.from != null) x.from = sh(x.from); if (x.to != null) x.to = sh(x.to); });
  if (d.trim) d.trim = { a: sh(d.trim.a), b: sh(d.trim.b) };
  if (d.rec) d.rec = { a: sh(d.rec.a), b: sh(d.rec.b) };
}
async function loadEditor(info, fromRefresh) {
  const same = S.carry && S.carry.name === info.name;
  S.video = info; S.lastEd = info; S.segs = []; S.sel = null; S.cues = []; S.srcLang = ""; S.tgtLang = SET.tgt;
  if (!same) { S.imgs = {}; S.imgData = {}; }
  S.covers = same ? S.carry.covers.map(c => ({ ...c, id: uid() })) : [];
  S.style = defaultStyle();
  S.trim = info.clipS != null ? cleanTrim({ a: info.clipS - info.off, b: info.clipE - info.off }, info.dur) : { a: 0, b: info.dur }; S.selText = null; S.exCaps = "with";
  S.rec = null; S.cuts = []; S.cutSel = null; S.av = AF.cleanAv({});
  S.scene = rememberedScene(info);
  S.safe = cleanSafe(SET.safe);
  vid.src = info.url; vid.load();
  showView("editor"); requestAnimationFrame(() => setTlZoom(1));
  headerName();
  let restored = false;
  try {
    const raw = store.get(projKey(), "");
    if (raw) {
      const d = JSON.parse(raw);
      const auto = S.autoRestore; S.autoRestore = false;
      if (d.segs && d.segs.length && (fromRefresh || auto || await confirmBox(t("restoreQ"), { ok: t("restoreYes"), ic: "reset" }))) {
        // a clip saved before it had room around it: its times start at the clip's own start
        const was = d.off != null ? num(d.off) : (info.clipS != null ? info.clipS : info.off), dt = was - info.off;
        if (Math.abs(dt) > 1e-6) shiftSaved(d, dt);
        S.segs = d.segs; Object.assign(S.style, d.style || {}); S.covers = d.covers || [];
        S.srcLang = d.srcLang || ""; S.tgtLang = d.tgt || SET.tgt;
        for (const [id, url] of Object.entries(d.imgs || {})) loadImg(id, url);
        if (d.scene) S.scene = Sc.cleanScene(d.scene, info.w, info.h);
        if (d.trim) S.trim = cleanTrim(d.trim, info.dur);
        if (d.safe) S.safe = cleanSafe(d.safe);
        S.cuts = X.cleanCuts(d.cuts, info.dur); S.av = AF.cleanAv(d.av);
        S.rec = d.rec && Number.isFinite(+d.rec.a) && Number.isFinite(+d.rec.b) ? { a: +d.rec.a, b: +d.rec.b } : { a: S.trim.a, b: S.trim.b };
        restored = true;
      }
    }
  } catch (e) {}
  HIST.stack = []; HIST.idx = -1; S.openSeg = null; S.onlyWarn = false;
  showTrNote("");
  switchTab(S.view === "editor" && !S.segs.length && !SET.auto ? "frame" : "lines"); syncLook(); renderRows(); renderCoverPanel(); renderFramePanel(); sceneChanged(); fit(); snap();
  setStep(viewStep()); drawWave(); ensureWave(); buildFilm(); renderClipPlace(); renderHideState();
  return restored;
}

const stateStr = () => JSON.stringify({ segs: S.segs, style: S.style, covers: S.covers, scene: S.scene, trim: S.trim, safe: S.safe, cuts: S.cuts || [], av: S.av || null });
// What differs between two history entries, in words (for the Undo/Redo labels).
function histWhat(i, j) {
  try {
    const a = JSON.parse(HIST.stack[i]), b = JSON.parse(HIST.stack[j]), k = [];
    for (const [key, name] of [["segs", "hsCaps"], ["style", "hsStyle"], ["covers", "hsCovers"], ["scene", "hsFrame"], ["safe", "hsFrame"], ["trim", "hsTrim"], ["cuts", "hsCuts"], ["av", "hsAudio"]]) {
      const w = t(name);
      if (JSON.stringify(a[key]) !== JSON.stringify(b[key]) && !k.includes(w)) k.push(w);
    }
    return k.join(", ") || t("hsChange");
  } catch (e) { return t("hsChange"); }
}
function histUi() {
  const u = $("#btnUndo"), r = $("#btnRedo"); if (!u || !r) return;
  const canU = HIST.idx > 0, canR = HIST.idx < HIST.stack.length - 1;
  u.disabled = !canU; r.disabled = !canR;
  u.title = canU ? t("undoTip", histWhat(HIST.idx - 1, HIST.idx)) : t("nothingToUndo");
  r.title = canR ? t("redoTip", histWhat(HIST.idx, HIST.idx + 1)) : t("nothingToRedo");
  u.setAttribute("aria-label", u.title); r.setAttribute("aria-label", r.title);
}
function snap() {
  if (!S.video) return;
  const s = stateStr(); if (HIST.stack[HIST.idx] === s) return;
  HIST.stack = HIST.stack.slice(0, HIST.idx + 1); HIST.stack.push(s);
  if (HIST.stack.length > 80) HIST.stack.shift();
  HIST.idx = HIST.stack.length - 1; histUi();
}
// The state that results from a job (recognition, translation) becomes the starting point: Undo must not take the whole result away.
function resetHist() { HIST.stack = [stateStr()]; HIST.idx = 0; histUi(); }
function restoreHist(i) {
  HIST.idx = i; const d = JSON.parse(HIST.stack[i]);
  S.segs = d.segs; S.style = Object.assign({}, BASE, d.style); S.covers = d.covers || [];
  if (d.scene) S.scene = Sc.cleanScene(d.scene, S.video.w, S.video.h);
  if (d.trim) S.trim = cleanTrim(d.trim, S.video.dur);
  S.safe = cleanSafe(d.safe); S.cuts = X.cleanCuts(d.cuts, S.video.dur); S.av = AF.cleanAv(d.av); renderTrim(); renderAudioPanel();
  if (!S.covers.find(c => c.id === S.sel)) S.sel = null;
  syncLook(); renderRows(); renderCoverPanel(); renderFramePanel(); lastCv = ""; sceneChanged();
  HIST.stack[i] = stateStr();                     // the entry is kept in the form the state has now, so the delayed save finds no difference and the Redo steps stay
  histUi();
}
function undo() {
  clearTimeout(saveTimer); snap();
  if (HIST.idx <= 0) { toast(t("nothingToUndo"), 2500); return; }
  const what = histWhat(HIST.idx - 1, HIST.idx); restoreHist(HIST.idx - 1); toast(t("undone", what), 2500);
}
function redo() {
  clearTimeout(saveTimer); snap();
  if (HIST.idx >= HIST.stack.length - 1) { toast(t("nothingToRedo"), 2500); return; }
  const what = histWhat(HIST.idx, HIST.idx + 1); restoreHist(HIST.idx + 1); toast(t("redone", what), 2500);
}
$("#btnUndo").onclick = undo; $("#btnRedo").onclick = redo;
window.__hist = HIST; // for tests

function saveNow() {
  clearTimeout(saveTimer);
  if (!S.video) return;
  const v = S.video, meta = { at: Date.now(), clipS: v.clipS != null ? v.clipS : (v.windowed ? v.t0 : null), clipE: v.clipE != null ? v.clipE : (v.windowed ? v.t0 + v.dur : null), thumb: projThumb() };
  store.set(projKey(), JSON.stringify({ segs: S.segs, style: S.style, covers: S.covers, srcLang: S.srcLang, tgt: S.tgtLang, imgs: S.imgData, scene: S.scene, trim: S.trim, safe: S.safe, off: S.video.off, rec: S.rec, trs: S.trs || null, cuts: S.cuts || [], av: S.av || null, meta }));
  store.set("ss_style", JSON.stringify(S.style));
  rememberScene(); cloudSoon(); toParent({ type: "saved", key: projKey(), raw: store.get(projKey(), "") || "", name: S.video.name });
  S.carry = { name: S.video.name, covers: S.covers.filter(c => c.whole).map(c => ({ ...c })) };
  $("#savedAt").textContent = t("savedAt", new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
}
window.addEventListener("beforeunload", saveNow);
// A small picture of the project for the list on the start screen (taken at most every 30 s, from the frame as it is drawn).
let thumbAt = 0, thumbUrl = "";
function projThumb() {
  if (Date.now() - thumbAt < 30000 && thumbUrl) return thumbUrl;
  try {
    if (!S.video || vid.readyState < 2) return thumbUrl;
    const ar = sceneActive() ? sceneAr() : S.video.w / S.video.h, h = 120, w = Math.max(40, Math.round(h * ar));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    drawFrame(c.getContext("2d"), w, h, vid, ct(), { ...exportState(), showCaptions: false });
    thumbUrl = c.toDataURL("image/jpeg", 0.6); thumbAt = Date.now();
  } catch (e) {}
  return thumbUrl;
}

/* ---------- saved projects on the start screen (the rules are in features/projects.js) ---------- */
const storeKeys = () => { try { return Object.keys(localStorage); } catch (e) { return []; } };
let pendingProject = null;
function renderProjects() {
  const list = P.listProjects(storeKeys(), k => store.get(k, "")), grid = $("#projGrid"); grid.innerHTML = "";
  $("#projEmpty").hidden = list.length > 0;
  for (const pr of list.slice(0, 24)) {
    const card = document.createElement("article"); card.className = "projcard"; card.dataset.key = pr.key;
    const th = document.createElement("div"); th.className = "pthumb";
    if (pr.thumb) { const im = document.createElement("img"); im.src = pr.thumb; im.alt = ""; th.appendChild(im); } else th.innerHTML = icon("film", 26);
    const fm = document.createElement("span"); fm.className = "pfmt"; fm.textContent = pr.format === "original" ? t("fmOriginal") : pr.format; th.appendChild(fm);
    const body = document.createElement("div"); body.className = "pbody";
    const h = document.createElement("h3"); h.textContent = pr.name; h.title = pr.name;
    const sub = document.createElement("div"); sub.className = "mu small";
    sub.textContent = (pr.clipS != null ? t("projClip", fmtH(pr.clipS), fmtH(pr.clipE)) : t("projWhole", fmtH(pr.full))) + " · " + t("projCaps", pr.n) + (pr.at ? " · " + P.ago(pr.at, Date.now(), getUi()) : "");
    const q = document.createElement("p"); q.className = "pfirst"; q.textContent = pr.first;
    body.append(h, sub, q);
    const acts = document.createElement("div"); acts.className = "pacts";
    const mk = (cls, ic, label, act) => { const b = document.createElement("button"); b.className = cls; b.dataset.act = act; b.innerHTML = icon(ic, 16); const sp = document.createElement("span"); sp.textContent = t(label); b.appendChild(sp); return b; };
    acts.append(mk("btn sm primary", "open", "projOpen", "open"), mk("ib sm", "export", "projSave", "save"), mk("ib sm bad", "trash", "cmDel", "del"));
    acts.querySelectorAll(".ib").forEach(b => { b.title = b.textContent; b.setAttribute("aria-label", b.textContent); b.querySelector("span").remove(); });
    card.append(th, body, acts); grid.appendChild(card);
  }
}
$("#projGrid").onclick = async e => {
  const b = e.target.closest("button[data-act]"); if (!b) return;
  const key = b.closest(".projcard").dataset.key, k = P.parseKey(key); if (!k) return;
  if (b.dataset.act === "del") {
    if (!(await confirmBox(t("projDelQ", k.name), { danger: true, ok: t("cmDel") }))) return;
    store.del(key); renderProjects();
  } else if (b.dataset.act === "save") {
    const a = document.createElement("a"), url = URL.createObjectURL(new Blob([P.toFile(key, store.get(key, "{}"))], { type: "application/json" }));
    a.href = url; a.download = k.name.replace(/\.[^.]+$/, "") + (k.clipS ? "_" + Math.round(k.clipS) + "s" : "") + ".subtitle-studio.json"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast(t("projSaved"), 3000);
  } else {
    // the video itself is not kept in the browser: the person picks it again, then the project opens as it was left
    if (!(await confirmBox(t("projPickQ", k.name), { ok: t("projPick"), ic: "open" }))) return;
    pendingProject = { key, ...k }; $("#fileIn").click();
  }
};
/* ---------- projects on the server (features/cloud.js, worker /api/sync) ---------- */
function cloudKey() { if (!CL.validKey(SET.syncKey)) { SET.syncKey = CL.makeKey(); saveSet(); } return SET.syncKey; }
async function openCloud() {
  $("#cloudKey").textContent = CL.showKey(cloudKey()); $("#cloudAuto").checked = !!SET.cloudAuto; show("mdCloud"); await renderCloud();
}
async function renderCloud() {
  const box = $("#cloudList"), st = $("#cloudState"); box.innerHTML = ""; st.textContent = t("cloudLoading");
  let items;
  try { items = await CL.list(cloudKey()); }
  catch (e) { st.textContent = e.code === 501 ? t("cloudNotSet") : t("cloudErr", e.message); $("#cloudUpAll").disabled = e.code === 501; return; }
  $("#cloudUpAll").disabled = false;
  st.textContent = items.length ? "" : t("cloudNone");
  // the space this key may use on the server: 200 projects of at most 400 KB (the Worker's limits)
  const used = items.reduce((a, it) => a + (it.size || 0), 0), cap = CL.PER_KEY * CL.MAX_BYTES;
  $("#cloudUsage").textContent = t("cloudUsage", items.length, CL.PER_KEY, (used / 1048576).toFixed(used < 1048576 ? 2 : 1).replace(".", ","), Math.round(cap / 1048576));
  $("#cloudBar").style.width = Math.max(items.length / CL.PER_KEY, used / cap) * 100 + "%";
  const local = new Set(storeKeys());
  for (const it of items) {
    const row = document.createElement("div"); row.className = "brow";
    const nm = document.createElement("span"); nm.textContent = (it.name || it.pid) + "  ·  " + P.ago(it.updated, Date.now(), SET.ui) + "  ·  " + Math.max(1, Math.round(it.size / 1024)) + " KB"; row.appendChild(nm);
    const get = document.createElement("button"); get.className = "btn sm"; get.textContent = t(local.has(it.pid) ? "cloudGetAgain" : "cloudGet");
    get.onclick = async () => { try { const pr = P.fromFile(await CL.get(cloudKey(), it.pid)); store.set(pr.key, pr.raw); renderProjects(); toast(t("projImported", pr.name), 5000); renderCloud(); } catch (e) { toast(t("cloudErr", e.message), 6000); } };
    const del = document.createElement("button"); del.className = "ib sm bad"; del.innerHTML = icon("trash", 14); del.title = t("cloudDel");
    del.onclick = async () => { if (!(await confirmBox(t("cloudDelQ", it.name || it.pid), { danger: true, ic: "trash" }))) return; try { await CL.remove(cloudKey(), it.pid); renderCloud(); } catch (e) { toast(t("cloudErr", e.message), 6000); } };
    row.append(get, del); box.appendChild(row);
  }
}
$("#projCloud").onclick = openCloud;
$("#cloudAuto").onchange = e => { SET.cloudAuto = e.target.checked; saveSet(); toast(t(e.target.checked ? "cloudAutoOn" : "cloudAutoOff"), 4000); if (e.target.checked && S.video) cloudSoon(); };
// with automatic saving on, the open project goes to the server a little after each save (one upload for many quick changes)
let cloudTimer = 0;
function cloudSoon() {
  if (!SET.cloudAuto || !S.video) return;
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(async () => {
    const k = projKey(), raw = store.get(k, ""); if (!raw) return;
    try { await CL.put(cloudKey(), CL.pidFor(k), P.toFile(k, raw)); $("#savedAt").textContent = t("savedCloud", new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })); }
    catch (e) { if (e.code === 501) { SET.cloudAuto = false; saveSet(); } }
  }, 8000);
}
$("#cloudCopy").onclick = () => { navigator.clipboard.writeText(CL.showKey(cloudKey())).then(() => toast(t("cloudCopied"), 4000)).catch(() => {}); };
$("#cloudUse").onclick = () => {
  const k = CL.cleanKey($("#cloudKeyIn").value);
  if (!CL.validKey(k)) { toast(t("cloudBadKey"), 4000); return; }
  SET.syncKey = k; saveSet(); $("#cloudKeyIn").value = ""; $("#cloudKey").textContent = CL.showKey(k); renderCloud();
};
$("#cloudUpAll").onclick = async () => {
  const keys = P.listProjects(storeKeys(), k => store.get(k, "")).map(p => p.key);
  if (!keys.length) { toast(t("cloudNothing"), 4000); return; }
  let ok = 0, err = "";
  $("#cloudUpAll").disabled = true; $("#cloudState").textContent = t("cloudSaving");
  for (const k of keys) { try { await CL.put(cloudKey(), CL.pidFor(k), P.toFile(k, store.get(k, "{}"))); ok++; } catch (e) { err = e.message; } }
  $("#cloudUpAll").disabled = false; toast(err ? t("cloudErr", err) : t("cloudSaved", ok), 6000); renderCloud();
};
$("#projImport").onclick = () => $("#projFileIn").click();
$("#projFileIn").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try { const pr = P.fromFile(await f.text()); store.set(pr.key, pr.raw); renderProjects(); toast(t("projImported", pr.name), 5000); }
  catch (err) { toast(t("projBadFile"), 6000); }
};
// after the file of a project is opened: straight into its clip, with its work restored
async function openPendingProject(info) {
  const pr = pendingProject; pendingProject = null; if (!pr) return false;
  if (info.name !== pr.name && !(await confirmBox(t("projOtherFile", info.name, pr.name)))) return false;
  let d = {}; try { d = JSON.parse(store.get(pr.key, "{}")); } catch (e) {}
  S.autoRestore = true;
  if (info.name !== pr.name || Math.round(info.full) !== Math.round(pr.full)) { store.set(P.makeKey(info.name, info.full, pr.clipS), store.get(pr.key, "{}")); }
  const m = d.meta || {};
  if (m.clipS != null && m.clipE != null) await openClip(m.clipS, m.clipE); else await openWhole();
  return true;
}

/* ---------- cues (what is shown, and what the export draws) ---------- */
const anchorCover = () => S.covers.find(c => c.hold);
const anchorVid = () => { const a = anchorCover(); return a ? { x: a.x + a.w / 2, y: a.y + a.h / 2, w: a.w, h: a.h } : null; };
// the same anchor in fractions of the whole picture (the video sits in a box on the canvas)
const anchorObj = () => {
  const a = anchorVid(); if (!a || !sceneActive()) return a;
  const b = S.scene.box, fx = b.x - b.w / 2, fy = b.y - b.h / 2;
  return { x: fx + a.x * b.w, y: fy + a.y * b.h, w: a.w * b.w, h: a.h * b.h };
};
// The platform zone (TikTok, Reels, Shorts) of the 9:16 picture: the captions stay inside it, in the preview and in the export alike.
const cleanSafe = Sc.cleanSafe;
const safeZone = () => (S.video && S.scene ? Sc.safeFor(S.scene.format, S.safe) : null);
const capStyle = () => { const z = safeZone(); return z ? { ...S.style, safe: z } : S.style; };
const _mctx = document.createElement("canvas").getContext("2d");
const cr = font => cellRatio(_mctx, font);
function buildCues(forExport) {
  if (!S.video) return [];
  const ns = C.NO_SPACE.includes(S.tgtLang);
  // lines are wrapped to the width of the caption zone (the cover-up that holds the captions, or the band at the bottom) and never longer than the chosen number of characters
  const [cw, chh] = canvasDims();
  const meas = makeMeasure(_mctx, cw, chh, capStyle(), anchorObj()), ch = Math.max(8, num(S.style.chars, 26));
  const width = s => Math.max(1000 * s.length / ch, meas(s));
  const cues = C.buildCues(S.segs, text => { const l = C.wrapLines(text, width, 1000, ns); return l.length ? l : [""]; }, { maxLines: 2, forExport });
  // Two captions must never be on screen at once: sort by start and cut each one where the next begins
  cues.sort((a, b) => a.s - b.s);
  for (let i = 0; i + 1 < cues.length; i++) if (cues[i].e > cues[i + 1].s) cues[i].e = cues[i + 1].s;
  return cues.filter(c => c.e - c.s > 0.04);
}
function syncLock() {
  const a = anchorCover();
  $("#lockNote").hidden = !a; $("#lkBottom").disabled = !!a;
  if (a) $("#lockName").textContent = S.covers.indexOf(a) + 1;
}
function changed() {
  S.cues = buildCues(false);
  $("#btnExport").disabled = !S.video;
  lastKey = "\u0000"; noAnim = true;
  syncLock(); renderTimeline();
  if ($("#rows").children.length === S.segs.length) refreshWarn();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (!S.video) return; snap(); saveNow(); }, 500);
}
function showTrNote(msg, level) {
  const n = $("#trNote"); n.hidden = !msg; n.textContent = msg || "";
  n.className = "note" + (level ? " " + level : "");
}

/* ---------- player ---------- */
function fit() {
  if (!S.video) return;
  const wrap = $("#stageWrap"), aw = wrap.clientWidth, ah = wrap.clientHeight;
  if (aw < 20 || ah < 20) return;
  const r = sceneAr(); let w = aw, h = w / r;
  if (h > ah) { h = ah; w = h * r; }
  stage.style.width = Math.floor(w) + "px"; stage.style.height = Math.floor(h) + "px";
  lastKey = "\u0000"; lastCv = ""; noAnim = true; pvT = -1;
  renderSceneUi();
}
new ResizeObserver(fit).observe($("#stageWrap"));
vid.addEventListener("loadedmetadata", () => { fit(); if (S.video && (S.video.off > 0 || (S.trim && S.trim.a > 0 && S.video.windowed))) seek(S.trim && S.video.windowed ? S.trim.a : 0); });
/* ---------- scene: format, background, video box, texts (the model and its rules are in scene.js) ---------- */
const sceneActive = () => !!(S.video && S.scene && (!Sc.isIdentity(S.scene) || (S.av && S.av.pic)));
const sceneAr = () => (S.scene ? Sc.canvasAspect(S.scene.format, S.video.w, S.video.h) : S.video.w / S.video.h);
// size of the finished picture in pixels (the base for line breaking, not an export size)
const canvasDims = () => (S.scene && S.scene.format !== "original" ? Sc.outputSize(S.scene.format, S.video.w, S.video.h, 1080) : [S.video.w, S.video.h]);
const cleanTrim = (tr, dur) => { const a = clamp(num(tr && tr.a), 0, Math.max(0, dur - 0.5)), b = clamp(num(tr && tr.b, dur), a + 0.5, dur); return { a: +a.toFixed(3), b: +b.toFixed(3) }; };

// The frame of the last clip is offered again for the next one (a series keeps its look). The box is kept when the video has the same shape.
function rememberedScene(info) {
  const fresh = Sc.defaultScene("original", info.w, info.h);
  if (!SET.keepScene) return fresh;
  try {
    const raw = JSON.parse(store.get("ss_scene", "null"));
    if (!raw || !raw.scene) return fresh;
    let sc = Sc.cleanScene(raw.scene, info.w, info.h);
    const same = raw.src && Math.abs(raw.src.w / raw.src.h - info.w / info.h) < 0.01;
    if (!same) sc = Sc.withFormat(sc, sc.format, info.w, info.h);
    if (sc.bg.type === "image") {
      if (sc.bg.img && raw.img) loadImg(sc.bg.img, raw.img); else sc.bg.type = "color";
    }
    return sc;
  } catch (e) { return fresh; }
}
function rememberScene() {
  if (!SET.keepScene || !S.scene || !S.video) return;
  if (Sc.isIdentity(S.scene)) { store.del("ss_scene"); return; }
  const o = { scene: S.scene, src: { w: S.video.w, h: S.video.h } };
  const img = S.scene.bg.img && S.imgData[S.scene.bg.img];
  if (img && img.length < 900000) o.img = img;
  store.set("ss_scene", JSON.stringify(o));
}

const sceneUi = $("#sceneUi");
let pvDirty = true;
// With a scene the preview is the same drawing as the export (without captions, those are drawn on top as HTML so they can be dragged).
function paintScene() {
  if (!sceneActive()) return;
  if (!pvDirty && vid.currentTime === pvT && vid.paused) return;
  const [W, H] = Sc.outputSize(S.scene.format, S.video.w, S.video.h, 540);
  if (pvc.width !== W || pvc.height !== H) { pvc.width = W; pvc.height = H; }
  drawFrame(pvx, W, H, vid, ct(), sceneState(false));
  pvT = vid.currentTime; pvDirty = false;
}
function sceneState(captions) {
  return { cues: captions ? buildCues(true) : [], style: capStyle(), covers: S.covers, imgs: S.imgs, anchor: anchorVid(), scene: S.scene,
    src: { w: S.video.w, h: S.video.h }, hasVideo: S.video.hasVideo !== false, showCaptions: captions, watermark: !!PLAN.watermark, bgVideo: bgClip.el, mainEl: mainEl(), dur: S.trim ? S.trim.b - S.trim.a : S.video.dur, kbFrom: S.trim ? S.trim.a : 0,
    vr: S.av && S.av.pic ? S.av.pic : null, capStarts: S.segs.map(g => num(g.s)) };
}
function applySceneStage() {
  stage.classList.toggle("scene", sceneActive());
  const cv = $("#covers");
  if (sceneActive()) {            // the cover-ups are measured against the video, so their layer sits exactly on the video box
    const b = S.scene.box;
    Object.assign(cv.style, { left: (b.x - b.w / 2) * 100 + "%", top: (b.y - b.h / 2) * 100 + "%", width: b.w * 100 + "%", height: b.h * 100 + "%", right: "auto", bottom: "auto" });
  } else cv.style.cssText = "";
  pvDirty = true; pvT = -1; lastCv = "";
}
// every change of the scene goes through here: stage shape, preview, line breaks, save
function sceneChanged() {
  if (!S.video || !S.scene) return;
  applySceneStage(); fit(); changed();
}
function setScene(next, panel = true) {
  S.scene = Sc.cleanScene(next, S.video.w, S.video.h);
  if (panel) renderFramePanel();
  sceneChanged();
}

/* handles on the picture (frame tab): drag to move, corners resize, sides crop, wheel zooms */
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
function textBounds(l, W, H) {
  if (l.kind === "sticker" || l.kind === "image") { const z = elementSize(_mctx, l, W, H); return { x: l.x * W - z.w / 2, y: clamp(l.y * H, z.h / 2, H - z.h / 2) - z.h / 2, w: z.w, h: z.h }; }
  const fs = Math.max(8, Math.round(H * l.size / 100)), em = fs / cr(l.font);
  _mctx.save(); _mctx.font = '700 ' + em.toFixed(2) + 'px "' + l.font + '", "Segoe UI", sans-serif';
  const lines = Sc.wrapLines(l.text || " ", s => _mctx.measureText(s).width, W * 0.88);
  const w = Math.min(Math.max(...lines.map(s => _mctx.measureText(s).width)) + 2 * PADX * fs, W * 0.98), h = lines.length * fs + 2 * PADY * fs;
  _mctx.restore();
  return { x: l.x * W - w / 2, y: clamp(l.y * H, h / 2, H - h / 2) - h / 2, w, h };
}
function renderSceneUi() {
  const on = !!(S.video && S.scene && PIC_TABS.includes(S.tab));
  sceneUi.hidden = !on;
  if (!on) return;
  sceneUi.querySelectorAll(".bx").forEach(x => x.remove());
  const W = stage.clientWidth, H = stage.clientHeight, b = S.scene.box;
  const px = (el, x, y, w, h) => { el.style.left = x + "px"; el.style.top = y + "px"; el.style.width = w + "px"; el.style.height = h + "px"; };
  if (S.scene.hideVideo) { S.scene.texts.forEach(l => { if (!String(l.text).trim() && l.kind === "text") return; const r = textBounds(l, W, H), d = document.createElement("div"); d.className = "bx text" + (l.id === S.selText ? " sel" : ""); d.dataset.id = l.id; px(d, r.x, r.y, r.w, r.h); sceneUi.appendChild(d); }); return; }
  const v = document.createElement("div"); v.className = "bx video" + (S.selText ? "" : " sel");
  v.title = t("boxHint");
  px(v, (b.x - b.w / 2) * W, (b.y - b.h / 2) * H, b.w * W, b.h * H);
  HANDLES.forEach(h => { const i = document.createElement("i"); i.className = "hnd"; i.dataset.h = h; v.appendChild(i); });
  sceneUi.appendChild(v);
  S.scene.texts.forEach(l => {
    if (!String(l.text).trim() && l.kind === "text") return;
    const r = textBounds(l, W, H), d = document.createElement("div");
    d.className = "bx text" + (l.id === S.selText ? " sel" : ""); d.dataset.id = l.id;
    ["nw", "ne", "se", "sw"].forEach(h => { const i = document.createElement("i"); i.className = "hnd"; i.dataset.h = h; d.appendChild(i); });
    px(d, r.x, r.y, r.w, r.h); sceneUi.appendChild(d);
  });
}
sceneUi.addEventListener("pointerdown", e => {
  const el = e.target.closest(".bx"); if (!el || S.busy) return;
  e.preventDefault(); e.stopPropagation();
  const W = stage.clientWidth, H = stage.clientHeight, x0 = e.clientX, y0 = e.clientY;
  const isText = el.classList.contains("text"), hnd = e.target.dataset && e.target.dataset.h;
  S.selText = isText ? el.dataset.id : null;
  if (!isText) S.selMain = true;
  if (isText && S.tab !== "text") switchTab("text");
  const id = S.selText, o = isText ? { ...S.scene.texts.find(l => l.id === id) } : { ...S.scene.box };
  let moved = false;
  const er = el.getBoundingClientRect(), tcx = er.left + er.width / 2, tcy = er.top + er.height / 2, td0 = Math.max(8, Math.hypot(x0 - tcx, y0 - tcy));
  const guide = (gx, gy) => { $("#snapV").hidden = !gx; $("#snapH").hidden = !gy; };
  const move = ev => {
    if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
    moved = true;
    const dx = (ev.clientX - x0) / W, dy = (ev.clientY - y0) / H;
    if (isText && hnd) {
      // a corner of a text: the letters get larger or smaller, measured from the middle of the text
      const k = Math.hypot(ev.clientX - tcx, ev.clientY - tcy) / td0;
      editText(id, l => { l.size = clamp(Math.round(o.size * k * 10) / 10, 1, 20); }, false);
    } else if (isText) {
      const nx = Sc.snapTo(clamp(o.x + dx, 0, 1)), ny = Sc.snapTo(clamp(o.y + dy, 0, 1));
      editText(id, l => { l.x = nx; l.y = ny; }, false); guide(nx === 0.5, ny === 0.5);
    } else {
      const nb = hnd ? Sc.resizeBox(o, hnd, dx, dy) : Sc.moveBox(o, dx, dy);
      if (!hnd) { nb.x = Sc.snapTo(nb.x); nb.y = Sc.snapTo(nb.y); guide(nb.x === 0.5, nb.y === 0.5); }
      S.scene = { ...S.scene, box: nb }; sceneChanged();
    }
  };
  const up = () => {
    window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
    guide(false, false); renderFramePanel(); renderSceneUi(); if (moved) snap();
  };
  window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  renderFramePanel(); renderSceneUi();
});
// a click on the picture (not on a caption, a title or a cover-up) picks the video itself: Delete then takes it out of the frame
stage.addEventListener("pointerdown", e => { if (S.video && !S.busy && !(e.target.closest && e.target.closest("#subWrap, .bx.text, #covers .cv, #ctxMenu"))) S.selMain = true; });
stage.addEventListener("wheel", e => {
  if (!PIC_TABS.includes(S.tab) || !S.video || !S.scene) return;
  const r = stage.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height, b = S.scene.box;
  if (Math.abs(fx - b.x) > b.w / 2 || Math.abs(fy - b.y) > b.h / 2) return;
  e.preventDefault();
  S.scene = { ...S.scene, zoom: clamp(S.scene.zoom * (e.deltaY < 0 ? 1.06 : 1 / 1.06), 1, 4) };
  renderFramePanel(); sceneChanged();
}, { passive: false });

/* texts on the picture */
function editText(id, fn, panel = true) {
  const texts = S.scene.texts.map(l => { if (l.id !== id) return l; const c = { ...l }; fn(c); return Sc.cleanText(c); });
  S.scene = { ...S.scene, texts };
  if (panel) renderFramePanel();
  sceneChanged();
}
function addText() {
  if (S.scene.texts.length >= Sc.MAX_TEXTS) return;
  const l = Sc.newText({ text: t("txNew"), y: 0.1 + 0.09 * S.scene.texts.length });
  S.selText = l.id; setScene({ ...S.scene, texts: [...S.scene.texts, l] }); snap();
}
function deleteText(id) {
  S.selText = null; setScene({ ...S.scene, texts: S.scene.texts.filter(l => l.id !== id) }); snap();
}
const selTextObj = () => (S.scene && S.scene.texts.find(l => l.id === S.selText)) || null;

/* the frame panel: shows the scene, every control changes the scene through setScene */
const FM_HINT = { original: "fmHintOriginal", "9:16": "fmHint916", "1:1": "fmHint11", "4:5": "fmHint45", "16:9": "fmHint169" };
function renderHideState() {
  const hid = !!(S.scene && S.scene.hideVideo);
  $("#hideVid").checked = hid; $("#hideCard").classList.toggle("on", hid);
  $("#hideIc").innerHTML = icon(hid ? "eyeoff" : "eye", 20);
  $("#hideTitle").textContent = t(hid ? "hideOnT" : "hideOffT");
  $("#tlEye").innerHTML = icon(hid ? "eyeoff" : "eye", 13); $("#tlEye").classList.toggle("on", hid);
  $("#hiddenBadge").hidden = !hid || S.view !== "editor";
}
$("#tlEye").onclick = () => toggleHideVideo(!(S.scene && S.scene.hideVideo));
function renderFramePanel() {
  renderHideState(); renderMainPick();
  if (!S.scene || !S.video) return;
  renderCropPanel(); if (S.tab === "text") renderTextAnimTiles();
  const sc = S.scene, bg = sc.bg, set = (id, v) => { const el = $("#" + id); if (document.activeElement !== el) el.value = v; };
  $$("#fmtSeg button").forEach(b => b.classList.toggle("on", b.dataset.f === sc.format));
  $("#accFormatV").textContent = sc.format === "original" ? t("fmOriginal") : sc.format;
  $("#fmtHint").textContent = t(FM_HINT[sc.format]);
  $$("#bgSeg button").forEach(b => b.classList.toggle("on", b.dataset.b === bg.type));
  $("#accBgV").textContent = t({ color: "bgColor", image: "bgImage", video: "bgVideo", clip: "bgVideoClip" }[bg.type]);
  $("#bgColorW").hidden = bg.type !== "color"; $("#bgImgW").hidden = bg.type !== "image";
  $("#bgClipW").hidden = bg.type !== "clip"; $("#bgClipW").textContent = bg.type === "clip" ? (bgClip.el ? t("bgClipName", bgClip.name) : t("bgClipLost")) : "";
  $("#bgBlurW").hidden = bg.type !== "video"; $("#bgDimW").hidden = bg.type === "color";
  set("bgCol", bg.color); $("#bgImgName").textContent = bg.img ? t("picChosen") : t("picNone");
  set("bgBlur", bg.blur); $("#bgBlurV").textContent = Math.round(bg.blur);
  set("bgDim", bg.dim); $("#bgDimV").textContent = Math.round(bg.dim * 100) + "%";
  set("bxZoom", sc.zoom); $("#bxZoomV").textContent = sc.zoom.toFixed(2) + "x";
  set("bxPx", sc.px); set("bxPy", sc.py);
  set("bxRound", sc.radius); $("#bxRoundV").textContent = Math.round(sc.radius * 100) + "%";
  $("#accTextsV").textContent = sc.texts.length ? String(sc.texts.length) : "";
  const list = $("#txList"); list.innerHTML = "";
  sc.texts.forEach((l, i) => {
    const b = document.createElement("button"); b.className = "chip tx" + (l.id === S.selText ? " on" : "");
    b.textContent = (i + 1) + ". " + (l.kind === "text" ? (l.text.trim().slice(0, 18) || "...") : (l.kind === "image" ? t("elImage") : t("el_" + l.st)));
    b.onclick = () => { S.selText = l.id; renderFramePanel(); renderSceneUi(); };
    list.appendChild(b);
  });
  $("#txAdd").disabled = sc.texts.length >= Sc.MAX_TEXTS;
  const l = selTextObj(); $("#txProps").hidden = !l;
  $("#txProps").classList.toggle("iselement", !!l && l.kind !== "text");
  $("#txProps").classList.toggle("isimage", !!l && l.kind === "image");
  if (l) {
    set("txText", l.text); set("txFont", l.font); set("txSize", l.size); $("#txSizeV").textContent = l.size.toFixed(1);
    set("txColor", l.color); set("txOutC", l.outlineColor); set("txOut", l.outline); $("#txOutV").textContent = String(l.outline);
    $("#txBox").checked = l.box; $("#txBoxW").hidden = !l.box; set("txBoxC", l.boxColor); set("txBoxO", l.boxOpacity); $("#txBoxOV").textContent = Math.round(l.boxOpacity * 100) + "%";
    set("txAnim", l.anim);
    const whole = l.from == null && l.to == null; $("#txWhole").checked = whole; $("#txTimeW").hidden = whole;
    set("txFrom", l.from == null ? 0 : l.from); set("txTo", l.to == null ? S.video.dur : l.to);
  }
  $("#scKeep").checked = !!SET.keepScene;
  renderSceneTpl(); renderSafeUi();
}
const pickFormat = f => { if (!S.video) return; setScene(Sc.withFormat(S.scene, f, S.video.w, S.video.h)); snap(); };
$$("#fmtSeg button").forEach(b => b.onclick = () => pickFormat(b.dataset.f));
$$("#fmtBarSeg button").forEach(b => b.onclick = () => pickFormat(b.dataset.f));
// the zones of the apps on the 9:16 picture: drawn over the preview only, and the captions keep inside them (preview and export)
function renderSafeUi() {
  if (!S.video || !S.scene) return;
  const z = safeZone(), vert = S.scene.format === "9:16", ui = $("#safeUi");
  $$("#fmtBarSeg button").forEach(b => b.classList.toggle("on", b.dataset.f === S.scene.format));
  $("#safeCtl").hidden = !vert; $("#fbNo").hidden = vert;
  if (document.activeElement !== $("#safeSel")) $("#safeSel").value = S.safe;
  $("#safeShow").checked = SET.safeShow !== false;
  ui.hidden = !(z && SET.safeShow !== false);
  if (z) {
    const q = $("#safeUi"), st = (sel, o) => Object.assign(q.querySelector(sel).style, o), p = v => (v * 100) + "%";
    st(".sbt", { height: p(z.t) }); st(".sbb", { height: p(z.b) });
    st(".sbl", { width: p(z.l), top: p(z.t), bottom: p(z.b) }); st(".sbr", { width: p(z.r), top: p(z.t), bottom: p(z.b) });
    q.classList.toggle("proto", !!SET.safeProto); q.style.setProperty("--st", p(z.t)); q.style.setProperty("--sl", p(z.l)); q.dataset.safe = t("sfSafe");
  }
  updZoneWarn();
  renderProto(vert);
}
/* A preview of how the video looks inside the app: a generic, original drawing of the usual buttons
   (no real logos): the like, comment, save and share column, the name and description, the M_sound.music line
   and "liked by friends". Only over the preview, never in the export. */
function renderProto(vert) {
  const el = $("#safeProto"), on = vert && SET.safeProto && S.safe !== "none";
  $("#safeProtoOn").checked = !!SET.safeProto; el.hidden = !on; if (!on) return;
  // everything is placed from the same zone numbers as the striped zones, in real pixels of the preview, so the drawing
  // matches the zones and nothing is stretched
  const z = safeZone() || Sc.SAFE.tikreels, W = Math.max(1, el.clientWidth), H = Math.max(1, el.clientHeight);
  const yt = S.safe === "shorts", ig = S.safe === "reels", fs = Math.max(8, W * 0.036), esc = x => String(x).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const heart = "M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z", bubble = "M4 5h16v11H9l-5 4z", mark = "M6 3h12v18l-6-4-6 4z", share = "M13 4l8 7-8 7v-4c-5 0-8 1.5-10 5 0-6 3-10 10-11z";
  // the button column: in the right zone, from the middle of the frame down to the bottom zone
  const cw = W * z.r, cx = W - cw / 2, ic = Math.min(cw * 0.62, W * 0.085), bottomY = H * (1 - z.b), n = yt ? 4 : 5, step = Math.min(ic * 2.25, (bottomY - H * 0.36) / n);
  let col = "";
  const icons = [[heart, "24,1k"], [bubble, "312"], [mark, "1.204"], [share, t("prShare")]];
  let y = bottomY - step * icons.length - (yt ? 0 : step);
  if (!yt) col += `<circle cx="${cx}" cy="${y + ic * 0.5}" r="${ic * 0.55}" fill="#9ca3af" stroke="#fff" stroke-width="1.5"/><circle cx="${cx}" cy="${y + ic * 1.05}" r="${ic * 0.2}" fill="${ig ? "#fff" : "#ef4444"}"/>`, y += step;
  for (const [d, lab] of icons) {
    col += `<g transform="translate(${cx - ic / 2},${y}) scale(${ic / 24})"><path d="${d}" fill="#fff"/></g><text x="${cx}" y="${y + ic + fs * 1.05}" text-anchor="middle" font-size="${fs * 0.78}" font-weight="700" fill="#fff">${esc(lab)}</text>`;
    y += step;
  }
  // the name, the description and the sound line: in the bottom zone, left of the buttons
  const lx = W * z.l + fs * 0.4, by = bottomY + fs * 1.6;
  const bottom = `<circle cx="${lx + fs * 0.75}" cy="${by - fs * 0.35}" r="${fs * 0.75}" fill="#9ca3af"/>
    <text x="${lx + fs * 1.9}" y="${by}" font-size="${fs}" font-weight="800" fill="#fff">@${esc(t("prUser"))}</text>
    <rect x="${lx + fs * 8.6}" y="${by - fs * 0.95}" width="${fs * 4.4}" height="${fs * 1.35}" rx="${fs * 0.35}" fill="${yt ? "#fff" : "none"}" stroke="#fff" stroke-width="1"/>
    <text x="${lx + fs * 10.8}" y="${by - fs * 0.02}" text-anchor="middle" font-size="${fs * 0.75}" font-weight="700" fill="${yt ? "#000" : "#fff"}">${esc(t(yt ? "prSub" : "prFollow"))}</text>
    <text x="${lx}" y="${by + fs * 1.6}" font-size="${fs * 0.9}" fill="#fff">${esc(t("prDesc"))}</text>
    <circle cx="${lx + fs * 0.4}" cy="${by + fs * 2.75}" r="${fs * 0.38}" fill="#f472b6"/><circle cx="${lx + fs * 0.9}" cy="${by + fs * 2.75}" r="${fs * 0.38}" fill="#60a5fa"/>
    <text x="${lx + fs * 1.6}" y="${by + fs * 3.0}" font-size="${fs * 0.8}" fill="#fff">${esc(t("prFriends"))}</text>
    <text x="${lx}" y="${by + fs * 4.4}" font-size="${fs * 0.8}" fill="#fff">\u266A ${esc(t("prSound"))}</text>`;
  // the top bar of the app
  const top = `<text x="${W / 2}" y="${H * z.t * 0.55}" text-anchor="middle" font-size="${fs * 1.05}" font-weight="800" fill="#fff">${esc(t(yt ? "prShorts" : ig ? "prReels" : "prTop"))}</text>`;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui, sans-serif">${top}${col}${bottom}</svg>`;
}
$("#safeProtoOn").onchange = e => { SET.safeProto = e.target.checked; saveSet(); renderSafeUi(); };
$("#safeSel").onchange = e => { S.safe = cleanSafe(e.target.value); SET.safe = S.safe; saveSet(); renderSafeUi(); changed(); snap(); };
$("#safeShow").onchange = e => { SET.safeShow = e.target.checked; saveSet(); renderSafeUi(); };
$$("#bgSeg button").forEach(b => b.onclick = () => {
  if (b.dataset.b === "image" && !S.scene.bg.img) { S.imgFor = "bg"; $("#imgInput").click(); return; }
  if (b.dataset.b === "clip" && !bgClip.el) { $("#bgFileIn").click(); return; }
  setScene({ ...S.scene, bg: { ...S.scene.bg, type: b.dataset.b } }); snap();
});
const bgEdit = (k, fn) => e => { setScene({ ...S.scene, bg: { ...S.scene.bg, [k]: fn(e.target.value) } }, false); $("#bgBlurV").textContent = Math.round(S.scene.bg.blur); $("#bgDimV").textContent = Math.round(S.scene.bg.dim * 100) + "%"; };
$("#bgCol").oninput = bgEdit("color", v => v);
$("#bgBlur").oninput = bgEdit("blur", num);
$("#bgDim").oninput = bgEdit("dim", num);
$("#bgPick").onclick = () => { S.imgFor = "bg"; $("#imgInput").click(); };
const boxFmt = () => Sc.canvasAspect(S.scene.format, S.video.w, S.video.h);
$("#bxFit").onclick = () => { setScene({ ...S.scene, box: Sc.fitBox("contain", boxFmt(), S.video.w / S.video.h), zoom: 1, px: 0, py: 0 }); snap(); };
$("#bxFill").onclick = () => { setScene({ ...S.scene, box: Sc.fitBox("fill", boxFmt(), S.video.w / S.video.h) }); snap(); };
["Top", "Mid", "Bot"].forEach(k => { $("#bx" + k).onclick = () => { setScene({ ...S.scene, box: Sc.alignBox(S.scene.box, { Top: "top", Mid: "middle", Bot: "bottom" }[k]) }); snap(); }; });
const boxEdit = k => e => { setScene({ ...S.scene, [k]: num(e.target.value) }, false); renderFramePanel(); };
$("#bxZoom").oninput = boxEdit("zoom"); $("#bxPx").oninput = boxEdit("px"); $("#bxPy").oninput = boxEdit("py"); $("#bxRound").oninput = boxEdit("radius");
["bxZoom", "bxPx", "bxPy", "bxRound", "bgBlur", "bgDim", "bgCol"].forEach(id => $("#" + id).addEventListener("change", () => snap()));
$("#txAdd").onclick = addText;
$("#txDel").onclick = () => { if (S.selText) deleteText(S.selText); };
const txBind = (id, fn, ev = "input") => $("#" + id).addEventListener(ev, e => { if (S.selText) editText(S.selText, l => fn(l, e.target), false); });
txBind("txText", (l, el) => { l.text = el.value; }); txBind("txFont", (l, el) => { l.font = el.value; });
txBind("txSize", (l, el) => { l.size = num(el.value, 5); }); txBind("txColor", (l, el) => { l.color = el.value; }); txBind("txOutC", (l, el) => { l.outlineColor = el.value; });
txBind("txOut", (l, el) => { l.outline = num(el.value); }); txBind("txBoxC", (l, el) => { l.boxColor = el.value; }); txBind("txBoxO", (l, el) => { l.boxOpacity = num(el.value, 0.6); });
txBind("txAnim", (l, el) => { l.anim = el.value; }, "change");
txBind("txFrom", (l, el) => { l.from = el.value === "" ? null : num(el.value); }); txBind("txTo", (l, el) => { l.to = el.value === "" ? null : num(el.value); });
$("#txBox").onchange = e => { if (S.selText) editText(S.selText, l => { l.box = e.target.checked; }); snap(); };
$("#txWhole").onchange = e => { if (!S.selText) return; editText(S.selText, l => { if (e.target.checked) { l.from = null; l.to = null; } else { l.from = +ct().toFixed(1); l.to = +Math.min(ct() + 3, S.video.dur).toFixed(1); } }); snap(); };
$("#txFromNow").onclick = () => { if (S.selText) editText(S.selText, l => { l.from = +ct().toFixed(2); }); snap(); };
$("#txToNow").onclick = () => { if (S.selText) editText(S.selText, l => { l.to = +ct().toFixed(2); }); snap(); };
["txText", "txFont", "txSize", "txColor", "txOutC", "txOut", "txBoxC", "txBoxO", "txFrom", "txTo"].forEach(id => $("#" + id).addEventListener("change", () => { renderFramePanel(); snap(); }));
$("#scKeep").onchange = e => { SET.keepScene = e.target.checked; saveSet(); if (!SET.keepScene) store.del("ss_scene"); };

/* saved frames (templates) */
const SCENE_TPL_MAX = 8, SCENE_TPL_IMG_MAX = 900000;
const getSceneTpls = () => { try { const o = JSON.parse(store.get("ss_scenes", "{}")); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } };
function renderSceneTpl() {
  const box = $("#scList"); box.innerHTML = "";
  Object.entries(getSceneTpls()).forEach(([name, tp]) => {
    const b = document.createElement("button"); b.className = "chip"; b.textContent = name;
    b.onclick = () => applySceneTpl(tp);
    const x = document.createElement("button"); x.className = "chip x"; x.textContent = "x"; x.title = t("tplDel");
    x.onclick = async () => { if (!(await confirmBox(t("tplDelQ", name), { danger: true, ok: t("cmDel") }))) return; const all = getSceneTpls(); delete all[name]; store.set("ss_scenes", JSON.stringify(all)); renderSceneTpl(); };
    box.append(b, x);
  });
}
function applySceneTpl(tp) {
  const sc0 = Sc.fromTemplate(tp && tp.scene, S.video.w, S.video.h); if (!sc0) return;
  let sc = sc0;
  const same = tp.src && Math.abs(tp.src.w / tp.src.h - S.video.w / S.video.h) < 0.01;
  if (!same) sc = Sc.withFormat(sc, sc.format, S.video.w, S.video.h);
  if (sc.bg.type === "image") { if (sc.bg.img && tp.img) loadImg(sc.bg.img, tp.img); else sc.bg.type = "color"; }
  S.selText = null; setScene(sc); snap();
}
$("#scSave").onclick = async () => {
  const name = ((await promptBox(t("scName"), { ph: t("tplNamePh") })) || "").trim().slice(0, 40); if (!name || name === "__proto__") return;
  const all = getSceneTpls();
  if (!all[name] && Object.keys(all).length >= SCENE_TPL_MAX) { toast(t("scFull")); return; }
  const o = { scene: Sc.toTemplate(S.scene), src: { w: S.video.w, h: S.video.h } };
  const img = S.scene.bg.img && S.imgData[S.scene.bg.img];
  if (img) { if (img.length < SCENE_TPL_IMG_MAX) o.img = img; else { o.scene.bg = { ...o.scene.bg, type: "color", img: "" }; toast(t("scBig")); } }
  all[name] = o; store.set("ss_scenes", JSON.stringify(all)); renderSceneTpl(); toast(t("scSaved"));
};

/* ---------- trim: the part of the clip that is exported ---------- */
const trimOn = () => !!(S.video && S.trim && (S.trim.a > 0.04 || S.trim.b < S.video.dur - 0.04));
// Follows a drag until the button is let go. It also ends on pointercancel, on a move with no button pressed, when the window loses focus
// and on Escape, so a handle or a block never keeps following the mouse after the drag.
function trackPointer(move, end) {
  let done = false;
  const stop = ev => {
    if (done) return; done = true;
    window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", stop);
    window.removeEventListener("pointercancel", stop); window.removeEventListener("blur", stop); window.removeEventListener("keydown", key, true);
    if (end) end(ev);
  };
  const mv = ev => { if (ev.buttons === 0) stop(ev); else move(ev); };
  const key = ev => { if (ev.key === "Escape") stop(ev); };
  window.addEventListener("pointermove", mv); window.addEventListener("pointerup", stop);
  window.addEventListener("pointercancel", stop); window.addEventListener("blur", stop); window.addEventListener("keydown", key, true);
  return stop;
}
const rulerTime = x => Math.floor(x / 60) + ":" + String(Math.floor(x % 60)).padStart(2, "0");
function renderRuler() {
  const box = $("#ruler"); if (!box) return; box.innerHTML = "";
  if (!S.video) return;
  const D = S.video.dur, w = $("#tl").clientWidth; if (!(D > 0) || w < 60) return;
  const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].find(v => v / D * w >= 64) || 3600;
  for (let x = 0; x < D; x += step) { const el = document.createElement("span"); el.className = "tk"; el.style.left = (x / D * 100) + "%"; el.textContent = rulerTime(x); box.appendChild(el); }
}
function tlTip(sec) {
  const tip = $("#tlTip"); if (!tip) return;
  if (sec == null) { tip.hidden = true; return; }
  tip.hidden = false; tip.style.left = clamp(sec / S.video.dur * 100, 4, 96) + "%"; tip.textContent = fmt(sec);
}
// Everything on the timeline that shows the trim is drawn from S.trim here and nowhere else: the hatched dropped parts, the white frame, the handles and the sentence.
// the clip's place: a label on the clip frame and a small bar of the whole recording above the timeline
function renderClipPlace() {
  if (!S.video || !S.trim) return;
  const v = S.video, kept = X.keptLength(S.trim.a, S.trim.b, S.cuts || []);
  $("#tfLab").textContent = t("tfLab", fmt(v.off + S.trim.a), fmt(v.off + S.trim.b), fmtDur(kept));
  const mm = $("#tlMini"), full = S.full ? (S.full.full || S.full.dur) : 0;
  mm.hidden = !(v.windowed && full > v.dur + 1);
  if (mm.hidden) return;
  $("#mmWin").style.left = (v.off / full * 100) + "%"; $("#mmWin").style.width = (v.dur / full * 100) + "%";
  $("#mmClip").style.left = ((v.off + S.trim.a) / full * 100) + "%"; $("#mmClip").style.width = Math.max(0.4, (S.trim.b - S.trim.a) / full * 100) + "%";
  $("#mmText").textContent = t("mmText", fmtH(v.off + S.trim.a), fmtH(v.off + S.trim.b), fmtH(full));
}
function renderTrim() {
  if (!S.video || !S.trim) return;
  const D = S.video.dur; if (!(D > 0) || !Number.isFinite(D)) return;
  S.trim = cleanTrim(S.trim, D);                                   // always a valid range inside the clip
  const a = S.trim.a / D * 100, b = S.trim.b / D * 100, on = trimOn();
  const L = $("#trimL"), R = $("#trimR"), F = $("#trimFrame");
  L.hidden = !(on && a > 0.05); R.hidden = !(on && b < 99.95); F.hidden = !on;      // the whole clip: nothing is drawn
  L.style.width = a + "%"; R.style.width = (100 - b) + "%";
  F.style.left = a + "%"; F.style.width = (b - a) + "%";
  $("#hIn").style.left = a + "%"; $("#hOut").style.left = b + "%";
  const cutN = (S.cuts || []).filter(c => c.b > S.trim.a && c.a < S.trim.b).length, kept = X.keptLength(S.trim.a, S.trim.b, S.cuts || []);
  $("#trimInfo").textContent = (on ? t("trimInfo", fmt(S.trim.a), fmt(S.trim.b), fmtDur(kept)) : t("trimAll", fmtDur(kept))) + (cutN ? " " + t("cutsInfo", cutN) : "");
  renderCuts(); renderClipPlace();
  $("#btnTrimReset").disabled = !on;
}
function setTrim(which) {
  if (!S.video || !S.trim) return;
  const D = S.video.dur, tm = clamp(ct(), 0, D);
  S.trim = cleanTrim(which === "in" ? { a: Math.min(tm, S.trim.b - 0.5), b: S.trim.b } : { a: S.trim.a, b: Math.max(tm, S.trim.a + 0.5) }, D);
  renderTrim(); changed(); snap(); extendHeard();
}
function dragTrim(which) {
  const D = S.video.dur, h = $(which === "in" ? "#hIn" : "#hOut"), box = $("#tlScroll"), before = { ...S.trim };
  h.classList.add("drag");
  trackPointer(ev => {
    // near the edge of the visible timeline it scrolls by itself, so the edge can be dragged anywhere in the recording
    const vb = box.getBoundingClientRect(), edge = 40;
    if (ev.clientX > vb.right - edge) box.scrollLeft += Math.min(60, (ev.clientX - (vb.right - edge)) * 1.5);
    else if (ev.clientX < vb.left + edge) box.scrollLeft -= Math.min(60, ((vb.left + edge) - ev.clientX) * 1.5);
    const r = $("#tl").getBoundingClientRect();
    const tm = clamp((ev.clientX - r.left) / r.width, 0, 1) * D;
    S.trim = cleanTrim(which === "in" ? { a: Math.min(tm, S.trim.b - 0.5), b: S.trim.b } : { a: S.trim.a, b: Math.max(tm, S.trim.a + 0.5) }, D);
    seek(which === "in" ? S.trim.a : S.trim.b); renderTrim(); tlTip(which === "in" ? S.trim.a : S.trim.b); changed();
  }, ev => {
    h.classList.remove("drag"); tlTip(null);
    if (ev && ev.key === "Escape") { S.trim = before; renderTrim(); changed(); return; }      // Escape takes the drag back
    snap(); extendHeard();
  });
}
$("#btnIn").onclick = () => setTrim("in"); $("#btnOut").onclick = () => setTrim("out");
$("#btnTrimReset").onclick = () => { if (!S.video || !trimOn()) return; S.trim = S.video.clipS != null ? cleanTrim({ a: S.video.clipS - S.video.off, b: S.video.clipE - S.video.off }, S.video.dur) : { a: 0, b: S.video.dur }; renderTrim(); changed(); snap(); };

/* ---------- fixing the warnings of the caption list (rules and tests: captions.js autoFix) ---------- */
$("#btnFix").onclick = () => {
  if (!S.video || !S.segs.length) { toast(t("fixNone")); return; }
  clearTimeout(saveTimer); snap();                      // what was before stays one Ctrl+Z away
  const r = Cap.autoFix(S.segs, S.video.dur);
  if (!r.total) { toast(t("fixNone")); return; }
  S.segs = r.segs; S.openSeg = null; renderRows(); changed(); snap();
  toast(t("fixDone", r.total, r.left) + (r.left ? " " + t("fixLeft", r.left) : ""), 9000);
};

/* ---------- safe picture: the video is also drawn on a canvas, for computers where the plain video element stays black ---------- */
const pvc = $("#pvc"), pvx = pvc.getContext("2d");
let pvT = -1, pvW = 0;
function paintView(force) {
  if (!S.video || vid.readyState < 2 || !vid.videoWidth) return;
  if (!force && vid.currentTime === pvT && pvW === vid.videoWidth) return;
  const w = Math.min(vid.videoWidth, 1280), h = Math.round(w * vid.videoHeight / vid.videoWidth);
  if (pvc.width !== w || pvc.height !== h) { pvc.width = w; pvc.height = h; }
  pvx.drawImage(vid, 0, 0, w, h); pvT = vid.currentTime; pvW = vid.videoWidth;
}
const applyView = () => { stage.classList.toggle("safe", SET.view === "safe"); pvT = -1; if (SET.view === "safe") paintView(true); };
["seeked", "loadeddata", "canplay", "emptied"].forEach(ev => vid.addEventListener(ev, () => { pvT = -1; }));
const togglePlay = () => {
  if (!S.video) return;
  if (vid.paused) { if (ct() >= S.trim.b - 0.1 || ct() < S.trim.a - 0.02) seek(S.trim.a); vid.play().catch(() => {}); } else vid.pause();
};
const updPlay = () => { const b = $("#play"); b.dataset.ic = vid.paused ? "play" : "pause"; b.dataset.ia = vid.paused ? "play" : "pause"; b.title = t(b.dataset.ia); b.setAttribute("aria-label", b.title); paintIcons(b.parentNode); };
$("#play").onclick = togglePlay;
vid.addEventListener("click", togglePlay);
vid.addEventListener("play", updPlay); vid.addEventListener("pause", updPlay);
$("#speed").onchange = e => { vid.playbackRate = num(e.target.value, 1); };
/* ---------- the player: skip, a scrub bar of the clip with the time under the pointer, volume, full screen ---------- */
S.userVol = 1;
$("#pBack").onclick = () => seek(clamp(ct() - 5, S.trim ? S.trim.a : 0, S.video.dur));
$("#pFwd").onclick = () => seek(clamp(ct() + 5, 0, S.trim ? S.trim.b : S.video.dur));
$("#pVol").oninput = e => { S.userVol = num(e.target.value, 1); renderVol(); };
$("#pMute").onclick = () => { S.userVol = S.userVol > 0 ? 0 : 1; $("#pVol").value = S.userVol; renderVol(); };
function renderVol() { $("#pMute").innerHTML = icon(S.userVol > 0 ? "M_sound.music" : "eyeoff", 15); $("#pMute").classList.toggle("off", S.userVol === 0); }
const scrubRange = () => S.trim ? [S.trim.a, S.trim.b] : [0, S.video ? S.video.dur : 0];
function scrubAt(ev) { const r = $("#pScrub").getBoundingClientRect(), [a, b] = scrubRange(); return a + clamp((ev.clientX - r.left) / r.width, 0, 1) * (b - a); }
$("#pScrub").addEventListener("pointerdown", e => { if (!S.video) return; seek(scrubAt(e)); trackPointer(ev => seek(scrubAt(ev)), () => {}); });
$("#pScrub").addEventListener("pointermove", e => { if (!S.video) return; const tip = $("#psTip"), r = $("#pScrub").getBoundingClientRect(); tip.hidden = false; tip.textContent = fmt(scrubAt(e) - scrubRange()[0]); tip.style.left = clamp(e.clientX - r.left, 0, r.width) + "px"; });
$("#pScrub").addEventListener("pointerleave", () => { $("#psTip").hidden = true; });
function renderScrub(tm) {
  const [a, b] = scrubRange(), f = b > a ? clamp((tm - a) / (b - a), 0, 1) : 0;
  $("#psFill").style.width = (f * 100) + "%"; $("#psKnob").style.left = (f * 100) + "%";
}
// full screen: the picture and the player bar fill the screen; Esc or the button leaves it
const fsEl = () => $("#editor");
function toggleFull() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else if (fsEl().requestFullscreen) fsEl().requestFullscreen().catch(() => toast(t("fsNo"), 3000));
}
$("#pFull").onclick = toggleFull;
document.addEventListener("fullscreenchange", () => {
  const on = !!document.fullscreenElement; document.body.classList.toggle("fs", on);
  $("#pFull").innerHTML = icon(on ? "shrink" : "expand", 16); setTimeout(fit, 60);
});
// A text field keeps the keyboard until something else takes it. The timeline never takes focus (it handles the mouse itself), so a click anywhere
// outside the fields lets go of the field: Ctrl+Z, I, O and the space bar then reach the editor.
document.addEventListener("focusin", e => { const el = e.target; if (el && el.dataset && /^(textarea|input)$/i.test(el.tagName)) el.dataset.v0 = el.value; });
document.addEventListener("pointerdown", e => {
  const a = document.activeElement;
  if (a && a !== e.target && /^(textarea|input)$/i.test(a.tagName) && !(e.target.closest && e.target.closest("textarea,input,select,label"))) a.blur();
}, true);
document.addEventListener("keydown", e => {
  const tag = (e.target.tagName || "").toLowerCase(), ty = e.target.type || "";
  const typing = tag === "textarea" || (tag === "input" && (ty === "text" || ty === "number" || ty === "password"));
  const histKey = (e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase());
  // in a text field Ctrl+Z belongs to the field while it has typing to take back, otherwise to the editor
  if (typing && histKey && S.video && S.view === "editor" && !S.busy && !document.querySelector(".overlay:not([hidden])") && e.target.value === e.target.dataset.v0) {
    e.preventDefault(); e.target.blur();
    if (e.key.toLowerCase() === "y" || e.shiftKey) redo(); else undo();
    return;
  }
  if (typing || !S.video || S.view !== "editor" || S.busy) return;
  if (e.code === "Space" && tag !== "select" && tag !== "button") { e.preventDefault(); togglePlay(); }
  else if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey) { e.preventDefault(); toggleFull(); }
  else if ((e.key === "Delete" || e.key === "Backspace") && S.cutSel) { e.preventDefault(); cutSelection(); }
  else if (e.key === "Escape" && S.cutSel) { S.cutSel = null; renderCuts(); }
  // Delete removes the thing picked last: a cover-up, a title or element, or a caption
  else if ((e.key === "Delete" || e.key === "Backspace") && S.lastPick === "cover" && S.sel) { e.preventDefault(); deleteCover(S.sel); }
  else if ((e.key === "Delete" || e.key === "Backspace") && S.lastPick === "text" && S.selText) { e.preventDefault(); deleteText(S.selText); toast(t("delDone"), 3000, "del"); }
  else if ((e.key === "Delete" || e.key === "Backspace") && S.lastPick === "cap" && S.openSeg) { e.preventDefault(); capDelete(S.openSeg); toast(t("delDone"), 3000, "del"); }
  else if ((e.key === "Delete" || e.key === "Backspace") && S.lastPick === "fx" && S.selFx) { e.preventDefault(); M_fxtrack.remove(S.selFx); }
  else if ((e.key === "Delete" || e.key === "Backspace") && S.lastPick === "main" && S.selMain) { e.preventDefault(); deleteMain(); }
  else if ((e.key === "Delete" || e.key === "Backspace") && S.av && S.av.music && S.tab === "audio") { e.preventDefault(); $("#auMusicDel").click(); }
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "s") capSplit();
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") { e.preventDefault(); dupSelected(); }
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "i") setTrim("in");
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "o") setTrim("out");
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
  else if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
    const tm = ct(), g = S.openSeg && S.segs.includes(S.openSeg) ? S.openSeg : S.segs.find(x => tm >= num(x.s) && tm < num(x.e));
    if (!g) return;
    e.preventDefault(); Cap.shift(g, e.key === "ArrowLeft" ? -0.1 : 0.1, S.video.dur); changed();
  }
});

/* ---------- timeline ---------- */
const TL_TOP = 134, TL_LANE = 18;
// the rows of the timeline under the picture and the sound rows, top to bottom
function tlRows() {
  const D = S.video.dur, texts = (S.scene && S.scene.texts) || [];
  const sp = (s, e) => ({ s, e: Math.max(e, s + 0.05) });
  const txSpan = l => sp(l.from == null ? 0 : l.from, l.to == null ? D : Math.min(l.to, D));
  const shown = l => l.kind !== "text" || String(l.text).trim();
  return [
    { key: "cap", lab: "tlCaps", cls: "lc", items: S.segs.filter(g => num(g.e) > num(g.s)).map(g => ({ ...sp(num(g.s), num(g.e)), g })) },
    { key: "txt", lab: "tlTexts", cls: "lt", items: texts.filter(l => l.kind === "text" && shown(l)).map(l => ({ ...txSpan(l), l })) },
    { key: "el", lab: "tlEls", cls: "le", items: texts.filter(l => l.kind !== "text").map(l => ({ ...txSpan(l), l })) },
    { key: "fx", lab: "tlFx", cls: "lf", items: M_fxtrack.spans() },
    { key: "cov", lab: "tlCovers", cls: "lv", items: S.covers.map(c => ({ ...sp(c.whole ? 0 : num(c.from), c.whole ? D : num(c.to)), c })) },
  ].filter(r => r.items.length || !["el", "cov"].includes(r.key));     // the Elements and Blur rows show once they have something
}
// the row names on the left, each as high as its row
function renderTlLabels(rows) {
  const box = $(".tllabels"); box.querySelectorAll(".dl").forEach(x => x.remove());
  let y = TL_TOP;
  for (const r of rows) {
    const d = document.createElement("div"); d.className = "dl " + r.cls; d.textContent = t(r.lab);
    d.style.marginTop = (r === rows[0] ? 4 : 2) + "px"; d.style.height = r.height + "px";
    box.appendChild(d); y = r.top + r.height;
  }
}
function renderTimeline() {
  const box = $("#tlBlocks"); box.innerHTML = "";
  if (!S.video) return;
  const D = S.video.dur;
  const edges = d => { const a = document.createElement("i"); a.className = "hl"; a.dataset.h = "s"; const b = document.createElement("i"); b.className = "hr"; b.dataset.h = "e"; d.append(a, b); };
  // the picture and the sound of the recording each have their own row: drag their edges to show the picture or hear the sound only for a part
  if (S.av && S.trim) for (const k of ["pic", "aud"]) {
    const [s, e] = S.av[k] || [S.trim.a, S.trim.b];
    const d = document.createElement("div"); d.className = "tlb " + k + (S.av[k] ? " own" : "") + (k === "aud" && S.av.gain === 0 ? " muted" : ""); d.dataset.av = k;
    d.style.left = (s / D * 100) + "%"; d.style.width = Math.max((e - s) / D * 100, 0.3) + "%";
    d.title = t(k === "pic" ? "tlPicTip" : "tlAudTip");
    const hid = k === "pic" && S.scene && S.scene.hideVideo;
    if (k === "aud" && S.av.shift) { d.classList.add("moved"); d.dataset.shift = (S.av.shift > 0 ? "+" : "") + S.av.shift.toFixed(2) + " s"; }
    if (hid) d.classList.add("hid");
    const lab = document.createElement("span"); lab.className = "tlbl"; lab.textContent = k === "pic" ? (hid ? t("tlPicHidden") : "") : (S.av.gain === 0 ? t("auMuted") : Math.round(S.av.gain * 100) + "%" + (S.av.music ? "  +  " + t("auMusic") : ""));
    d.appendChild(lab); edges(d);
    if (k === "aud") {
      // fade in and fade out: the slope drawn on the row, and a small round handle at each top corner to drag
      const len = Math.max(0.1, e - s);
      d.style.setProperty("--fi", Math.min(100, S.av.fin / len * 100) + "%"); d.style.setProperty("--fo", Math.min(100, S.av.fout / len * 100) + "%");
      const ramp = document.createElement("span"); ramp.className = "ramp"; d.appendChild(ramp);
      // the fade handles stay at least 12 px in from the ends, clear of the edge handles
      for (const f of ["fin", "fout"]) { const h = document.createElement("i"); h.className = "fh " + f; h.dataset.fade = f; h.title = t(f === "fin" ? "auFin" : "auFout"); h.style[f === "fin" ? "left" : "right"] = "max(12px, calc(var(--" + (f === "fin" ? "fi" : "fo") + ") - 6px))"; d.appendChild(h); }
    }
    box.appendChild(d);
  }
  // the rows under the picture and the sound: blocks that overlap go one under the other (lanes), so every block can be clicked
  const rows = layoutRows(tlRows(), TL_TOP, TL_LANE, 2), end = rows.pop().end;
  $("#tl").style.height = end + "px";
  renderTlLabels(rows);
  const put = (d, it, r, i) => {
    d.style.left = (it.s / D * 100) + "%"; d.style.width = Math.max((it.e - it.s) / D * 100, 0.3) + "%";
    d.style.top = (r.top + r.lane[i] * (TL_LANE + 2)) + "px"; box.appendChild(d);
  };
  for (const r of rows) r.items.forEach((it, i) => {
    const d = document.createElement("div");
    if (r.key === "cap") {
      const g = it.g;
      d.className = "tlb cap" + ((g.tr || "").trim() ? "" : " ghost") + (g.eng === "MyMemory" ? " weak" : "") + (g.merging ? " merge" : "") + (g === S.openSeg ? " sel" : "");
      d.dataset.i = S.segs.indexOf(g); d.title = g.tr || g.src || "";
      const lab = document.createElement("span"); lab.className = "tlbl"; lab.textContent = g.tr || g.src || ""; d.appendChild(lab);
    } else if (r.key === "cov") {
      d.className = "tlb cov" + (S.lastPick === "cover" && S.sel === it.c.id ? " sel" : ""); d.dataset.cov = it.c.id; d.title = t("tabCovers");
    } else if (r.key === "fx") {
      d.className = "tlb fx" + (it.fixed ? " fixed" : "") + (S.lastPick === "fx" && S.selFx === it.k ? " sel" : ""); d.dataset.fx = it.k;
      const nm = M_fxtrack.name(it.k); d.title = nm + (it.fixed ? "  " + t("fxFixedTip") : "");
      const lab = document.createElement("span"); lab.className = "tlbl"; lab.textContent = nm; d.appendChild(lab);
    } else {
      const l = it.l; d.className = "tlb txt" + (l.kind !== "text" ? " el" : "") + (S.lastPick === "text" && S.selText === l.id ? " sel" : ""); d.dataset.tx = l.id;
      d.title = l.kind === "text" ? l.text : t(l.kind === "image" ? "elImage" : "el_" + l.st);
      const lab = document.createElement("span"); lab.className = "tlbl"; lab.textContent = d.title; d.appendChild(lab);
    }
    if (!(r.key === "fx" && it.fixed)) edges(d);
    put(d, it, r, i);
  });
  renderRuler(); renderTrim(); renderSelChip();
}
function dragCaption(e, blk) {
  const tl = $("#tl"), g = S.segs[+blk.dataset.i]; if (!g) return false;
  const h = e.target.dataset && e.target.dataset.h, r0 = tl.getBoundingClientRect(), D = S.video.dur;
  const x0 = e.clientX, s0 = num(g.s), e0 = num(g.e); let moved = false, covered = [];
  const orig = S.segs.filter(x => x !== g).map(x => ({ o: x, s: num(x.s), e: num(x.e) }));
  const at = ev => (ev.clientX - r0.left) / r0.width * D;
  // with the magnet on, edges stick to the playhead (where it was when the drag began), the other blocks and the trim edges
  const tol = 8 / Math.max(r0.width, 1) * D, ph0 = ct();
  const pts = SET.snap === false ? [] : [ph0, ...orig.flatMap(r => [r.s, r.e]), ...(S.trim ? [S.trim.a, S.trim.b] : [])];
  const stick = v => { let best = v, d = tol; for (const p of pts) { const k = Math.abs(p - v); if (k < d) { d = k; best = p; } } return best; };
  const restore = () => { g.s = s0; g.e = e0; orig.forEach(r => { r.o.s = r.s; r.o.e = r.e; delete r.o.merging; }); covered = []; };
  const move = ev => {
    if (!moved && Math.abs(ev.clientX - x0) < 4) return;
    moved = true;
    const dt = (ev.clientX - x0) / r0.width * D;
    restore();
    if (h) {
      // an edge may go over the neighbours: they are cut back, and a neighbour that is covered completely joins this caption when the mouse is let go
      Cap.moveEdge(g, h, stick(h === "s" ? s0 + dt : e0 + dt), D);
      for (const p of Cap.coverPlan(g, h, orig)) { if (p.cover) { p.o.merging = true; covered.push(p.o); } else { p.o.s = p.s; p.o.e = p.e; } }
      seek(num(g[h]));
    } else {
      // the whole caption pushes the neighbours in its way (they keep their length), as in other video editors
      let a = s0 + dt; const sa = stick(a), se = stick(a + e0 - s0);
      if (sa !== a) a = sa; else if (se !== a + e0 - s0) a = se - (e0 - s0);
      const pm = Cap.pushMove({ s: s0, e: e0 }, a, orig.map(r => ({ s: r.s, e: r.e })), D);
      for (const m of pm.moves) { orig[m.i].o.s = m.s; orig[m.i].o.e = m.e; }
      g.s = pm.a; g.e = +(pm.a + e0 - s0).toFixed(3); seek(pm.a);
    }
    changed();
  };
  trackPointer(move, ev => {
    if (!moved) { seek(clamp(at({ clientX: x0 }), 0, D)); switchTab("lines"); openRow(g, true); S.openSeg = g; renderTimeline(); return; }
    if (ev && ev.key === "Escape") { restore(); renderRows(); changed(); return; }           // Escape takes the drag back
    orig.forEach(r => delete r.o.merging);
    if (covered.length) {
      Cap.mergeCovered(g, covered, h);
      S.segs = S.segs.filter(x => !covered.includes(x));
      if (covered.includes(S.openSeg)) S.openSeg = g;
      toast(L("Spojeno s " + covered.length + " " + (covered.length === 1 ? "titlom" : "titla") + ", tekst je sačuvan. Ctrl+Z poništava.", "Merged with " + covered.length + " caption" + (covered.length === 1 ? "" : "s") + ", the text is kept. Ctrl+Z undoes it."), 6000);
    }
    const before = S.segs.slice(); S.segs.sort((a, b) => num(a.s) - num(b.s));
    if (covered.length || S.segs.some((x, i) => x !== before[i])) renderRows();
    changed(); snap();
  });
  return true;
}
// The picture or the sound row: drag an edge to shorten it inside the clip, drag the middle to move it; a double click makes it whole again.
function dragAv(e, blk) {
  const k = blk.dataset.av, D = S.video.dur, h = e.target.dataset && e.target.dataset.h, r0 = $("#tl").getBoundingClientRect(), x0 = e.clientX;
  const fade = e.target.dataset && e.target.dataset.fade;
  if (fade) {           // a fade handle: how many seconds the sound needs to come in (or go out)
    const f0 = S.av[fade], [a1, b1] = S.av.aud || [S.trim.a, S.trim.b], maxF = Math.min(5, (b1 - a1) / 2);
    trackPointer(ev => {
      const dt = (ev.clientX - x0) / r0.width * D * (fade === "fin" ? 1 : -1);
      S.av = AF.cleanAv({ ...S.av, [fade]: Math.round(clamp(f0 + dt, 0, maxF) * 10) / 10 });
      renderTimeline(); renderAudioPanel(); toast(t(fade === "fin" ? "auFin" : "auFout") + ": " + S.av[fade].toFixed(1) + " s", 1500, "fade");
    }, () => { changed(); snap(); });
    return true;
  }
  const A = S.trim.a, B = S.trim.b, [s0, e0] = S.av[k] || [A, B], sh0 = S.av.shift || 0;
  let moved = false;
  const set = (a, b) => {
    a = Math.round(a * 10) / 10; b = Math.round(b * 10) / 10;
    S.av = { ...S.av, [k]: a <= A + 0.05 && b >= B - 0.05 ? null : [a, b] };
    renderTimeline(); pvDirty = true;
  };
  const move = ev => {
    if (!moved && Math.abs(ev.clientX - x0) < 4) return;
    moved = true;
    const dt = (ev.clientX - x0) / r0.width * D, MIN = 0.3;
    if (h === "s") set(clamp(s0 + dt, A, e0 - MIN), e0);
    else if (h === "e") set(s0, clamp(e0 + dt, s0 + MIN, B));
    else if (k === "aud") {
      // the whole sound block moves: its content moves in time and its place on the timeline with it (cut at the clip ends)
      const sh = Math.round(clamp(sh0 + dt, -30, 30) * 100) / 100, d = sh - sh0, a = clamp(s0 + d, A, B - 0.3), b = clamp(e0 + d, a + 0.3, B);
      S.av = { ...S.av, shift: sh, aud: a <= A + 0.05 && b >= B - 0.05 ? null : [Math.round(a * 10) / 10, Math.round(b * 10) / 10] }; renderTimeline(); drawAudWave(); toast(t("audShift", (S.av.shift > 0 ? "+" : "") + S.av.shift.toFixed(2)), 1500, "shift"); }
    else { const len = e0 - s0, a = clamp(s0 + dt, A, B - len); set(a, a + len); }
    if (h || k !== "aud") seek(h === "e" ? (S.av[k] || [A, B])[1] - 0.05 : (S.av[k] || [A, B])[0]);
  };
  trackPointer(move, () => {
    if (!moved) {
      // two clicks in a row on the same row: it becomes whole again (and the sound goes back to its place)
      const now = performance.now();
      if (dragAv.last && dragAv.last.k === k && now - dragAv.last.at < 400) { dragAv.last = null; S.av = { ...S.av, [k]: null, ...(k === "aud" ? { shift: 0 } : {}) }; renderTimeline(); pvDirty = true; changed(); snap(); renderAudioPanel(); return; }
      dragAv.last = { k, at: now };
      switchTab(k === "aud" ? "audio" : "frame"); seek(clamp((x0 - r0.left) / r0.width, 0, 1) * D); return;
    }
    changed(); snap(); renderAudioPanel();
  });
  return true;
}
$("#tlBlocks").addEventListener("dblclick", e => { const b = e.target.closest(".tlb[data-av]"); if (!b) return; S.av = { ...S.av, [b.dataset.av]: null, ...(b.dataset.av === "aud" ? { shift: 0 } : {}) }; renderTimeline(); pvDirty = true; changed(); snap(); });
// A cover-up or a title on the timeline: drag the block to move it in time, drag an edge to change its start or end (a click selects it).
function dragSpan(e, blk) {
  const D = S.video.dur, isCov = !!blk.dataset.cov, id = blk.dataset.cov || blk.dataset.tx;
  const obj = isCov ? S.covers.find(c => c.id === id) : S.scene.texts.find(l => l.id === id); if (!obj) return false;
  const h = e.target.dataset && e.target.dataset.h, r0 = $("#tl").getBoundingClientRect(), x0 = e.clientX;
  const s0 = isCov ? (obj.whole ? 0 : num(obj.from)) : (obj.from == null ? 0 : obj.from), e0 = isCov ? (obj.whole ? D : num(obj.to)) : (obj.to == null ? D : Math.min(obj.to, D));
  let moved = false, cur = [s0, e0];
  const set = (a, b) => {
    a = Math.round(a * 10) / 10; b = Math.round(b * 10) / 10; cur = [a, b];
    if (isCov) { obj.whole = false; obj.from = a; obj.to = b; renderTimeline(); renderCoverPanel(); lastCv = ""; if (obj.hold) { S.cues = buildCues(false); lastKey = "\u0000"; noAnim = true; } }
    else editText(id, l => { l.from = a <= 0 ? null : a; l.to = b >= D ? null : b; }, true);
  };
  const move = ev => {
    if (!moved && Math.abs(ev.clientX - x0) < 4) return;
    moved = true;
    const dt = (ev.clientX - x0) / r0.width * D, MIN = 0.3;
    if (h === "s") set(clamp(s0 + dt, 0, e0 - MIN), e0);
    else if (h === "e") set(s0, clamp(e0 + dt, s0 + MIN, D));
    else { const len = e0 - s0, a = clamp(s0 + dt, 0, D - len); set(a, a + len); }
    seek(h === "e" ? cur[1] : cur[0]);
    changed();
  };
  trackPointer(move, () => {
    if (!moved) { seek(clamp((x0 - r0.left) / r0.width, 0, 1) * D); return; }
    snap();
  });
  return true;
}
$("#tl").addEventListener("pointerdown", e => {
  if (!S.video) return; e.preventDefault();
  const tl = $("#tl");
  if (e.target.id === "hIn" || e.target.id === "hOut") { dragTrim(e.target.id === "hIn" ? "in" : "out"); return; }
  const blk = e.target.closest && e.target.closest(".tlb.cap");
  if (blk && !S.busy && dragCaption(e, blk)) return;
  if (e.target.closest && e.target.closest("#cutSel")) return;
  // the Video row (the waveform): a drag marks a part to cut out
  const wr = $("#wave").getBoundingClientRect();
  if (!S.busy && e.clientY >= wr.top && e.clientY <= wr.bottom && !e.target.closest(".tlb")) {
    if (S.cutMode) { dragCutSel(e); return; }
    scrubWave(e); return;
  }
  const go = ev => { const r = tl.getBoundingClientRect(); seek(clamp((ev.clientX - r.left) / r.width, 0, 1) * S.video.dur); };
  const avb = e.target.closest && e.target.closest(".tlb[data-av]");
  if (avb && !S.busy && dragAv(e, avb)) return;
  const fxb = e.target.closest && e.target.closest(".tlb.fx");
  if (fxb && !S.busy && M_fxtrack.drag(e, fxb)) { renderTimeline(); return; }
  const span = e.target.closest && e.target.closest(".tlb.cov, .tlb.txt");
  if (span && !S.busy) {
    if (span.dataset.cov) { S.sel = span.dataset.cov; if (S.tab !== "hide") switchTab("hide"); renderCoverPanel(); lastCv = ""; }
    if (span.dataset.tx) { S.selText = span.dataset.tx; switchTab("text"); }
    renderTimeline();
    if (dragSpan(e, span)) return;
  }
  go(e);
  trackPointer(go);
});

/* ---------- cutting parts out of the video (the rules are in features/cuts.js) ----------
   Drag across the Video row to mark a part, then cut it with the button that appears (or Delete). A cut part is striped red on the
   timeline, it is skipped while playing and it is left out of the export and the SRT. Its × puts it back. */
function renderCuts() {
  const box = $("#cutsLayer"); if (!box || !S.video) return; box.innerHTML = "";
  const D = S.video.dur;
  (S.cuts || []).forEach((c, i) => {
    const d = document.createElement("div"); d.className = "cutsh"; d.style.left = c.a / D * 100 + "%"; d.style.width = (c.b - c.a) / D * 100 + "%";
    const b = document.createElement("button"); b.className = "cutx"; b.dataset.i = i; b.title = t("cutRestore"); b.setAttribute("aria-label", t("cutRestore")); b.innerHTML = icon("reset", 12);
    d.appendChild(b); box.appendChild(d);
  });
  const sel = S.cutSel, sd = $("#cutSel");
  sd.hidden = !sel;
  if (sel) { sd.style.left = sel.a / D * 100 + "%"; sd.style.width = (sel.b - sel.a) / D * 100 + "%"; $("#cutSelLen").textContent = fmtDur(sel.b - sel.a); }
}
function cutSelection() {
  if (!S.cutSel || !S.video) return;
  S.cuts = X.cleanCuts([...(S.cuts || []), S.cutSel], S.video.dur); S.cutSel = null;
  renderTrim(); changed(); snap(); toast(t("cutDone"), 3000);
}
$("#cutGo").onclick = e => { e.stopPropagation(); cutSelection(); };
$("#cutCancel").onclick = e => { e.stopPropagation(); S.cutSel = null; renderCuts(); };
$("#cutsLayer").addEventListener("pointerdown", e => {
  const b = e.target.closest(".cutx"); if (!b) return;
  e.stopPropagation(); e.preventDefault();
  S.cuts = S.cuts.filter((_, i) => i !== +b.dataset.i); renderTrim(); changed(); snap();
});
// a drag along the Video row marks a part; a plain click there still moves the playhead
// without the scissors a drag on the recording row only moves the playhead (nothing can be removed by accident)
function scrubWave(e) {
  const tl = $("#tl"), at = ev => clamp((ev.clientX - tl.getBoundingClientRect().left) / tl.getBoundingClientRect().width, 0, 1) * S.video.dur;
  seek(at(e)); trackPointer(ev => seek(at(ev)), () => {});
}
function setCutMode(on) {
  S.cutMode = !!on; $("#tlCut").classList.toggle("on", S.cutMode); $("#tl").classList.toggle("cutmode", S.cutMode);
  if (!S.cutMode && S.cutSel) { S.cutSel = null; renderCuts(); }
  if (S.cutMode) toast(t("cutModeOn"), 4000, "cutmode");
}
function dragCutSel(e) {
  const tl = $("#tl"), r0 = tl.getBoundingClientRect(), D = S.video.dur, x0 = e.clientX;
  const at = ev => clamp((ev.clientX - tl.getBoundingClientRect().left) / tl.getBoundingClientRect().width, 0, 1) * D;
  const t0 = at(e); let moved = false;
  trackPointer(ev => {
    if (!moved && Math.abs(ev.clientX - x0) < 5) return;
    moved = true; const t1 = at(ev);
    S.cutSel = { a: Math.min(t0, t1), b: Math.max(t0, t1) }; seek(t1); renderCuts();
  }, ev => {
    if (!moved) { seek(t0); return; }
    if (S.cutSel && S.cutSel.b - S.cutSel.a < X.MIN_CUT) S.cutSel = null;
    renderCuts();
  });
  return true;
}

/* ---------- waveform on the timeline (drawn once the sound is decoded; never blocks anything) ---------- */
const WAVE_MAX_BYTES = 2.5e9; // the piece-by-piece reader handles long recordings; the recognition reads the same sound
let waveTimer = 0;
function drawWave() {
  const cv = $("#wave"); if (!cv) return;
  const w = Math.max(1, Math.min(16000, Math.round(cv.clientWidth))), h = Math.max(1, Math.round(cv.clientHeight));
  if (cv.width !== w) cv.width = w; if (cv.height !== h) cv.height = h;
  const x = cv.getContext("2d"); x.clearRect(0, 0, w, h);
  if (!S.video || !S.audio16 || S.audioFor !== S.url) return;
  const pk = peaks(S.audio16, 16000, S.video.off, S.video.dur, w);
  x.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--mu").trim() || "#8a8fa8"; x.globalAlpha = 0.55;
  for (let i = 0; i < w; i++) { const v = Math.max(1, pk[i] * (h - 2)); x.fillRect(i, (h - v) / 2, 1, v); }
  x.globalAlpha = 1;
  drawAudWave();
}
// The picture row shows small frames of the video (made once per clip from a hidden copy of the video), the sound row the sound wave.
const FILM = { key: "", busy: false, frames: [] };
async function buildFilm() {
  if (!S.video || !S.url || FILM.busy) return;
  const key = S.url + ":" + S.video.off + ":" + S.video.dur;
  if (FILM.key === key) { drawFilm(); return; }
  FILM.busy = true; FILM.key = key; FILM.frames = [];
  const v = document.createElement("video"); v.muted = true; v.preload = "auto"; v.src = S.url; v.playsInline = true;
  try {
    await new Promise((ok, bad) => { v.onloadeddata = ok; v.onerror = bad; setTimeout(ok, 6000); });
    const N = 14, w = 64, h = Math.round(w * (S.video.h || 9) / (S.video.w || 16));
    for (let i = 0; i < N && FILM.key === key; i++) {
      await new Promise(ok => { v.onseeked = ok; v.currentTime = S.video.off + (i + 0.5) * S.video.dur / N; setTimeout(ok, 2500); });
      const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").drawImage(v, 0, 0, w, h); FILM.frames.push(c);
      drawFilm();
    }
  } catch (e) { /* no frames: the row stays plain */ }
  finally { FILM.busy = false; v.removeAttribute("src"); v.load(); }
}
function drawFilm() {
  const cv = $("#tlFilm"); if (!cv) return;
  const w = Math.max(1, Math.min(16000, Math.round(cv.clientWidth))), h = Math.max(1, Math.round(cv.clientHeight));
  if (cv.width !== w) cv.width = w; if (cv.height !== h) cv.height = h;
  const x = cv.getContext("2d"); x.clearRect(0, 0, w, h);
  if (!FILM.frames.length) return;
  const fw = FILM.frames[0].width * h / FILM.frames[0].height, n = Math.ceil(w / fw);
  for (let i = 0; i < n; i++) { const f = FILM.frames[Math.min(FILM.frames.length - 1, Math.floor((i + 0.5) * fw / w * 14))]; if (f) x.drawImage(f, i * fw, 0, fw, h); }
}
function drawAudWave() {
  const cv = $("#tlAudWave"); if (!cv) return;
  const w = Math.max(1, Math.min(16000, Math.round(cv.clientWidth))), h = Math.max(1, Math.round(cv.clientHeight));
  if (cv.width !== w) cv.width = w; if (cv.height !== h) cv.height = h;
  const x = cv.getContext("2d"); x.clearRect(0, 0, w, h);
  if (!S.video || !S.audio16 || S.audioFor !== S.url) return;
  const pk = peaks(S.audio16, 16000, S.video.off - ((S.av && S.av.shift) || 0), S.video.dur, w);
  x.fillStyle = "#6ee7b7"; x.globalAlpha = 0.9;
  for (let i = 0; i < w; i++) { const v = Math.max(1, pk[i] * (h - 4)); x.fillRect(i, h - 2 - v, 1, v); }
}
function ensureWave() {
  clearTimeout(waveTimer);
  if (!S.video || !S.file) return;
  if (S.audio16 && S.audioFor === S.url) { drawWave(); return; }
  if (S.file.size > WAVE_MAX_BYTES) return;
  // a little later, so that the recognition (which also needs the sound) starts the one decoding itself
  waveTimer = setTimeout(async () => {
    try { await getAudio(); drawWave(); } catch (e) { /* no waveform, the rest still works */ }
  }, 1200);
}
new ResizeObserver(() => { drawWave(); drawFilm(); renderRuler(); }).observe($("#tl"));

/* ---------- live caption preview (HTML, mirrors the export) ---------- */
function ring(px, color) {
  const out = [], n = 16;
  for (let i = 0; i < n; i++) { const a = i * 2 * Math.PI / n; out.push((Math.cos(a) * px).toFixed(2) + "px " + (Math.sin(a) * px).toFixed(2) + "px 0 " + color); }
  return out;
}
function playAnim(el, kind, H) {
  if (!el.animate) return;
  if (kind === "fade") el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
  else if (kind === "karaoke") el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 80 });
  else if (kind === "pop") el.animate([{ transform: "scale(.75)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { duration: 160, easing: "ease-out" });
  else if (kind === "bounce") el.animate([{ transform: "scale(.7)", opacity: 0 }, { transform: "scale(1.15)", opacity: 1, offset: 0.55 }, { transform: "scale(1)", opacity: 1 }], { duration: 250, easing: "ease-out" });
  else if (kind === "zoom") el.animate([{ transform: "scale(1.4)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { duration: 220, easing: "ease-out" });
  else if (kind === "slide") el.animate([{ transform: "translateY(" + (H * 0.025) + "px)", opacity: 0 }, { transform: "translateY(0)", opacity: 1 }], { duration: 180, easing: "ease-out" });
  else if (kind === "down") el.animate([{ transform: "translateY(" + (-H * 0.025) + "px)", opacity: 0 }, { transform: "translateY(0)", opacity: 1 }], { duration: 180, easing: "ease-out" });
  else if (kind === "slam") el.animate([{ transform: "scale(2.2)", opacity: 0 }, { transform: "scale(.92)", opacity: 1, offset: 0.57 }, { transform: "scale(1)", opacity: 1 }], { duration: 280, easing: "ease-out" });
  else if (kind === "shake") el.animate([0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => ({ transform: "translateX(" + (i === 8 ? 0 : (i % 2 ? -1 : 1) * H * 0.008 * (1 - i / 8)) + "px)" })), { duration: 450 });
  else if (kind === "rise") el.animate([{ transform: "translateY(" + (H * 0.06) + "px)", opacity: 0 }, { transform: "translateY(-" + (H * 0.006) + "px)", opacity: 1, offset: 0.7 }, { transform: "translateY(0)", opacity: 1 }], { duration: 320, easing: "ease-out" });
}
let typer = null;
function showCue(cue, animate) {
  const wrap = $("#subWrap"), sub = $("#sub"), H = stage.clientHeight, W = stage.clientWidth;
  const st = cue && cue.own ? { ...S.style, ...cue.own, ...(cue.own.box ? { boxOpacity: S.style.boxOpacity || 0.85 } : {}) } : S.style;
  kara = [];
  let c = cue;
  if (!c && S.tab === "look" && S.video) c = { lines: t("sampleCap").split("\n"), raise: 0 };
  if (!c || H < 10) { wrap.style.display = "none"; return; }
  wrap.style.display = "flex";
  const fs = H * num(st.size, 3.4) / 100, k = H / 1920;
  sub.style.fontFamily = '"' + st.font + '", "Segoe UI", sans-serif';
  sub.style.fontSize = (fs / cr(st.font)) + "px";
  sub.style.lineHeight = fs + "px";
  sub.style.color = st.textColor;
  sub.style.fontStyle = c.ghost ? "italic" : "normal";
  const sh = [], o = num(st.outline) * k;
  if (o > 0) sh.push(...ring(Math.max(o, 0.6), st.outlineColor));
  if (num(st.shadow) > 0) { const d = num(st.shadow) * k; sh.push(d + "px " + d + "px 0 rgba(0,0,0,.6)"); }
  sub.style.textShadow = sh.join(",") || "none";
  if (st.box) {
    sub.style.background = rgba(st.boxColor, st.boxOpacity);
    sub.style.padding = (PADY * fs) + "px " + (PADX * fs) + "px";
    sub.style.borderRadius = (RAD * fs) + "px";
  } else { sub.style.background = "transparent"; sub.style.padding = "0"; sub.style.borderRadius = "0"; }
  // the same zone as in the export: the text block is centred in it, both ways
  const z = captionZone(W, H, capStyle(), anchorObj());
  wrap.style.left = z.cx + "px"; wrap.style.right = "auto"; wrap.style.width = "max-content"; wrap.style.bottom = "auto";
  wrap.style.top = (z.cy - num(c.raise) / 100 * H) + "px";
  wrap.style.transform = "translate(-50%,-50%)";
  sub.innerHTML = "";
  if (WORD_ANIMS.includes(st.anim)) {
    const flat = c.lines.join(" ").split(/\s+/).filter(Boolean);
    const wts = flat.map(w => w.length + 1), tot = wts.reduce((x, y) => x + y, 0) || 1;
    let acc = 0, n = 0;
    c.lines.forEach(ln => {
      const d = document.createElement("div"), ws = ln.split(/\s+/).filter(Boolean);
      ws.forEach((w, j) => {
        const sp = document.createElement("span"); sp.textContent = w; sp.style.color = st.textColor;
        d.appendChild(sp); if (j < ws.length - 1) d.appendChild(document.createTextNode(" "));
        kara.push({ el: sp, start: acc / tot, at: c.wt && c.wt.length === flat.length ? c.wt[n] : null, on: null }); acc += wts[n++];
      });
      sub.appendChild(d);
    });
  } else if (st.anim === "type") {
    // every letter is its own span, hidden until its time comes (the tick shows them); the lines keep their width while typing
    typer = { cue: c, spans: [] };
    c.lines.forEach((ln, i) => {
      const d = document.createElement("div");
      for (const ch of ln) { const sp = document.createElement("span"); sp.textContent = ch; sp.style.visibility = "hidden"; d.appendChild(sp); typer.spans.push(sp); }
      if (i < c.lines.length - 1) typer.spans.push(null);   // the space between lines counts as one letter
      sub.appendChild(d);
    });
  } else {
    c.lines.forEach(ln => { const d = document.createElement("div"); d.textContent = ln; sub.appendChild(d); });
  }
  if (st.anim !== "type") typer = null;
  const kind = (st.box && (st.anim === "slide" || st.anim === "down")) ? "fade" : st.anim === "type" ? "fade" : st.anim;
  if (animate) playAnim(sub, kind, H);
}
// The captions on the picture work like any object in an editor: drag the text to move it (sideways and up or down, with a guide at
// the middle), drag a corner to make the letters larger or smaller, double-click to put them back in the middle.
const SIZE_MIN = 1.2, SIZE_MAX = 14;
function capDefaultCx(W, H) { return captionZone(W, H, { ...capStyle(), x: undefined }, null).cx; }
function capMoveTo(W, H, cx, bottom) {
  // the captions stick to the middle of the picture, both ways, and a pink line shows it (as in other video editors)
  const st = S.style, [lo, hi] = captionXRange(capStyle()), def = capDefaultCx(W, H), tol = 8;
  let x = clamp(cx / W, lo, hi);
  const midX = Math.abs(x * W - W / 2) <= tol;
  if (midX) { if (Math.abs(def - W / 2) < 1) delete st.x; else st.x = 0.5; x = 0.5; }
  else st.x = Math.round(x * 1000) / 1000;
  const zh = captionZone(W, H, capStyle(), null).h, midB = (H / 2 - zh / 2) / H * 100;
  const midY = Math.abs((bottom - midB) / 100 * H) <= tol;
  st.bottom = midY ? Math.round(midB * 10) / 10 : Math.round(clamp(bottom, 2, 70)); st.yFree = true;
  $("#subGuide").hidden = !midX; $("#subGuide").style.left = (W / 2) + "px";
  $("#subGuideH").hidden = !midY; $("#subGuideH").style.top = (H / 2) + "px";
  syncLook(); lastKey = "\u0000"; noAnim = true;
}
function capReset() {
  delete S.style.x; delete S.style.yFree; S.style.bottom = BASE.bottom;
  syncLook(); lastKey = "\u0000"; noAnim = true; changed(); snap();
}
$("#subWrap").addEventListener("pointerdown", e => {
  const corner = e.target.dataset && e.target.dataset.c;
  if (!corner && !e.target.closest("#sub")) return;
  e.preventDefault();
  if (anchorCover()) { toast(t("capsInCover")); return; }
  const wrap = $("#subWrap"), sub = $("#sub"), st = S.style, W = stage.clientWidth, H = stage.clientHeight;
  const x0 = e.clientX, y0 = e.clientY; let moved = false;
  // the drag starts from where the caption really is (above the app zone it may sit higher than its stored distance)
  const z0 = captionZone(W, H, capStyle(), null), b0 = (H - (z0.cy + z0.h / 2)) / H * 100, size0 = num(st.size, 3.4);
  const r = sub.getBoundingClientRect();
  const ccx = r.left + r.width / 2, ccy = r.top + r.height / 2, d0 = Math.max(8, Math.hypot(x0 - ccx, y0 - ccy));
  const half0 = Math.max(10, Math.abs(x0 - ccx)), chars0 = num(st.chars, 26), cy0 = z0.cy;
  wrap.classList.add("drag", "sel");
  const move = ev => {
    if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
    moved = true;
    if (corner === "e" || corner === "w") {
      // a side handle: wider or narrower lines (more or fewer letters per line), the letters keep their size
      st.chars = clamp(Math.round(chars0 * Math.abs(ev.clientX - ccx) / half0), 8, 60); syncLook(); lastKey = "\u0000"; noAnim = true;
    } else if (corner) {
      // a corner: larger or smaller letters; the middle of the caption stays where it is
      st.size = clamp(Math.round(size0 * Math.hypot(ev.clientX - ccx, ev.clientY - ccy) / d0 * 10) / 10, SIZE_MIN, SIZE_MAX);
      const z1 = captionZone(W, H, capStyle(), null);
      st.bottom = Math.round(clamp((H - (cy0 + z1.h / 2)) / H * 100, 0, 90) * 10) / 10; st.yFree = true;
      syncLook(); lastKey = "\u0000"; noAnim = true;
    }
    else capMoveTo(W, H, z0.cx + (ev.clientX - x0), b0 - (ev.clientY - y0) / H * 100);
  };
  trackPointer(move, () => {
    wrap.classList.remove("drag"); $("#subGuide").hidden = true; $("#subGuideH").hidden = true;
    if (moved) { changed(); snap(); }
  });
});
$("#sub").addEventListener("dblclick", () => { if (!anchorCover()) capReset(); });
document.addEventListener("pointerdown", e => { if (!e.target.closest("#subWrap")) $("#subWrap").classList.remove("sel"); }, true);
$("#btnCapCenter").onclick = capReset;

/* ---------- cover-ups ---------- */
function renderCovers() {
  const box = $("#covers"); box.innerHTML = "";
  if (!S.video) return;
  const tm = ct(), H = stage.clientHeight, editing = S.tab === "hide";
  S.covers.forEach(c => {
    const vis = coverVisible(c, tm);
    if (!vis && !editing) return;
    const d = document.createElement("div");
    d.className = "cv" + (vis ? "" : " ghostcv") + (c.id === S.sel && editing ? " sel" : "");
    d.dataset.id = c.id;
    d.style.left = c.x * 100 + "%"; d.style.top = c.y * 100 + "%"; d.style.width = c.w * 100 + "%"; d.style.height = c.h * 100 + "%";
    if (vis && !sceneActive()) {            // with a scene the canvas draws the cover-ups itself, the boxes here are only handles
      if (c.type === "solid") d.style.background = rgba(c.color, c.opacity);
      else if (c.type === "blur") {
        const sig = clamp(Math.min(c.w * S.video.w, c.h * S.video.h) / 6, 3, 40) * (H / S.video.h);
        d.style.backdropFilter = "blur(" + sig + "px)"; d.style.webkitBackdropFilter = "blur(" + sig + "px)";
      } else if (c.type === "image" && c.img && S.imgData[c.img]) { d.style.backgroundImage = "url(" + S.imgData[c.img] + ")"; d.style.backgroundSize = "100% 100%"; }
    }
    if (c.id === S.sel && editing) ["nw", "ne", "se", "sw"].forEach(k => { const hd = document.createElement("div"); hd.className = "hd"; hd.dataset.c = k; d.appendChild(hd); });
    box.appendChild(d);
  });
}
$("#covers").addEventListener("pointerdown", e => {
  const el = e.target.closest(".cv"); if (!el) return;
  e.preventDefault(); e.stopPropagation();
  const c = S.covers.find(x => x.id === el.dataset.id); if (!c) return;
  S.sel = c.id;
  const r = $("#covers").getBoundingClientRect(), corner = e.target.classList.contains("hd") ? (e.target.dataset.c || "se") : "";
  const sx = e.clientX, sy = e.clientY, o = { x: c.x, y: c.y, w: c.w, h: c.h };
  const move = ev => {
    const dx = (ev.clientX - sx) / r.width, dy = (ev.clientY - sy) / r.height;
    if (!corner) { c.x = clamp(o.x + dx, 0, 1 - c.w); c.y = clamp(o.y + dy, 0, 1 - c.h); }
    else {   // any of the four corners: the opposite corner stays where it is
      let x1 = o.x, y1 = o.y, x2 = o.x + o.w, y2 = o.y + o.h;
      if (corner.includes("w")) x1 = clamp(o.x + dx, 0, x2 - 0.02); else x2 = clamp(o.x + o.w + dx, x1 + 0.02, 1);
      if (corner.includes("n")) y1 = clamp(o.y + dy, 0, y2 - 0.02); else y2 = clamp(o.y + o.h + dy, y1 + 0.02, 1);
      c.x = x1; c.y = y1; c.w = x2 - x1; c.h = y2 - y1;
    }
    renderCovers();
    if (c.hold) { S.cues = buildCues(false); lastKey = "\u0000"; noAnim = true; }
  };
  const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); renderCoverPanel(); changed(); };
  window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  renderCoverPanel(); renderCovers();
});
$("#cap").addEventListener("pointerdown", e => {
  if (S.tab !== "hide") return;
  e.preventDefault();
  const r = $("#covers").getBoundingClientRect(), lr = layer.getBoundingClientRect();
  const p = ev => [clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1)];
  const [x0, y0] = p(e), box = $("#drawBox"); box.hidden = false;
  // the dashed rectangle is shown in stage coordinates, the new cover-up is stored in fractions of the video
  const upd = ev => { const [x1, y1] = p(ev), px = f => (r.left - lr.left + f * r.width) / lr.width * 100, py = f => (r.top - lr.top + f * r.height) / lr.height * 100;
    box.style.left = px(Math.min(x0, x1)) + "%"; box.style.top = py(Math.min(y0, y1)) + "%"; box.style.width = Math.abs(x1 - x0) * r.width / lr.width * 100 + "%"; box.style.height = Math.abs(y1 - y0) * r.height / lr.height * 100 + "%"; };
  upd(e);
  const up = ev => {
    window.removeEventListener("pointermove", upd); window.removeEventListener("pointerup", up);
    box.hidden = true; const [x1, y1] = p(ev), w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
    if (w > 0.015 && h > 0.015) addCover(Math.min(x0, x1), Math.min(y0, y1), w, h);
  };
  window.addEventListener("pointermove", upd); window.addEventListener("pointerup", up);
});
function addCover(x, y, w, h) {
  const c = { id: uid(), type: S.newType, x, y, w, h, color: S.newColor, opacity: 1, whole: true, hold: false, from: 0, to: +S.video.dur.toFixed(1), img: "" };
  S.covers.push(c); S.sel = c.id; renderCoverPanel(); renderCovers(); changed();
  if (c.type === "image") pickImage(c);
}
function pickImage(c) { S.imgFor = c.id; $("#imgInput").click(); }
$("#imgInput").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  const forBg = S.imgFor === "bg";
  const c = forBg ? null : S.covers.find(x => x.id === S.imgFor); if (!c && !forBg) return;
  try {
    const bmp = await createImageBitmap(f);
    const sc = Math.min(1, (forBg ? 1920 : 1000) / Math.max(bmp.width, bmp.height));
    const cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(bmp.width * sc)); cv.height = Math.max(1, Math.round(bmp.height * sc));
    cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
    const id = uid();
    if (forBg) {
      // a full-bleed background does not need transparency: JPEG keeps the saved project small
      loadImg(id, cv.toDataURL("image/jpeg", 0.85));
      S.scene = { ...S.scene, bg: { ...S.scene.bg, type: "image", img: id } };
      renderFramePanel(); sceneChanged(); snap();
      return;
    }
    loadImg(id, cv.toDataURL(/png|gif|webp/.test(f.type) ? "image/png" : "image/jpeg", 0.88));
    c.img = id; renderCoverPanel(); renderCovers(); changed();
  } catch (err) { toast(t(forBg ? "bgFail" : "imgFail")); }
};
function deleteCover(id) { S.covers = S.covers.filter(c => c.id !== id); if (S.sel === id) S.sel = null; renderCoverPanel(); renderCovers(); changed(); }
const coverNames = () => ({ solid: t("tSolid"), blur: t("tBlur"), image: t("tImage") });
function renderCoverPanel() {
  const list = $("#cvList"); list.innerHTML = "";
  const names = coverNames();
  S.covers.forEach((c, i) => {
    const b = document.createElement("button"); b.className = "cvitem" + (c.id === S.sel ? " on" : "");
    b.textContent = (i + 1) + ". " + names[c.type] + (c.whole ? " (" + t("wholeShort") + ")" : " (" + num(c.from).toFixed(1) + " s - " + num(c.to).toFixed(1) + " s)") + (c.hold ? " - " + t("holdsCaps") : "");
    b.onclick = () => { S.sel = c.id; renderCoverPanel(); renderCovers(); };
    list.appendChild(b);
  });
  $("#cvEmpty").hidden = S.covers.length > 0;
  const c = S.covers.find(x => x.id === S.sel), p = $("#cvProps"); p.hidden = !c;
  if (!c) return;
  $("#cpType").value = c.type; $("#cpColor").value = c.color; $("#cpOp").value = c.opacity; $("#cpOpV").textContent = Math.round(c.opacity * 100) + "%";
  $("#cpWhole").checked = c.whole; $("#cpHold").checked = !!c.hold; $("#cpFrom").value = c.from; $("#cpTo").value = c.to;
  $("#cpSolid").hidden = c.type !== "solid"; $("#cpImage").hidden = c.type !== "image"; $("#cpTime").hidden = c.whole;
  $("#cpImgName").textContent = c.img ? t("picChosen") : t("picNone");
}
const selCover = () => S.covers.find(x => x.id === S.sel);
function coverEdit(fn) { const c = selCover(); if (!c) return; fn(c); renderCovers(); changed(); }
$("#cpType").onchange = e => { coverEdit(c => { c.type = e.target.value; }); renderCoverPanel(); const c = selCover(); if (c && c.type === "image" && !c.img) pickImage(c); };
$("#cpColor").oninput = e => coverEdit(c => { c.color = e.target.value; });
$("#cpOp").oninput = e => { coverEdit(c => { c.opacity = num(e.target.value, 1); }); $("#cpOpV").textContent = Math.round(num(e.target.value, 1) * 100) + "%"; };
$("#cpWhole").onchange = e => { coverEdit(c => { c.whole = e.target.checked; }); renderCoverPanel(); };
$("#cpHold").onchange = e => { const c = selCover(); if (!c) return; S.covers.forEach(x => { x.hold = false; }); c.hold = e.target.checked; renderCoverPanel(); changed(); };
$("#cpFrom").oninput = e => { coverEdit(c => { c.from = num(e.target.value); }); };
$("#cpTo").oninput = e => { coverEdit(c => { c.to = num(e.target.value); }); };
$("#cpFromNow").onclick = () => { coverEdit(c => { c.from = +ct().toFixed(2); }); renderCoverPanel(); };
$("#cpToNow").onclick = () => { coverEdit(c => { c.to = +ct().toFixed(2); }); renderCoverPanel(); };
$("#cpPick").onclick = () => { const c = selCover(); if (c) pickImage(c); };
$("#cpDel").onclick = () => { if (S.sel) deleteCover(S.sel); };
$("#cvClear").onclick = async () => { if (S.covers.length && await confirmBox(t("removeAllQ"), { danger: true, ok: t("cmDel") })) { S.covers = []; S.sel = null; renderCoverPanel(); renderCovers(); changed(); } };
$("#btnUnlock").onclick = () => { S.covers.forEach(c => { c.hold = false; }); renderCoverPanel(); changed(); };
$$("#typeSeg button").forEach(b => b.onclick = () => { S.newType = b.dataset.type; $$("#typeSeg button").forEach(x => x.classList.toggle("on", x === b)); });
$("#newColor").oninput = e => { S.newColor = e.target.value; };

/* ---------- captions tab ---------- */
const ROW_HTML = () => `
<div class="rsum"><span class="num"></span><span class="rtime"></span><span class="rtxt"></span><span class="rwarn"></span></div>
<div class="redit">
<div class="rtimes">
<div class="tfield"><span class="tl">${t("rowStart")}</span><input class="tin" data-f="s" type="number" step="0.1" min="0"><span class="u">s</span><button class="mini ic" data-a="setstart" title="${t("setStart")}">${icon("in", 14)}</button></div>
<span class="tarrow">→</span>
<div class="tfield"><span class="tl">${t("rowEnd")}</span><input class="tin" data-f="e" type="number" step="0.1" min="0"><span class="u">s</span><button class="mini ic" data-a="setend" title="${t("setEnd")}">${icon("out", 14)}</button></div>
<span class="rdur"></span>
</div>
<div class="racts"><button class="mini" data-a="play">${icon("play", 13)}${t("rowPlay")}</button><button class="mini" data-a="split">${icon("split", 13)}${t("split")}</button><button class="mini" data-a="merge">${icon("mergeN", 13)}${t("merge")}</button><button class="mini" data-a="tr">${icon("globe", 13)}${t("trLine")}</button><label class="raise">${t("moveUp")}<input class="tin" data-f="raise" type="number" step="1"></label><span class="sp"></span><button class="mini bad" data-a="del">${icon("trash", 13)}${t("del")}</button></div>
<details class="rown"><summary>${t("ownT")}</summary><div class="rown-b">
<label class="ro1"><span>${t("ownColor")}</span><input type="color" data-o="textColor"></label>
<label class="ro1"><span>${t("ownSize")}</span><select data-o="size"><option value="">${t("ownSame")}</option><option value="0.8">80%</option><option value="1.2">120%</option><option value="1.5">150%</option><option value="2">200%</option></select></label>
<label class="ro1"><input type="checkbox" data-o="box"><span>${t("ownBox")}</span></label><input type="color" data-o="boxColor" title="${t("ownBoxColor")}">
<button class="mini" data-a="ownReset">${t("ownReset")}</button></div></details>
<div class="flab">${t("shownIn", langName(S.tgtLang))}</div>
<textarea data-f="tr" rows="2" placeholder="${t("tgtPh")}"></textarea>
<div class="flab">${t("heard")}</div>
<textarea data-f="src" class="bs" rows="1" placeholder="${t("srcPh")}"></textarea>
</div>`;
function renderRows() {
  renderLangBar(); renderAi();
  const panel = $("#p-lines"), top = panel.scrollTop, box = $("#rows"); box.innerHTML = "";
  const frag = document.createDocumentFragment(), html = ROW_HTML();
  S.segs.forEach((g, i) => {
    const r = document.createElement("div"); r.className = "row"; r.dataset.i = i; r.innerHTML = html;
    r.querySelector(".num").textContent = "#" + (i + 1);
    r.querySelector("[data-f=s]").value = +num(g.s).toFixed(2); r.querySelector("[data-f=e]").value = +num(g.e).toFixed(2);
    r.querySelector(".rdur").textContent = t("rowDur", (num(g.e) - num(g.s)).toFixed(1).replace(".", ","));
    r.querySelector("[data-f=raise]").value = num(g.raise);
    { const o = g.own || {}, sc = o.size && S.style ? o.size / num(S.style.size, 3.4) : 0;
      r.querySelector("[data-o=textColor]").value = o.textColor || S.style.textColor || "#ffffff";
      r.querySelector("[data-o=size]").value = sc ? String([0.8, 1.2, 1.5, 2].reduce((a, b) => Math.abs(b - sc) < Math.abs(a - sc) ? b : a)) : "";
      r.querySelector("[data-o=box]").checked = !!o.box; r.querySelector("[data-o=boxColor]").value = o.boxColor || "#000000";
      if (g.own) { r.querySelector(".rown").open = true; r.classList.add("own"); } }
    r.querySelector("[data-f=tr]").value = g.tr || ""; r.querySelector("[data-f=src]").value = g.src || "";
    if (g === S.openSeg) r.classList.add("open");
    frag.appendChild(r);
  });
  box.appendChild(frag); panel.scrollTop = top; lastSeg = -2;
  $("#rowsEmpty").hidden = S.segs.length > 0;
  $("#btnRestoreSrc").hidden = !S.segs.some(g => g.orig !== undefined);
  refreshWarn(); refreshFind();
}
/* the one line of every caption: time, text, warnings; also the filter counts */
function refreshWarn() {
  const W = Cap.warnings(S.segs), kids = $("#rows").children; let nw = 0;
  S.segs.forEach((g, i) => {
    const r = kids[i]; if (!r) return;
    const w = W[i]; if (w.length) nw++;
    r.querySelector(".rtime").textContent = fmt(num(g.s)) + " - " + fmt(num(g.e));
    const tx = r.querySelector(".rtxt"), txt = ((g.tr || "").trim() || (g.src || "").trim());
    tx.textContent = txt || t("noText"); tx.style.opacity = txt ? "" : ".5";
    const box = r.querySelector(".rwarn"); box.innerHTML = "";
    w.forEach(k => {
      const c = document.createElement("span"); c.className = "wchip" + (k === "overlap" || k === "empty" ? " bad" : "");
      c.textContent = k === "fast" ? t("wFast", Math.round(Cap.cps(g))) : k === "short" ? t("wShort") : k === "empty" ? t("wEmpty") : t("wOverlap");
      box.appendChild(c);
    });
    r.classList.toggle("hid", !!S.onlyWarn && !w.length && g !== S.openSeg);
    for (const f of ["s", "e"]) { const inp = r.querySelector("[data-f=" + f + "]"); if (inp && document.activeElement !== inp) inp.value = +num(g[f]).toFixed(2); }
  });
  $("#fAll").textContent = t("filterAll", S.segs.length); $("#fWarn").textContent = t("filterWarn", nw);
  $("#fAll").classList.toggle("on", !S.onlyWarn); $("#fWarn").classList.toggle("on", !!S.onlyWarn);
}
function refreshFind() {
  const q = $("#fFind").value, kids = $("#rows").children;
  const n = q ? Cap.countMatches(S.segs, q, ["tr"]) : 0;
  $("#fCount").textContent = q ? t("matches", n) : "";
  const re = q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : null;
  S.segs.forEach((g, i) => { if (kids[i]) kids[i].classList.toggle("hit", !!re && re.test(g.tr || "")); });
}
$("#fFind").addEventListener("input", refreshFind);
$("#btnRepl").onclick = () => {
  const q = $("#fFind").value; if (!q) return;
  const n = Cap.replaceAll(S.segs, q, $("#fRepl").value, ["tr"]);
  if (!n) { toast(t("replacedN", 0)); return; }
  renderRows(); changed(); toast(t("replacedN", n));
};
$("#fAll").onclick = () => { S.onlyWarn = false; refreshWarn(); };
$("#fWarn").onclick = () => { S.onlyWarn = true; refreshWarn(); };
function openRow(g, scroll) {
  S.openSeg = (S.openSeg === g && !scroll) ? null : g;
  const kids = $("#rows").children;
  S.segs.forEach((x, i) => { if (kids[i]) kids[i].classList.toggle("open", x === S.openSeg); });
  refreshWarn();
  const i = S.segs.indexOf(S.openSeg);
  if (scroll && kids[i]) kids[i].scrollIntoView({ block: "nearest", behavior: "smooth" });
  markSelCap(true);
}
// the caption whose row is open is marked on the timeline (and brought into view when the timeline is zoomed in)
function markSelCap(bring) {
  let el = null;
  $$("#tlBlocks .tlb.cap").forEach(d => { const on = S.segs[+d.dataset.i] === S.openSeg; d.classList.toggle("sel", on); if (on) el = d; });
  if (bring && el) { const sc = $("#tlScroll"), r = el.getBoundingClientRect(), b = sc.getBoundingClientRect(); if (r.left < b.left || r.right > b.right) sc.scrollLeft += r.left - b.left - b.width / 3; }
}
// one caption's own look (colour, size, box) over the look of all captions
function setOwn(g, k, v) {
  const o = { ...(g.own || {}) };
  if (v === "" || v == null) delete o[k]; else o[k] = v;
  g.own = C.cleanOwn(o); lastKey = "\u0000"; changed();
}
$("#rows").addEventListener("change", e => {
  const row = e.target.closest(".row"), k = e.target.dataset.o; if (!row || !k) return;
  const g = S.segs[+row.dataset.i]; if (!g) return;
  if (k === "size") setOwn(g, "size", e.target.value ? +(num(S.style.size, 3.4) * +e.target.value).toFixed(1) : "");
  else if (k === "box") setOwn(g, "box", e.target.checked || "");
  else setOwn(g, k, e.target.value);
  snap(); row.classList.toggle("own", !!g.own);
});
$("#rows").addEventListener("input", e => {
  const row = e.target.closest(".row"), f = e.target.dataset.f; if (!row || !f) return;
  const g = S.segs[+row.dataset.i]; if (!g) return;
  if (f === "s" || f === "e" || f === "raise") g[f] = num(e.target.value); else g[f] = e.target.value;
  changed();
});
function splitText(txt, ratio) {
  const w = (txt || "").split(/\s+/).filter(Boolean), k = clamp(Math.round(w.length * ratio), 0, w.length);
  return [w.slice(0, k).join(" "), w.slice(k).join(" ")];
}
$("#rows").addEventListener("click", async e => {
  const sm = e.target.closest(".rsum");
  if (sm) { const g0 = S.segs[+sm.closest(".row").dataset.i]; if (g0) { openRow(g0, false); if (S.openSeg === g0) seek(num(g0.s)); } return; }
  const b = e.target.closest("button[data-a]"); if (!b) return;
  const row = b.closest(".row"), i = +row.dataset.i, g = S.segs[i], tm = ct(), a = b.dataset.a;
  if (a === "play") { seek(g.s); vid.play().catch(() => {}); }
  else if (a === "del") { if (S.openSeg === g) S.openSeg = null; S.segs.splice(i, 1); renderRows(); changed(); }
  else if (a === "ownReset") { g.own = null; lastKey = "\u0000"; renderRows(); changed(); snap(); }
  else if (a === "setstart") { g.s = +tm.toFixed(2); renderRows(); changed(); }
  else if (a === "setend") { g.e = +tm.toFixed(2); renderRows(); changed(); }
  else if (a === "merge") {
    const n = S.segs[i + 1]; if (!n) { toast(t("lastCaption")); return; }
    g.e = n.e; g.src = ((g.src || "") + " " + (n.src || "")).trim(); g.tr = ((g.tr || "") + " " + (n.tr || "")).trim(); S.segs.splice(i + 1, 1); renderRows(); changed();
  } else if (a === "split") {
    if (tm <= g.s + 0.2 || tm >= g.e - 0.2) { toast(t("splitHint")); return; }
    const ratio = (tm - g.s) / (g.e - g.s), sp = splitText(g.src, ratio), tr = splitText(g.tr, ratio);
    S.segs.splice(i + 1, 0, { s: +tm.toFixed(2), e: g.e, src: sp[1], tr: tr[1], raise: g.raise || 0 });
    g.e = +tm.toFixed(2); g.src = sp[0]; g.tr = tr[0]; renderRows(); changed();
  } else if (a === "tr") {
    if (!(g.src || "").trim()) { toast(t("noHeard")); return; }
    const old = b.textContent; b.textContent = t("working"); b.disabled = true;
    try {
      const out = await translateOne(g.src);
      g.tr = out; row.querySelector("[data-f=tr]").value = out; changed();
    } catch (err) { toast(t("trFailed", err.message), 12000); }
    b.textContent = old; b.disabled = false;
  }
});
$("#btnAdd").onclick = () => {
  if (!S.video) return;
  const tm = +ct().toFixed(2);
  S.segs.push({ s: tm, e: +Math.min(tm + 2, S.video.dur).toFixed(2), src: "", tr: "", raise: 0 });
  S.segs.sort((a, b) => a.s - b.s); renderRows(); changed();
};
$("#btnCopy").onclick = async () => {
  const src = S.segs.map((g, i) => (i + 1) + "| " + (g.src || "")).join("\n");
  const tr = S.segs.map((g, i) => (i + 1) + "| " + (g.tr || "")).join("\n");
  try { await navigator.clipboard.writeText(t("claudePrompt", src, tr)); toast(t("copied")); } catch (e) { toast(t("copyFail")); }
};
$("#btnPaste").onclick = () => {
  const got = C.parseNumbered($("#pasteBox").value); let n = 0;
  for (const [k, v] of Object.entries(got)) { const i = +k - 1; if (i >= 0 && i < S.segs.length) { S.segs[i].tr = v; n++; } }
  renderRows(); changed(); toast(t("linesApplied", n));
};

/* ---------- style tab ---------- */
const LOOK = [["lkSize", "size", "n"], ["lkBottom", "bottom", "n"], ["lkAnim", "anim", "s"], ["lkFont", "font", "s"], ["lkChars", "chars", "n"], ["lkText", "textColor", "s"], ["lkHl", "hlColor", "s"], ["lkOutC", "outlineColor", "s"], ["lkOut", "outline", "n"], ["lkShadow", "shadow", "n"], ["lkBox", "box", "b"], ["lkBoxC", "boxColor", "s"], ["lkBoxO", "boxOpacity", "n"]];
// The caption may go into the app's bottom band; the band then turns yellow as a warning (nothing is moved).
function updZoneWarn() {
  const q = document.querySelector("#safeUi .sbb"); if (!q || !S.video || !S.style) return;
  const warn = !!safeZone() && captionInAppZone(stage.clientWidth || 1, stage.clientHeight || 1, capStyle());
  q.classList.toggle("warn", warn); $("#subWrap").classList.toggle("inzone", warn);
}
function syncLook() {
  updZoneWarn();
  LOOK.forEach(([id, key, ty]) => {
    const el = $("#" + id); if (ty === "b") el.checked = !!S.style[key]; else el.value = S.style[key];
    const v = $("#" + id + "V"); if (v) v.textContent = ty === "n" ? (id === "lkBoxO" ? Math.round(S.style[key] * 100) + "%" : S.style[key]) : "";
  });
  const bv = $("#lkBoxOV"); if (bv) bv.textContent = Math.round(num(S.style.boxOpacity) * 100) + "%";
  $("#hlWrap").hidden = !WORD_ANIMS.includes(S.style.anim) || S.style.anim === "words";
}
LOOK.forEach(([id, key, ty]) => {
  const el = $("#" + id), h = () => {
    S.style[key] = ty === "n" ? num(el.value) : ty === "b" ? el.checked : el.value;
    if (key === "bottom") S.style.yFree = true;
    syncLook(); changed();
  };
  el.addEventListener("input", h); el.addEventListener("change", h);
});
$("#fontList").innerHTML = FONTS.map(f => '<option value="' + f + '">').join("");
const getTpls = () => { try { return JSON.parse(store.get("ss_tpl", "{}")); } catch (e) { return {}; } };
function renderTpl() {
  const box = $("#tplList"); box.innerHTML = "";
  const add = (name, label, st, user) => {
    const b = document.createElement("button"); b.className = "chip"; b.textContent = label;
    b.onclick = () => { Object.assign(S.style, st); syncLook(); changed(); };
    box.appendChild(b);
    if (user) {
      const x = document.createElement("button"); x.className = "chip x"; x.textContent = "x"; x.title = t("tplDel");
      x.onclick = async () => { if (!(await confirmBox(t("tplDelQ", name), { danger: true, ok: t("cmDel") }))) return; const tp = getTpls(); delete tp[name]; store.set("ss_tpl", JSON.stringify(tp)); renderTpl(); };
      box.appendChild(x);
    }
  };
  Object.entries(PRESETS).forEach(([n, s]) => add(n, tplLabel(n), s, false));
  Object.entries(getTpls()).forEach(([n, s]) => add(n, n, s, true));
  const qb = $("#quickBtns"); qb.innerHTML = "";
  Object.entries(PRESETS).forEach(([n, st]) => {
    const b = document.createElement("button"); b.className = "qbtn";
    const lab = document.createElement("span"); lab.textContent = tplLabel(n);
    const aa = document.createElement("span"); aa.className = "aa"; aa.textContent = "Aa";
    aa.style.color = st.textColor || "#fff";
    aa.style.background = st.box ? rgba(st.boxColor || "#000", st.boxOpacity == null ? 0.6 : st.boxOpacity) : "#2b2e3d";
    if (num(st.outline) > 0) aa.style.textShadow = ring(1, st.outlineColor || "#000").join(",");
    b.append(lab, aa);
    b.onclick = () => { Object.assign(S.style, st); syncLook(); changed(); snap(); };
    b.dataset.q = n; qb.appendChild(b);
  });
}
$("#btnSaveTpl").onclick = async () => {
  const name = ((await promptBox(t("tplNameQ"), { ph: t("tplNamePh") })) || "").trim(); if (!name) return;
  const tp = getTpls(); const { x: _x, ...look } = S.style; tp[name] = look; store.set("ss_tpl", JSON.stringify(tp)); renderTpl(); toast(t("tplSaved"));
};

/* ---------- tabs (the icon rail on the left) ---------- */
const PANELS = ["frame", "lines", "look", "hide", "text", "elements", "bg", "fx", "audio"], PIC_TABS = ["frame", "text", "elements", "bg", "fx"];
function switchTab(name) {
  S.tab = name;
  // the style of the captions is part of the captions: the rail keeps "Captions" lit, the switch above the panel shows which half is open
  $$(".tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === name || (name === "look" && b.closest("#rail") && b.dataset.tab === "lines")));
  $("#capSeg").hidden = !(name === "lines" || name === "look");
  if (name === "look") renderAnimTiles();
  PANELS.forEach(k => { $("#p-" + k).hidden = k !== name; });
  layer.classList.toggle("editing", name === "hide");
  if (name === "hide") renderCoverPanel();
  if (PIC_TABS.includes(name)) renderFramePanel();
  if (name === "fx") renderFxPanel();
  if (name === "audio") renderAudioPanel();
  if (name === "elements") renderElements();
  if (name === "text") renderTextAnimTiles();
  lastKey = "\u0000"; lastCv = ""; noAnim = true;
  renderSceneUi();
  if (S.view === "editor") setStep(viewStep());
}
$$(".tabs button").forEach(b => b.onclick = () => switchTab(b.dataset.tab));

/* ---------- translation (free online engines first, optional extras, manual paths always) ---------- */
const srcCode = () => S.srcLang || (SET.lang !== "auto" ? SET.lang : (S.full && S.full.lang)) || "auto";
const chromeCode = c => ({ bs: "hr", sr: "hr" }[c] || c);
const chromeTr = {};
function chromeEngine(src, tgt) {
  if (!("Translator" in self) || src === "auto") return null;
  const key = src + ">" + tgt;
  return {
    name: "Chrome",
    run: async text => {
      let tr = chromeTr[key];
      if (!tr) {
        const opts = { sourceLanguage: chromeCode(src), targetLanguage: chromeCode(tgt) };
        const av = await withTimeout(self.Translator.availability(opts), 6000, L("Chrome prevodilac ne odgovara", "Chrome translator does not answer"));
        if (av === "unavailable") throw new Error(L("jezik nije podržan", "language not supported"));
        if ((av === "downloadable" || av === "downloading") && !(navigator.userActivation && navigator.userActivation.isActive)) throw new Error("needClick");
        tr = chromeTr[key] = await withTimeout(self.Translator.create(opts), 30000, L("Chrome prevodilac ne odgovara", "Chrome translator does not answer"));
      }
      return await withTimeout(tr.translate(text), 20000, L("Chrome prevodilac ne odgovara", "Chrome translator does not answer"));
    },
  };
}
async function geminiText(prompt) {
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(SET.gmodel || "gemini-flash-lite-latest") + ":generateContent";
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": SET.gkey }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } }) });
  if (!r.ok) { const e = new Error("Gemini HTTP " + r.status); e.status = r.status; throw e; }
  const j = await r.json();
  const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
  return parts.map(p => p.text || "").join("").trim();
}
function geminiEngine(src, tgt) {
  if (!SET.gkey) return null;
  const sn = C.LANG_EN[src] || src, tn = C.LANG_EN[tgt] || tgt;
  return { name: "Gemini", run: x => geminiText(`Translate the following text from ${sn} to ${tn}. Each line is one subtitle: translate every line on its own and keep exactly the same number of lines, in the same order. Reply with only the translation, nothing else.\n\n${x}`) };
}
function engineList(src, tgt) {
  const g = { name: "Google", run: x => googleTranslate(x, src, tgt) };
  const m = { name: "MyMemory", run: x => myMemoryTranslate(x, src, tgt) };
  const ch = chromeEngine(src, tgt), ge = geminiEngine(src, tgt);
  // "best": Gemini when there is a key (best quality), otherwise Google; when one fails, the next one is tried
  const order = SET.engine === "chrome" ? [ch, g, m, ge] : SET.engine === "gemini" ? [ge, g, m, ch] : SET.engine === "best" ? [ge, g, m, ch] : [g, m, ch, ge];
  return order.filter(Boolean);
}
async function translateOne(text) {
  const src = srcCode(), tgt = SET.tgt;
  if (src === tgt) return text;
  return await chain(engineList(src, tgt)).fn(text);
}
async function translateAll(upd, p0, p1, notes, list = S.segs, toLang = null) {
  const src = srcCode(), tgt = toLang || SET.tgt;
  if (!toLang) S.tgtLang = tgt;
  if (src === tgt) { list.forEach(g => { g.tr = g.src; }); notes.push(t("sameLang")); return; }
  // Round 0 and 1 use the good engines only (Google, Chrome, Gemini); a group that still fails after a pause goes to MyMemory in round 2.
  // MyMemory is a translation memory with a daily limit and is clearly weaker, so what it translates is marked (seg.eng) and the person is told.
  const all = engineList(src, tgt), weak = all.find(e => e.name === "MyMemory");
  const ch = chain(all.filter(e => e !== weak)), chW = weak ? chain([weak]) : null;
  let last = "";
  const safe = async (x, k, round) => {
    try { return { text: await ch.fn(x), eng: "" }; }
    catch (e) {
      if (e.message === "cancelled") throw e;
      last = e.message;
      if (round >= 2 && chW) { try { return { text: await chW.fn(x), eng: "MyMemory" }; } catch (e2) { if (e2.message === "cancelled") throw e2; last = e2.message; } }
      return "";
    }
  };
  await C.translateSegs(list, src, tgt, safe, f => upd(t("translating"), p0 + (p1 - p0) * f), { concurrency: 2, shouldStop: () => S.cancelled, rounds: 3, delay: 4000 });
  const weakN = list.filter(g => g.eng === "MyMemory").length;
  if (weakN) notes.push(t("trWeak", weakN));
  const withSrc = list.filter(g => (g.src || "").trim());
  const empty = withSrc.filter(g => !(g.tr || "").trim()).length;
  if (withSrc.length && empty === withSrc.length) {
    const why = /needClick/.test(last) ? t("needClick") : last;
    showTrNote(t("trFailed", why), "err"); notes.push(t("trFailed", why));
  } else {
    if (empty) { const m = t("trPartial", empty); showTrNote(m, "warn"); notes.push(m); }
    else if (weakN) showTrNote(t("trWeak", weakN), "warn");
    else showTrNote("");
    const used = ch.used();
    if (used.length) notes.push(t("trUsed", used.join(", ")));
    if (used.includes("Chrome") && C.SOUTH_SLAVIC.includes(src)) notes.push(t("trChromeSlavic"));
  }
  if (SET.polish && SET.gkey && withSrc.length > empty) {
    upd(t("translating"), p1);
    await polishTr(list, src, tgt, notes);
  }
}
// Gemini reads the source and the translation together and improves the translation (the times stay)
async function polishTr(list, src, tgt, notes) {
  try {
    const idx = list.map((g, i) => i).filter(i => (list[i].tr || "").trim());
    if (!idx.length) return 0;
    const reply = await geminiText(C.polishPrompt(idx.map(i => list[i].src), idx.map(i => list[i].tr), src, tgt));
    const got = C.parseNumbered(reply); let n = 0;
    idx.forEach((si, k) => { if (got[k + 1]) { list[si].tr = got[k + 1]; n++; } });
    if (n) notes.push(t("polished"));
    return n;
  } catch (e) { if (e.message === "cancelled") throw e; notes.push("Gemini: " + e.message); return 0; }
}

// the AI card in Captions: correct the recognised text, improve the translation, or copy eve: moved to panels/aicard.js
function renderAi(...a) { return M_aicard.renderAi(...a); }
/* ---------- correcting the recognized text with Gemini (own key); the lines keep their times, the original stays in g.orig ---------- */
async function fixTexts(upd, p0, p1, notes) {
  const idx = S.segs.map((g, i) => i).filter(i => (S.segs[i].src || "").trim());
  if (!idx.length) return;
  const gl = String(SET.glossary || "").trim().slice(0, 2000);
  let changed = 0, failed = "";
  for (let a = 0; a < idx.length; a += 60) {
    checkCancel();
    const part = idx.slice(a, a + 60);
    upd(t("fixing"), p0 + (p1 - p0) * a / idx.length);
    try {
      const reply = await geminiText(C.fixPrompt(part.map(i => S.segs[i].src), S.srcLang, gl));
      changed += C.applyFixes(S.segs, part, C.parseNumbered(reply), S.srcLang).changed;
    } catch (e) { if (e.message === "cancelled") throw e; failed = e.message; break; }
  }
  if (failed) notes.push("Gemini: " + failed);
  else if (changed) notes.push(t("fixed", changed));
}
$("#btnRestoreSrc").onclick = async () => {
  if (!(await confirmBox(t("restoreQ"), { ic: "reset" }))) return;
  S.segs.forEach(g => { if (g.orig !== undefined) { g.src = g.orig; delete g.orig; } });
  renderRows(); changed(); snap(); saveNow();
};

/* ---------- sync with the sound (rules and tests: sync.js) ---------- */
function syncNote(r) {
  if (!r.ok) return t(r.reason === "lowCover" ? "syncLow" : "syncNoMask");
  if (!r.shift && !r.snapped) return t("syncNone");
  return t("syncDone", (r.shift >= 0 ? "+" : "") + r.shift.toFixed(2).replace(".", ","), r.snapped);
}
$("#btnSync").onclick = async () => {
  if (!S.video || !S.segs.length) { toast(t("fixNone")); return; }
  try {
    toast(t("readingAudio"), 2500);
    const full = await getAudio(); const v = S.video;
    const audio = sliceAudio(full, v.t0, v.t0 + v.dur);
    clearTimeout(saveTimer); snap();
    const r = Sy.alignToAudio(S.segs, audio);
    if (r.ok && (r.shift || r.snapped)) { C.retimeSegs(S.segs, v.dur); S.openSeg = null; renderRows(); changed(); snap(); }
    toast(syncNote(r), 9000);
  } catch (e) { reportError(e); }
};
const nudgeAll = d => {
  if (!S.video || !S.segs.length) return;
  clearTimeout(saveTimer); snap();
  const dur = S.video.dur;
  const ds = d < 0 ? Math.max(d, -Math.min(...S.segs.map(g => num(g.s)))) : d;     // nothing goes before zero
  for (const g of S.segs) { g.s = C.round2(num(g.s) + ds); g.e = Math.min(dur, C.round2(num(g.e) + ds)); if (g.e <= g.s) g.s = Math.max(0, g.e - 0.05); if (g.w) g.w = g.w.map(([s, e]) => [C.round2(s + ds), C.round2(e + ds)]); }
  renderRows(); changed(); snap(); toast(t("nudged", (d > 0 ? "+" : "") + String(d).replace(".", ",")), 2500);
};
$("#btnNudgeM").onclick = () => nudgeAll(-0.1); $("#btnNudgeP").onclick = () => nudgeAll(0.1);

/* ---------- hearing a part of the clip ---------- */
// Recognizes the speech between a and b (seconds in the clip). Words already recognized by smart clipping are used when they cover it.
// Returns {words (times in the clip), lang, engine, audio (the 16 kHz piece from a to b)}.
async function hearRange(a, b, upd, p0, p1) {
  const v = S.video, full = await getAudio(upd); checkCancel();
  const audio = sliceAudio(full, v.t0 + a, v.t0 + b);
  const pre = S.preWords; S.preWords = null;
  if (pre && pre.from <= v.t0 + a + 0.05 && pre.to >= v.t0 + b - 0.05 && pre.words && pre.words.length) {
    const words = K.unpackWords(pre.words, v.t0).filter(w => w.s >= a - 0.05 && w.e <= b + 0.05);
    if (words.length) return { words, lang: pre.lang || SET.lang, engine: pre.engine || "local", audio };
  }
  const r = await listen(audio, SET.lang, upd, p0, p1);
  return { words: r.words.map(w => ({ ...w, s: w.s + a, e: w.e + a })), lang: r.lang, engine: r.engine, audio };
}
// Captions from words (times in the clip): cut into sentences, put over the real speech of the piece a..b, stretched to a readable length.
function segsFromWords(words, lang, a, b, audio) {
  const rel = words.map(w => ({ ...w, s: w.s - a, e: w.e - a }));
  const segs = C.wordsToSegs(rel, lang);
  // each caption keeps the real times of its spoken words (word by word highlighting follows the speech, not an estimate)
  for (const g of segs) {
    const ws = rel.filter(w => w.s >= num(g.s) - 0.006 && w.e <= num(g.e) + 0.006);
    if (ws.length && ws.length === String(g.src || "").split(/\s+/).filter(Boolean).length) g.w = ws.map(w => [w.s, w.e]);
  }
  const al = SET.syncAudio === false ? null : Sy.alignToAudio(segs, audio);
  const sh = al && al.ok ? num(al.shift) : 0;
  C.retimeSegs(segs, b - a);
  for (const g of segs) {
    g.s = C.round2(num(g.s) + a); g.e = C.round2(num(g.e) + a);
    if (g.w) g.w = g.w.map(([s, e]) => [C.round2(s + sh + a), C.round2(e + sh + a)]);
  }
  return { segs, al };
}
// The person dragged an edge of the clip past what was heard: the new part is heard and translated, the captions they edited stay as they are.
let extending = false;
async function extendHeard() {
  if (extending || !S.video || !S.rec || !S.segs.length || !S.trim) return;
  const parts = [];
  if (S.trim.a < S.rec.a - 0.3) parts.push([S.trim.a, S.rec.a]);
  if (S.trim.b > S.rec.b + 0.3) parts.push([S.rec.b, S.trim.b]);
  if (!parts.length) return;
  extending = true; vid.pause();
  const notes = []; let added = 0;
  try {
    await runJob(t("extendHearing"), async upd => {
      for (const [x, y] of parts) {
        // a little of the part already heard is heard again, so the first new word is not cut; then only the new words are kept
        const left = x < S.rec.a, ha = left ? x : Math.max(0, x - 1), hb = left ? Math.min(S.video.dur, y + 1) : y;
        const r = await hearRange(ha, hb, upd, 0.05, 0.6);
        const first = Math.min(...S.segs.map(g => num(g.s))), last = Math.max(...S.segs.map(g => num(g.e)));
        const words = r.words.filter(w => left ? w.e <= Math.min(y, first) + 0.05 : w.s >= Math.max(x, last) - 0.05);
        if (!words.length) continue;
        const wa = left ? ha : Math.max(ha, last), wb = left ? Math.min(hb, first) : hb;
        const made = segsFromWords(words, r.lang || S.srcLang, wa, wb, sliceAudio(r.audio, wa - ha, wb - ha));
        if (S.tgtLang && S.srcLang && S.tgtLang !== S.srcLang) await translateAll(upd, 0.6, 0.95, notes, made.segs);
        else made.segs.forEach(g => { g.tr = g.src; });
        S.segs.push(...made.segs); added += made.segs.length;
      }
      S.segs.sort((p, q) => num(p.s) - num(q.s));
    });
  } catch (e) { reportError(e); }
  finally { extending = false; }
  S.rec = { a: Math.min(S.rec.a, S.trim.a), b: Math.max(S.rec.b, S.trim.b) };
  renderRows(); changed(); snap(); saveNow();
  toast(added ? t("extendDone", added) : t("extendNone"), 6000);
}

// several languages: the captions on the video are in one of them, the others wait in g.x[la: moved to panels/languages.js
function renderLangBar(...a) { return M_languages.renderLangBar(...a); }
function showLang(...a) { return M_languages.showLang(...a); }
/* ---------- running the pipeline ---------- */
async function runPipeline(steps) {
  const v = S.video; if (!v) return;
  vid.pause();
  const notes = [], hadCaps = S.segs.length > 0;
  try {
    await runJob(t("working"), async upd => {
      setStep(2);
      if (steps.includes("transcribe")) {
        // only the marked part of the clip is heard (a clip opens with room around it, which is heard only when the person drags into it)
        const a = S.trim ? S.trim.a : 0, b = S.trim ? S.trim.b : v.dur;
        const r = await hearRange(a, b, upd, 0.08, SET.fixText && SET.gkey ? 0.64 : 0.7);
        S.srcLang = r.lang; S.tgtLang = SET.tgt;
        const made = segsFromWords(r.words, r.lang, a, b, r.audio);
        S.segs = made.segs; S.rec = { a, b };
        if (made.al) notes.push(syncNote(made.al));
        notes.push(t("langUsed", langName(r.lang)) + " " + t("engineUsed", r.engine === "local" ? t("engLocal", S.device === "webgpu" ? "GPU" : "CPU") : REMOTE[r.engine].name));
        if (!S.segs.length) { notes.push(t("noSpeech")); return; }
        if (SET.fixText && SET.gkey) await fixTexts(upd, 0.66, 0.72, notes);
        // translation is optional: without it the captions stay in the spoken language
        if (!steps.includes("translate")) { S.segs.forEach(g => { g.tr = g.src; }); S.tgtLang = S.srcLang; }
      }
      if (steps.includes("translate") && S.segs.length) await translateAll(upd, steps.includes("transcribe") ? 0.72 : 0.05, 0.96, notes);
    });
  } catch (e) { reportError(e); }
  renderRows(); changed();
  if (!hadCaps && S.segs.length) resetHist(); else snap();   // the first result is the starting point; a repeated run can still be undone
  saveNow(); switchTab("lines");
  setStep(viewStep()); ensureWave();
  if (notes.length) toast(notes.join(" "), 9000);
}
$("#btnGo").onclick = () => runPipeline(pipeSteps());
$("#btnListen").onclick = async () => { if (!S.segs.length || await confirmBox(t("reTranscribeQ"), { ic: "mic" })) runPipeline(pipeSteps()); };
$("#btnTrAll").onclick = async () => { if (!S.segs.length) return; if (await confirmBox(t("reTranslateQ"), { ic: "globe" })) runPipeline(["translate"]); };

/* ---------- export, frame check, test clip (the browser draws and records) ---------- */
function pickMime() {
  if (!window.MediaRecorder) return "";
  const c = ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  return c.find(m => MediaRecorder.isTypeSupported(m)) || "";
}
// size of the exported picture: the chosen format at the chosen size (the original format is never enlarged)
function outSize(minSide) { return Sc.outputSize(S.scene.format, S.video.w, S.video.h, minSide); }
function exportState() {
  const st = sceneState(S.exCaps !== "without");
  return st;
}
// Plays [from, from+len] of the file in a hidden video, draws each frame with captions on a canvas and records it.
async function recordRange({ from, len, minSide, bps, onFrac, pieces }) {
  const PIECES = pieces && pieces.length ? pieces : [[from, from + len]], total = PIECES.reduce((n, [s, e]) => n + e - s, 0);
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) throw new Error(t("noRecorder"));
  const mime = pickMime(), [W, H] = outSize(minSide);
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");
  const ev = document.createElement("video"); ev.playsInline = true; ev.preload = "auto"; ev.src = S.url;
  let ac = null;
  const onVis = () => { if (document.hidden) ev.pause(); else if (!S.expCancel) ev.play().catch(() => {}); };
  try {
    await new Promise((res, rej) => { ev.onloadedmetadata = res; ev.onerror = () => rej(new Error(t("exportOpenFail"))); setTimeout(() => rej(new Error(t("exportOpenFail"))), 20000); });
    if (Math.abs(ev.currentTime - from) > 0.01) await new Promise(res => { ev.onseeked = res; ev.currentTime = from; });
    for (let i = 0; i < 100 && ev.readyState < 2; i++) await sleep(50);
    const AC = window.AudioContext || window.webkitAudioContext;
    let dest = null;
    if (AC) {
      ac = new AC(); await ac.resume().catch(() => {});
      // this older way of exporting keeps only the volume of the Sound panel (fades, evening out and M_sound.music need the faster export)
      try { const node = ac.createMediaElementSource(ev); dest = ac.createMediaStreamDestination(); const gn = ac.createGain(); gn.gain.value = S.av ? S.av.gain : 1; node.connect(gn); gn.connect(dest); } catch (e) { dest = null; }
    }
    const stream = cv.captureStream(30);
    if (dest) dest.stream.getAudioTracks().forEach(tk => stream.addTrack(tk));
    const opts = { videoBitsPerSecond: bps, audioBitsPerSecond: 128000 }; if (mime) opts.mimeType = mime;
    const rec = new MediaRecorder(stream, opts);
    const chunks = []; rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise(res => { rec.onstop = res; });
    const state = exportState(), off = S.video.off, end = from + len;
    const bgv = state.bgVideo && S.scene && S.scene.bg.type === "clip" ? state.bgVideo : null;
    if (bgv) { syncBg(true, from - off); bgv.play().catch(() => {}); }
    const mnv = state.mainEl && mainMedia.kind === "clip" ? state.mainEl : null;
    if (mnv) { syncMain(true, from - off); mnv.play().catch(() => {}); }
    drawFrame(ctx, W, H, ev, from - off, state);
    rec.start(500);
    document.addEventListener("visibilitychange", onVis);
    // the pieces are recorded one after another; between them the recorder waits while the video jumps over the cut part
    let result = "ok", doneBefore = 0;
    for (let k = 0; k < PIECES.length && result === "ok"; k++) {
      const [ps, pe] = PIECES[k];
      if (k > 0) {
        rec.pause(); ev.pause();
        await new Promise(res => { ev.onseeked = res; ev.currentTime = ps; });
        drawFrame(ctx, W, H, ev, ps - off, state); rec.resume();
      }
      await ev.play();
      result = await new Promise((resolve, reject) => {
        let lastT = -1, lastMove = performance.now();
        const step = () => {
          if (S.expCancel) return resolve("cancel");
          const cur = ev.currentTime;
          if (bgv) syncBg(false, cur - off);
          if (!document.hidden) drawFrame(ctx, W, H, ev, cur - off, state);
          onFrac(clamp((doneBefore + cur - ps) / total, 0, 1));
          if (cur >= pe - 0.03 || ev.ended) return resolve("ok");
          if (cur !== lastT) { lastT = cur; lastMove = performance.now(); }
          else if (!document.hidden && performance.now() - lastMove > 12000) return reject(new Error(L("Snimanje je zastalo. Probaj ponovo i ne mijenjaj tab.", "Recording stalled. Try again and do not switch tabs.")));
          requestAnimationFrame(step);
        };
        step();
      });
      doneBefore += pe - ps;
    }
    await sleep(200);
    ev.pause();
    if (rec.state !== "inactive") rec.stop();
    await stopped;
    if (result === "cancel") throw new Error("cancelled");
    return { blob: new Blob(chunks, { type: rec.mimeType || mime || "video/webm" }), mime: rec.mimeType || mime };
  } finally {
    document.removeEventListener("visibilitychange", onVis);
    try { ev.pause(); ev.removeAttribute("src"); ev.load(); } catch (e) {}
    if (ac) ac.close().catch(() => {});
  }
}


/* ---------- frame by frame export (WebCodecs): same result every time, whatever the speed of the computer ---------- */
const yieldNow = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
function seekTo(v, tm) {
  return new Promise(res => {
    if (Math.abs(v.currentTime - tm) < 0.0004 && v.readyState >= 2) return res();
    let to = 0;
    const done = () => { clearTimeout(to); v.removeEventListener("seeked", done); res(); };
    v.addEventListener("seeked", done); to = setTimeout(done, 5000);
    v.currentTime = tm;
  });
}
async function pickCodecs(W, H, bps, noAac, noHw) {
  if (!window.VideoEncoder || !window.AudioEncoder || !window.VideoFrame || !window.AudioData) return null;
  let video = null, audio = null;
  outer: for (const codec of ["avc1.64002A", "avc1.4D402A", "avc1.42E02A"]) {
    for (const hw of noHw ? ["no-preference"] : ["prefer-hardware", "no-preference"]) {
      try { const c = { codec, width: W, height: H, bitrate: bps, framerate: 30, avc: { format: "avc" }, hardwareAcceleration: hw }; if ((await VideoEncoder.isConfigSupported(c)).supported) { video = c; break outer; } } catch (e) {}
    }
  }
  if (!video) return null;
  const sr = 48000;
  for (const [codec, mux] of (noAac ? [["opus", "opus"]] : [["mp4a.40.2", "aac"], ["opus", "opus"]])) {
    try { const c = { codec, sampleRate: sr, numberOfChannels: 2, bitrate: 128000 }; if ((await AudioEncoder.isConfigSupported(c)).supported) { audio = { cfg: c, mux }; break; } } catch (e) {}
  }
  return audio ? { video, audio } : null;
}
// the whole-file decoder is used only up to this size: above it the browser tab can run out of memory
const BIG_FILE = 1200 * 1024 * 1024;
// returns the part [from, from+len] as planar stereo at rate sr (or null when the file has no sound); only that part is decoded
async function soundRange(from, len, sr) {
  try { const r = await readSound(S.file, { from, to: from + len, rate: sr }); if (r) return { l: r.chans[0], r: r.chans[1], n: r.n, sr }; } catch (e) {}
  if (S.file.size > BIG_FILE) return null;
  const ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: sr });
  let ab;
  try { ab = await ac.decodeAudioData(await S.file.arrayBuffer()); } catch (e) { return null; } finally { ac.close(); }
  const a0 = Math.max(0, Math.floor(from * sr)), n = Math.max(0, Math.min(ab.length - a0, Math.ceil(len * sr)));
  if (!n) return null;
  const l = ab.getChannelData(0).subarray(a0, a0 + n), r = (ab.numberOfChannels > 1 ? ab.getChannelData(1) : ab.getChannelData(0)).subarray(a0, a0 + n);
  return { l, r, n, sr };
}
// The sound for the export. When the sound is moved in time against the picture (Sound row dragged), each part is read
// from its moved place; before the start of the recording there is silence. Every part keeps its exact length.
async function clipSound(pieces, sr) {
  const sh = (S.av && S.av.shift) || 0;
  if (!sh) return soundPieces(pieces, sr);
  const total = pieces.reduce((n, [a, b]) => n + Math.round((b - a) * sr), 0), l = new Float32Array(total), r = new Float32Array(total);
  let o = 0, any = false;
  for (const [a, b] of pieces) {
    const n = Math.round((b - a) * sr), from = a - sh, lead = Math.max(0, Math.round(-from * sr));
    const got = from + (b - a) > 0 ? await soundRange(Math.max(0, from), (b - a) - lead / sr, sr) : null;
    if (got) { any = true; const k = Math.min(got.n, n - lead); l.set(got.l.subarray(0, k), o + lead); r.set(got.r.subarray(0, k), o + lead); }
    o += n;
  }
  return any ? { l, r, n: total, sr } : null;
}
// the sound of several parts of the recording, one after another (the file is decoded once)
async function soundPieces(pieces, sr) {
  if (pieces.length === 1) return soundRange(pieces[0][0], pieces[0][1] - pieces[0][0], sr);
  try {
    const got = []; for (const [s0, e0] of pieces) { const r = await readSound(S.file, { from: s0, to: e0, rate: sr }); if (!r) throw new Error("none"); got.push(r); }
    const n = got.reduce((x, r) => x + r.n, 0), l = new Float32Array(n), rr = new Float32Array(n);
    let o = 0; for (const g of got) { l.set(g.chans[0], o); rr.set(g.chans[1], o); o += g.n; }
    return { l, r: rr, n, sr };
  } catch (e) {}
  if (S.file.size > BIG_FILE) return null;
  const ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: sr });
  let ab;
  try { ab = await ac.decodeAudioData(await S.file.arrayBuffer()); } catch (e) { return null; } finally { ac.close(); }
  const parts = pieces.map(([s, e]) => { const a0 = Math.max(0, Math.floor(s * sr)), n = Math.max(0, Math.min(ab.length - a0, Math.ceil((e - s) * sr))); return [a0, n]; });
  const n = parts.reduce((x, [, k]) => x + k, 0); if (!n) return null;
  const l = new Float32Array(n), r = new Float32Array(n), L = ab.getChannelData(0), R = ab.numberOfChannels > 1 ? ab.getChannelData(1) : L;
  let o = 0; for (const [a0, k] of parts) { l.set(L.subarray(a0, a0 + k), o); r.set(R.subarray(a0, a0 + k), o); o += k; }
  return { l, r, n, sr };
}
async function renderOffline({ from, len, minSide, bps, onFrac, noAac, noHw, pieces }) {
  // the parts of the recording that go into the video (absolute times): one, or several when parts were cut out
  const PIECES = pieces && pieces.length ? pieces : [[from, from + len]];
  len = PIECES.reduce((n, [s, e]) => n + e - s, 0);
  const [W, H] = outSize(minSide), FPS = 30;
  const codecs = await pickCodecs(W, H, bps, noAac, noHw);
  if (!codecs) return null;
  const { Muxer, ArrayBufferTarget } = await import("./vendor/mp4-muxer.js");
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");
  // a hidden video is not decoded at all: only its sound is used, and the frames are drawn by time as fast as the encoder takes them
  const hasVideo = S.video.hasVideo !== false && !(S.scene && S.scene.hideVideo);
  const ev = document.createElement("video"); ev.muted = true; ev.playsInline = true; ev.preload = "auto"; ev.src = S.url;
  let venc = null, aenc = null, fail = null;
  try {
    await new Promise((res, rej) => { ev.onloadedmetadata = res; ev.onerror = () => rej(new Error(t("exportOpenFail"))); setTimeout(() => rej(new Error(t("exportOpenFail"))), 20000); });
    onFrac(0.01);
    const snd = await finishSound(await clipSound(PIECES, codecs.audio.cfg.sampleRate), PIECES, codecs.audio.cfg.sampleRate, len);
    checkCancel(); if (S.expCancel) throw new Error("cancelled");
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({ target, fastStart: "in-memory", firstTimestampBehavior: "offset",
      video: { codec: "avc", width: W, height: H, frameRate: FPS },
      ...(snd ? { audio: { codec: codecs.audio.mux, numberOfChannels: 2, sampleRate: codecs.audio.cfg.sampleRate } } : {}) });
    venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: e => { fail = e; } });
    venc.configure(codecs.video);
    if (snd) {
      aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: e => { fail = e; } });
      aenc.configure(codecs.audio.cfg);
      const step = snd.sr;  // one second at a time
      for (let o = 0; o < snd.n; o += step) {
        const k = Math.min(step, snd.n - o), buf = new Float32Array(k * 2);
        buf.set(snd.l.subarray(o, o + k), 0); buf.set(snd.r.subarray(o, o + k), k);
        const ad = new AudioData({ format: "f32-planar", sampleRate: snd.sr, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round(o / snd.sr * 1e6), data: buf });
        aenc.encode(ad); ad.close();
        if (fail) throw fail;
        await yieldNow();
      }
    }
    const state = exportState(), off = S.video.off, N = Math.max(1, Math.round(len * FPS)), DT = 1 / FPS;
    const OS = []; { let o = 0; for (const [s, e] of PIECES) { OS.push(o); o += e - s; } }       // where each piece starts in the finished video
    const pieceOf = i => { const tt = i * DT; let k = 0; while (k < PIECES.length - 1 && tt >= OS[k + 1] - 1e-9) k++; return k; };
    const srcT = i => { const k = pieceOf(i); return Math.min(PIECES[k][1], PIECES[k][0] + i * DT - OS[k]); };
    const bgv = state.bgVideo && S.scene && S.scene.bg.type === "clip" ? state.bgVideo : null;
    if (bgv) { syncBg(true, from - off); bgv.play().catch(() => {}); }
    const mnv = state.mainEl && mainMedia.kind === "clip" ? state.mainEl : null;
    if (mnv) { syncMain(true, from - off); mnv.play().catch(() => {}); }
    let nextI = 0;
    const emit = async () => {
      const st = srcT(nextI);
      if (bgv) { bgv.playbackRate = ev.playbackRate || 1; syncBg(false, st - off); }
      if (mnv) { mnv.playbackRate = ev.playbackRate || 1; syncMain(false, st - off); }
      drawFrame(ctx, W, H, ev, st - off, state);
      const fr = new VideoFrame(cv, { timestamp: Math.round(nextI * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
      venc.encode(fr, { keyFrame: nextI % 60 === 0 }); fr.close();
      nextI++;
      if (nextI % 4 === 0) onFrac(0.03 + 0.95 * nextI / N);
    };
    const backpressure = async () => {
      if (venc.encodeQueueSize <= 6) return;
      const was = !ev.paused; if (was) ev.pause();
      while (venc.encodeQueueSize > 3) await new Promise(r => venc.addEventListener("dequeue", r, { once: true }));
      if (was) ev.play().catch(() => {});
    };
    if (hasVideo) { for (let i = 0; i < 100 && ev.readyState < 2; i++) await sleep(50); }
    // 1) the video simply plays and every decoded picture is used (no seeking, which is very slow on long videos)
    let played = false;
    if (hasVideo && typeof ev.requestVideoFrameCallback === "function") {
      let rate = 1, maxRate = 3, frameDt = 1; ev.playbackRate = rate;
      let waiter = null, dead = false, stalled = false;
      const onEnd = () => { if (waiter) waiter(null); };
      ev.addEventListener("ended", onEnd);
      const pump = () => ev.requestVideoFrameCallback((now, meta) => { if (waiter) waiter(meta); if (!dead) pump(); });
      pump();
      const nextFrame = () => new Promise(res => { waiter = m => { waiter = null; clearTimeout(to); res(m); }; const to = setTimeout(() => { if (waiter) { waiter = null; res("timeout"); } }, 2500); });
      for (let k = 0; k < PIECES.length && !stalled; k++) {
        const [ps, pe] = PIECES[k], os = OS[k], endI = k === PIECES.length - 1 ? N : Math.min(N, Math.round((os + pe - ps) * FPS));
        await seekTo(ev, ps); ev.playbackRate = rate; ev.play().catch(() => {});
        let lastMt = null;
        while (nextI < endI) {
          if (S.expCancel) { dead = true; ev.pause(); throw new Error("cancelled"); }
          if (fail) throw fail;
          const meta = await nextFrame();
          if (meta === "timeout") { stalled = true; break; }          // no frames are shown (hidden tab?): use seeking instead
          const r = meta ? meta.mediaTime - ps : pe - ps;
          if (meta) {
            played = true;
            // a picture of the file left out (the player could not keep up) is never accepted: the speed goes down and stays below that
            if (lastMt != null) {
              const d = meta.mediaTime - lastMt;
              if (d > 0) frameDt = Math.min(frameDt, d);
              if (d > frameDt * 1.6 && frameDt < 0.2) { maxRate = Math.max(0.5, rate * 0.75); rate = maxRate * 0.9; ev.playbackRate = rate; }
            }
            lastMt = meta.mediaTime;
          }
          while (nextI < endI && (nextI * DT - os <= r + 0.035 || !meta)) { await emit(); }
          // keep up: if we are behind the picture, slow the video down; if there is room, speed it up
          const lag = (ev.currentTime - ps) - (nextI * DT - os);
          if (lag > 0.2 && rate > 0.1) { rate = Math.max(0.1, rate / 2); ev.playbackRate = rate; }
          else if (lag < 0.03 && rate < maxRate) { rate = Math.min(maxRate, rate * 1.25); ev.playbackRate = rate; }
          await backpressure();
          if (!meta) break;
          if (ev.currentTime >= pe + 0.2) break;
        }
        ev.pause();
        // the end of the piece (or of the file) was reached: hold its last picture for its remaining frames
        while (nextI < endI && !stalled) { await emit(); await backpressure(); }
      }
      dead = true; ev.pause(); ev.removeEventListener("ended", onEnd);
    }
    // 2) fallback (and audio-only files): take the pictures one by one
    while (nextI < N) {
      if (S.expCancel) throw new Error("cancelled");
      if (fail) throw fail;
      if (hasVideo) await seekTo(ev, srcT(nextI));
      await emit();
      while (venc.encodeQueueSize > 8) await new Promise(r => venc.addEventListener("dequeue", r, { once: true }));
      if (!hasVideo && nextI % 4 === 0) await yieldNow();
    }
    await venc.flush(); if (aenc) await aenc.flush();
    if (fail) throw fail;
    muxer.finalize();
    return { blob: new Blob([target.buffer], { type: "video/mp4" }), mime: "video/mp4", audio: codecs.audio.mux, hasSound: !!snd };
  } finally {
    try { venc && venc.state !== "closed" && venc.close(); } catch (e) {}
    try { aenc && aenc.state !== "closed" && aenc.close(); } catch (e) {}
    try { ev.pause(); ev.removeAttribute("src"); ev.load(); } catch (e) {}
  }
}
// first choice: frame by frame. If the browser cannot do it, or it fails, fall back to recording in real time.
async function renderRange(opts) {
  try {
    const r = await renderOffline(opts);
    if (r) return r;
  } catch (e) {
    if (e.message === "cancelled") throw e;
    console.warn("offline export failed:", e);
    try {  // the AAC encoder or the hardware video encoder is the most likely culprit: try again with Opus sound and the software encoder
      opts.onFrac(0);
      const r = await renderOffline({ ...opts, noAac: true, noHw: true });
      if (r) return r;
    } catch (e2) {
      if (e2.message === "cancelled") throw e2;
      console.warn("offline export failed again, using real time recording:", e2);
    }
    toast(t("fallbackExport"), 8000);
  }
  opts.onFrac(0);
  return await recordRange(opts);
}

function updExScene() {
  const sz = $("#exSize").value, [W, H] = outSize(sz === "original" ? 1080 : +sz), len = X.keptLength(S.trim.a, S.trim.b, S.cuts || []), what = $("#exCaps").value;
  $("#exScene").textContent = t("exScene", S.scene.format === "original" ? t("fmOriginal") : S.scene.format, W, H, fmtDur(len)) + (what === "with" && !S.cues.length ? " " + t("noCapsNote") : "");
  // the choices are cards and buttons; the hidden selects keep the values
  $$("#exWhat button").forEach(b => b.classList.toggle("on", b.dataset.v === what));
  $$("#exSz button").forEach(b => b.classList.toggle("on", b.dataset.v === sz));
  $$("#exQ button").forEach(b => b.classList.toggle("on", b.dataset.v === $("#exSpeed").value));
  $("#exVidOpts").hidden = !(what === "with" || what === "without");
  // which part of the recording goes into the file: the whole bar is the clip as loaded, the bright part is exported, cut-out parts are striped
  { const D = S.video.dur, bar = $("#erBar"); bar.innerHTML = "";
    const p = document.createElement("i"); p.className = "er-part"; p.style.left = (S.trim.a / D * 100) + "%"; p.style.width = ((S.trim.b - S.trim.a) / D * 100) + "%"; bar.appendChild(p);
    for (const c of S.cuts || []) { const x = document.createElement("i"); x.className = "er-cut"; x.style.left = (c.a / D * 100) + "%"; x.style.width = ((c.b - c.a) / D * 100) + "%"; bar.appendChild(x); }
    const whole = S.trim.a <= 0.05 && S.trim.b >= D - 0.05;
    $("#erText").textContent = whole ? t("erWhole", fmtDur(len)) : t("erPart", fmt(S.trim.a), fmt(S.trim.b), fmtDur(len)); }
  $("#exSummary").textContent = t("exSum", fileTitle(S.video), fmtDur(len));
  // a rough time: what this computer needed last time, else about the length of the clip (a hidden video is much faster)
  const k = S.scene && S.scene.hideVideo ? 0.25 : num(SET.exSpeedK, 1.1);
  const mb = (W * H * 30 * ($("#exSpeed").value === "high" ? 0.25 : 0.13) * len / 8 / 1048576).toFixed(0);
  $("#exEst").textContent = what === "srt" ? t("exEstSrt") : what === "audio" ? t("exEstAudio") : t("exEst", fmtDur(Math.max(2, len * k * (sz === "original" ? 1.4 : sz === "480" ? 0.7 : 1))), mb);
  $("#doExport span").textContent = t(what === "srt" ? "exGoSrt" : what === "audio" ? "exGoAudio" : "makeVideo");
}
$("#exWhat").onclick = e => { const b = e.target.closest("button[data-v]"); if (!b) return; $("#exCaps").value = b.dataset.v; S.exCaps = b.dataset.v === "without" ? "without" : "with"; updExScene(); exThumb(); };
$("#exSz").onclick = e => { const b = e.target.closest("button[data-v]"); if (!b) return; $("#exSize").value = b.dataset.v; updExScene(); };
$("#exQ").onclick = e => { const b = e.target.closest("button[data-v]"); if (!b) return; $("#exSpeed").value = b.dataset.v; updExScene(); };
// a picture of the frame as it will be exported (with captions when they are chosen)
function exThumb() {
  try {
    const h = 300, ar = sceneActive() ? sceneAr() : S.video.w / S.video.h, w = Math.max(40, Math.round(h * ar));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    drawFrame(c.getContext("2d"), w, h, vid, ct(), { ...exportState(), showCaptions: $("#exCaps").value === "with" });
    $("#exThumb").src = c.toDataURL("image/jpeg", 0.8);
  } catch (e) {}
}
// only the sound of the clip (the cut parts left out): M4A, or WAV where the browser has no AAC encoder
async function exportAudio() {
  const off0 = S.video.off, pieces = X.keptPieces(S.trim.a, S.trim.b, S.cuts || []).map(([a, b]) => [a + off0, b + off0]);
  const snd = await finishSound(await clipSound(pieces, 48000), pieces, 48000, pieces.reduce((n, [a, b]) => n + b - a, 0));
  if (!snd) throw new Error(t("noAudio"));
  try {
    if (!window.AudioEncoder) throw new Error("no encoder");
    const cfg = { codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 };
    if (!(await AudioEncoder.isConfigSupported(cfg)).supported) throw new Error("no aac");
    const { Muxer, ArrayBufferTarget } = await import("./vendor/mp4-muxer.js");
    const target = new ArrayBufferTarget(), mux = new Muxer({ target, fastStart: "in-memory", audio: { codec: "aac", numberOfChannels: 2, sampleRate: 48000 } });
    let fail = null; const enc = new AudioEncoder({ output: (c, m) => mux.addAudioChunk(c, m), error: e => { fail = e; } }); enc.configure(cfg);
    for (let o = 0; o < snd.n; o += 48000) {
      const k = Math.min(48000, snd.n - o), buf = new Float32Array(k * 2); buf.set(snd.l.subarray(o, o + k), 0); buf.set(snd.r.subarray(o, o + k), k);
      const ad = new AudioData({ format: "f32-planar", sampleRate: 48000, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round(o / 48000 * 1e6), data: buf }); enc.encode(ad); ad.close();
      if (fail) throw fail;
    }
    await enc.flush(); enc.close(); mux.finalize();
    return { blob: new Blob([target.buffer], { type: "audio/mp4" }), ext: "m4a" };
  } catch (e) {
    return { blob: encodeWav({ numberOfChannels: 2, length: snd.n, sampleRate: snd.sr, getChannelData: c => (c ? snd.r : snd.l) }), ext: "wav" };
  }
}
function showExportResult(blob, name, isVideo) {
  if ($("#exLink").dataset.url) URL.revokeObjectURL($("#exLink").dataset.url);
  const url = URL.createObjectURL(blob);
  $("#exLink").href = url; $("#exLink").dataset.url = url; $("#exLink").download = name;
  $("#exLink span").textContent = t(isVideo ? "dlVideo" : "dlFile");
  $("#exPath").textContent = name + ", " + (blob.size / 1048576).toFixed(1) + " MB";
  const pv = $("#exPlay"); pv.hidden = !isVideo; if (isVideo) pv.src = url; else pv.removeAttribute("src");
  $("#exOptions").hidden = true; $("#exResult").hidden = false; show("mdExport");
}

$("#btnExport").onclick = () => {
  setStep(3);
  S.exCaps = S.segs.some(g => (g.tr || "").trim()) ? "with" : "without";
  $("#exCaps").value = S.exCaps;
  $("#exSize").value = SET.fast ? "720" : "original"; $("#exSpeed").value = "normal";
  updExScene(); exThumb();
  $("#exOptions").hidden = false; $("#exResult").hidden = true; show("mdExport");
};
$("#exSize").onchange = updExScene;
$("#exCaps").onchange = e => { S.exCaps = e.target.value === "without" ? "without" : "with"; updExScene(); exThumb(); };
$("#btnProj").onclick = () => {
  saveNow(); const key = projKey(), k = P.parseKey(key);
  const a = document.createElement("a"), url = URL.createObjectURL(new Blob([P.toFile(key, store.get(key, "{}"))], { type: "application/json" }));
  a.href = url; a.download = k.name.replace(/\.[^.]+$/, "") + ".subtitle-studio.json"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast(t("projSaved"), 4000);
};

$("#doExport").onclick = async () => {
  const what = $("#exCaps").value;
  if (what === "srt") { $("#btnSrt").click(); return; }
  hide("mdExport");
  if (what === "audio") {
    try {
      const res = await runJob(t("exAudioBusy"), async () => exportAudio(), t("exNote"));
      showExportResult(res.blob, baseName() + "_zvuk." + res.ext, false);
    } catch (e) { reportError(e); }
    return;
  }
  const lenK = X.keptLength(S.trim.a, S.trim.b, S.cuts || []);
  if (lenK > LONG_CLIP && !(await confirmBox(t("longClipQ", fmtH(lenK)), { ic: "clip" }))) return;
  SET.lastEx = { size: $("#exSize").value, high: $("#exSpeed").value === "high" }; saveSet();
  try {
    S.exCaps = $("#exCaps").value;
    const r = await exportVideo(SET.lastEx);
    showExportResult(r.blob, r.name, true);
  } catch (e) { reportError(e); }
};
// a clip longer than this is allowed, but the person is asked first: the export keeps its sound in memory and takes long
const LONG_CLIP = 30 * 60;
// Makes the video of the open clip as set in the editor (the export window and the batch export use it). label: what the busy window says first.
async function exportVideo({ size, high }, label = "") {
  const t0 = performance.now();
  // the fonts of the captions and the titles are loaded first, so the first frames are not drawn with a stand-in font
  await Promise.all([S.style && S.style.font, ...((S.scene && S.scene.texts) || []).map(l => l.font)].map(ensureFont));
  const minSide = size === "original" ? 1080 : +size, [W, H] = outSize(minSide);
  const bps = clamp(W * H * 30 * (high ? 0.25 : 0.13), 2.5e6, 20e6);
  const off0 = S.video.off, pieces = (S.cuts && S.cuts.length) ? X.keptPieces(S.trim.a, S.trim.b, S.cuts).map(([a, b]) => [a + off0, b + off0]) : null;
  const res = await runJob(label + t("exporting", 0), upd => renderRange({ from: off0 + S.trim.a, len: S.trim.b - S.trim.a, pieces, minSide, bps, onFrac: f => upd(label + t("exporting", Math.round(f * 100)), f) }), t("exNote"));
  const ext = /mp4/.test(res.mime) ? "mp4" : "webm";
  const name = baseName() + (S.video.windowed ? "_" + fmtH(S.video.off + S.trim.a).replace(/:/g, "-") : "") + (S.exCaps === "without" ? "_clip." : "_subtitled.") + ext;
  // how long this computer needed per second of video: the next estimate uses it
  const lenK = X.keptLength(S.trim.a, S.trim.b, S.cuts || []); if (lenK > 2 && !(S.scene && S.scene.hideVideo)) { SET.exSpeedK = +((performance.now() - t0) / 1000 / lenK).toFixed(2); saveSet(); }
  return { blob: res.blob, name };
}

/* ---------- batch export: the marked suggestions are opened one after another, get their captions and are exported with the last export settings ---------- */
function renderBatchBar() {
  const n = S.batchSel ? [...S.batchSel].filter(i => S.cands[i]).length : 0;
  $("#batchBar").hidden = !S.cands.length; $("#batchN").textContent = t("batchN", n); $("#batchGo").disabled = !n;
  $("#batchNone").disabled = !n; $("#batchDel").disabled = !n;
}
$("#batchAll").onclick = () => { S.batchSel = new Set(S.cands.map((_, i) => i)); renderCands(); };
// right click on a suggested clip: the same actions as its buttons
$("#cands").addEventListener("contextmenu", e => {
  const d = e.target.closest(".cand"); if (!d) return;
  const i = +d.dataset.i, c = S.cands[i]; if (!c) return;
  const btn = a => () => { const b = d.querySelector("[data-a=" + a + "]"); if (b) b.click(); };
  const marked = S.batchSel && S.batchSel.has(i);
  ctxMenu(e, [
    { ic: "play", label: "cmPreview", run: btn("pv") },
    { ic: "edit", label: "cmEditClip", run: btn("edit") },
    { ic: "check", label: marked ? "cmUnmark" : "cmMark", run: () => { S.batchSel = S.batchSel || new Set(); if (marked) S.batchSel.delete(i); else S.batchSel.add(i); renderCands(); } },
    "-",
    { ic: "trash", label: "cmRemoveCand", bad: true, run: () => { S.cands.splice(i, 1); S.batchSel = new Set(); saveCands(); renderCands(); } },
  ]);
});
$("#batchNone").onclick = () => { S.batchSel = new Set(); renderCands(); };
// marked suggestions can be taken off the list in one go (the recording and the clips already made stay)
$("#batchDel").onclick = async () => {
  const idx = new Set([...(S.batchSel || [])].filter(i => S.cands[i])); if (!idx.size) return;
  if (!(await confirmBox(t("batchDelQ", idx.size), { danger: true, ic: "trash" }))) return;
  S.cands = S.cands.filter((_, i) => !idx.has(i)); S.batchSel = new Set(); S.candSel = -1;
  saveCands(); renderCands(); toast(t("batchDelDone", idx.size), 4000);
};
$("#batchGo").onclick = async () => {
  const idx = [...(S.batchSel || [])].filter(i => S.cands[i]).sort((a, b) => S.cands[a].s - S.cands[b].s);
  if (!idx.length) return;
  if (!(await confirmBox(t("batchQ", idx.length), { ok: t("batchGo"), ic: "files" }))) return;
  const set = SET.lastEx || { size: SET.fast ? "720" : "original", high: false }, done = [];
  let stop = false;
  for (let k = 0; k < idx.length && !stop; k++) {
    const c = S.cands[idx[k]], lbl = t("batchOf", k + 1, idx.length) + "  ";
    try {
      S.preWords = c.words ? { from: c.s, to: c.e, lang: c.lang, engine: c.engine, words: c.words } : null;
      S.autoRestore = true; S.quietOpen = true;
      await openClip(c.s, c.e);
      if (!S.segs.length) await runPipeline(pipeSteps());
      if (S.cancelled) throw new Error("cancelled");
      await waitReady();
      S.exCaps = S.segs.some(g => (g.tr || "").trim()) ? "with" : "without";
      const r = await exportVideo(set, lbl);
      c.done = true; done.push({ ...r, c });
    } catch (e) { if (e.message === "cancelled") stop = true; else done.push({ err: e.message, c }); }
    finally { S.quietOpen = false; }
  }
  saveCands(); saveNow(); if (S.full) enterClips(S.full);
  showBatch(done, stop);
};
// the editor's video must have its first frame before export
function waitReady() { return vid.readyState >= 2 ? Promise.resolve() : new Promise(r => { vid.addEventListener("loadeddata", r, { once: true }); setTimeout(r, 8000); }); }
function showBatch(done, stopped) {
  const box = $("#batchList"); box.innerHTML = "";
  (S.batchUrls || []).forEach(u => URL.revokeObjectURL(u)); S.batchUrls = [];
  for (const d of done) {
    const row = document.createElement("div"); row.className = "brow" + (d.err ? " bad" : "");
    const nm = document.createElement("span"); nm.textContent = "#" + (d.c.rank || "") + "  " + fmtH(d.c.s) + " - " + fmtH(d.c.e);
    row.appendChild(nm);
    if (d.err) { const e = document.createElement("span"); e.className = "mu small"; e.textContent = d.err; row.appendChild(e); }
    else {
      const url = URL.createObjectURL(d.blob); S.batchUrls.push(url);
      const a = document.createElement("a"); a.className = "btn sm"; a.href = url; a.download = d.name; a.textContent = (d.blob.size / 1048576).toFixed(1) + " MB"; a.innerHTML = icon("export", 14) + a.innerHTML; row.appendChild(a);
    }
    box.appendChild(row);
  }
  const ok = done.filter(d => !d.err).length;
  $("#batchSum").textContent = t("batchSum", ok, done.length) + (stopped ? " " + t("batchStopped") : "");
  $("#batchDlAll").disabled = !ok; show("mdBatch");
}
$("#batchDlAll").onclick = async () => { for (const a of $$("#batchList a")) { a.click(); await new Promise(r => setTimeout(r, 700)); } };
const srtT = x => { let ms = Math.round(Math.max(0, x) * 1000); const h = Math.floor(ms / 3600000); ms %= 3600000; const m = Math.floor(ms / 60000); ms %= 60000; const s = Math.floor(ms / 1000); ms %= 1000; const p = (n, l = 2) => String(n).padStart(l, "0"); return p(h) + ":" + p(m) + ":" + p(s) + "," + p(ms, 3); };
$("#btnSrt").onclick = () => {
  const langs = M_languages.capLangs(), keep = S.tgtLang;
  if (langs.length > 1) {          // one SRT per language: each language is put on the video for a moment, its file made, then the first one comes back
    for (const L of langs) { showLang(L); srtFile(L); }
    showLang(keep); toast(t("srtMany", langs.length), 5000); return;
  }
  srtFile(keep);
};
function srtFile(L) {
  let cues = buildCues(true);
  cues = (S.cuts && S.cuts.length) ? X.mapItems(cues, S.trim.a, S.trim.b, S.cuts) : trimOn() ? Cap.cutRange(cues, S.trim.a, S.trim.b) : cues;
  if (!cues.length) { toast(t("noLinesYet")); return; }
  const txt = cues.map((c, i) => (i + 1) + "\n" + srtT(c.s) + " --> " + srtT(c.e) + "\n" + c.lines.join("\n") + "\n").join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "text/plain;charset=utf-8" }));
  a.download = baseName() + (M_languages.capLangs().length > 1 ? "." + L : "") + ".srt"; a.click();
}
$("#btnFrame").onclick = async () => {
  if (!S.video) return;
  vid.pause(); S.exCaps = "with";
  const [W, H] = outSize(1080), cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  try {
    drawFrame(cv.getContext("2d"), W, H, vid, ct(), exportState());
    const blob = await new Promise(res => cv.toBlob(res, "image/png"));
    if (!blob) throw new Error(t("renderFrame"));
    const img = $("#frameImg"); if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
    img.dataset.url = URL.createObjectURL(blob); img.src = img.dataset.url; show("mdFrame");
  } catch (e) { reportError(e); }
};
$("#btnClip").onclick = async () => {
  if (!S.video) return;
  vid.pause(); S.exCaps = "with";
  const tm = clamp(ct(), 0, Math.max(S.video.dur - 0.5, 0)), len = Math.min(4, S.video.dur - tm);
  try {
    const res = await runJob(t("renderClip"), upd => renderRange({ from: S.video.off + tm, len, minSide: 480, bps: 1.5e6, onFrac: f => upd(t("renderClip"), f) }), t("exNote"));
    const cvid = $("#clipVid"); if (cvid.dataset.url) URL.revokeObjectURL(cvid.dataset.url);
    cvid.dataset.url = URL.createObjectURL(res.blob); cvid.src = cvid.dataset.url; show("mdClip"); cvid.play().catch(() => {});
  } catch (e) { reportError(e); }
};

/* ---------- settings, help, home ---------- */
const optLabel = id => { const s = $(id); return s.selectedOptions[0] ? s.selectedOptions[0].textContent.split(" (")[0] : ""; };
function renderEng() {
  const manual = SET.asr !== "auto";
  const nm = { groq: "Groq", cloudflare: "Cloudflare", browser: t("engLocal", S.device === "webgpu" ? "GPU" : "CPU") }[SET.asr];
  const hasGroq = !!String(SET.groqKey || "").trim(), cf = cfAvailable(), gem = !!String(SET.gkey || "").trim();
  const pills = [[hasGroq, t("pillGroqOn"), t("pillGroqOff")], [cf, t("pillCfOn"), t("pillCfOff")], [true, t("pillLocal", S.device === "webgpu" ? "GPU" : "CPU"), ""], [gem, t("pillGemOn"), t("pillGemOff")]];
  const cool = coolMap(), us = usage(), hm = ms => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const rows = [
    ["groq", "Groq", hasGroq, hasGroq ? t("engKeyOk") : t("engNeedsKey")],
    ["cloudflare", "Cloudflare", cf, cf ? t("engReady") : t("engNotFound")],
    ["local", t("engLocal", S.device === "webgpu" ? "GPU" : "CPU"), true, t("engAlways")],
  ];
  ["#homeEng", "#setEng"].forEach(id => {
    const box = $(id); if (!box) return; box.innerHTML = "";
    const h = document.createElement("h3"); h.textContent = manual ? t("engTitleManual", nm) : t("engTitleAuto");
    const p = document.createElement("p"); p.textContent = t(manual ? "engSubManual" : "engSub");
    const row = document.createElement("div"); row.className = "pills";
    pills.forEach(([ok, on, off]) => { const x = document.createElement("span"); x.className = "pill " + (ok ? "ok" : "warn"); x.textContent = ok ? on : off; row.appendChild(x); });
    // one line per engine: is it ready, how much it heard today, and for Cloudflare the shared daily allowance
    const list = document.createElement("div"); list.className = "engrows";
    for (const [eid, name, ok, state] of rows) {
      const stt = U.engineStatus(eid, us, cool[eid]), r = document.createElement("div"); r.className = "engrow " + (stt.resting ? "rest" : ok ? "ok" : "off");
      const dot = document.createElement("i"); dot.className = "edot";
      const nmEl = document.createElement("b"); nmEl.textContent = name;
      const st = document.createElement("span"); st.className = "mu small"; st.textContent = stt.resting ? t("engResting", hm(stt.resting)) : state;
      const used = document.createElement("span"); used.className = "eused";
      // Cloudflare: the same numbers, bar and colours as the meter in the header (cfMeter)
      const cm = eid === "cloudflare" ? cfMeter() : null;
      used.textContent = cm ? cm.day : t("engToday", String(stt.usedMin).replace(".", ","));
      r.append(dot, nmEl, st, used);
      if (eid === "cloudflare" && ok) {
        const bar = document.createElement("div"); bar.className = "ebar " + cm.cls; bar.title = t("engCfShared", U.CF_MIN_DAY);
        const fill = document.createElement("i"); fill.style.width = (cm.frac * 100).toFixed(1) + "%"; bar.appendChild(fill);
        const note = document.createElement("span"); note.className = "mu small enote"; note.textContent = t("engCfShared", U.CF_MIN_DAY);
        r.append(bar, note);
      }
      list.appendChild(r);
    }
    box.append(h, p, list, row);
  });
}
function renderHomeInfo() {
  $("#homeLimits").innerHTML = "";
  for (const [ic, key, arg] of [["film", "limRec", ""], ["clip", "limClip", ""], ["zap", "limCf", String(U.CF_MIN_DAY)]]) {
    const d = document.createElement("span"); d.className = "lim"; d.innerHTML = icon(ic, 14); const sp = document.createElement("span"); sp.textContent = t(key, arg); d.appendChild(sp); $("#homeLimits").appendChild(d);
  }
  $("#homeInfo").textContent = t("homeInfo", SET.lang === "auto" ? t("auto") : langName(SET.lang), langName(SET.tgt), optLabel("#setModel"), optLabel("#setEngine"));
}
function syncSettings() {
  $("#setLang").value = SET.lang; $("#setTgt").value = SET.tgt; $("#hLang").value = SET.lang; $("#hTgt").value = SET.tgt;
  $("#setModel").value = SET.model; $("#setEngine").value = SET.engine; $("#setAuto").checked = !!SET.auto; $("#setFast").checked = !!SET.fast;
  $("#setGKey").value = SET.gkey || ""; $("#setGModel").value = SET.gmodel; $("#setPolish").checked = !!SET.polish;
  $("#setGroqKey").value = SET.groqKey || ""; $("#setGroqModel").value = SET.groqModel; $("#setGlossary").value = SET.glossary || ""; $("#setFixText").checked = !!SET.fixText;
  $("#setView").value = SET.view || "normal"; applyView(); $("#setNoKeep").checked = !!SET.noKeep;
  $("#setDevice").value = SET.device; $("#setHost").value = SET.host || ""; $("#setAsr").value = SET.asr; renderEngPick(); $("#setAsrHost").value = SET.asrHost || "";
  $$("#uiSw button").forEach(b => b.classList.toggle("on", b.dataset.ui === SET.ui));
  renderHomeInfo(); renderEng();
}
function setChanged() {
  saveSet(); syncSettings();
  if (S.video && S.tgtLang !== SET.tgt && !S.segs.some(g => (g.tr || "").trim())) { S.tgtLang = SET.tgt; renderRows(); }
}
const bindSet = (id, key, kind) => {
  const el = $("#" + id);
  const h = () => { SET[key] = kind === "b" ? el.checked : el.value; if (key === "host" || key === "gkey" || key === "gmodel" || key === "asrHost" || key === "groqKey" || key === "groqModel") SET[key] = String(SET[key]).trim(); if (key === "asr" || key === "asrHost" || key === "groqKey") resetAsr(); setChanged(); };
  el.addEventListener("change", h); if (kind === "t") el.addEventListener("input", h);
};
bindSet("setLang", "lang"); bindSet("setTgt", "tgt"); bindSet("setModel", "model"); bindSet("setEngine", "engine");
bindSet("setAuto", "auto", "b"); bindSet("setFast", "fast", "b"); bindSet("setGKey", "gkey", "t"); bindSet("setGModel", "gmodel", "t");
bindSet("setPolish", "polish", "b"); bindSet("setDevice", "device"); bindSet("setHost", "host", "t"); bindSet("setAsr", "asr"); bindSet("setAsrHost", "asrHost", "t");
bindSet("setNoKeep", "noKeep", "b"); bindSet("setView", "view"); bindSet("setGroqKey", "groqKey", "t"); bindSet("setGroqModel", "groqModel"); bindSet("setGlossary", "glossary", "t"); bindSet("setFixText", "fixText", "b");
AUTO.ready.then(() => renderUsePill(false));
AUTO.ready.then(() => { if (AUTO.asr) $("#setAsrHost").placeholder = AUTO.asr; if (AUTO.hf) $("#setHost").placeholder = AUTO.hf; renderEng(); });   // the card is drawn again once the Worker is found (it said "not available" before)
$("#btnAsrTest").onclick = async () => {
  await AUTO.ready;
  const h = asrHost(); if (!h) { toast(t("asrNoNet")); return; }
  try { const r = await fetch(h); const j = await r.json(); resetAsr(); toast(j.ok && j.hasAI ? t("asrOk") : t("asrNoKey"), 9000); }
  catch (e) { toast(t("asrNoNet"), 9000); }
};
$("#hLang").onchange = e => { SET.lang = e.target.value; setChanged(); };
$("#hTgt").onchange = e => { SET.tgt = e.target.value; setChanged(); };
// Each check returns "ok", "bad" (the service refused the key), "net" (not reachable) or "status 500" and so on.
async function checkGroq(key) {
  try {
    const r = await fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: "Bearer " + key } });
    return r.ok ? "ok" : r.status === 401 ? "bad" : "status " + r.status;
  } catch (e) { return "net"; }
}
async function checkGemini(key) {
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { headers: { "x-goog-api-key": key } });
    return r.ok ? "ok" : (r.status === 400 || r.status === 401 || r.status === 403) ? "bad" : "status " + r.status;
  } catch (e) { return "net"; }
}
const checkText = (svc, r) => r === "ok" ? t(svc + "Ok") : r === "bad" ? t(svc + "Bad" + (svc === "groq" ? "Key" : "")) : r === "net" ? t(svc + "NoNet") : svc + ": " + r;
$("#btnGroqTest").onclick = async () => {
  if (!String(SET.groqKey).trim()) { toast(t("groqNoKey")); return; }
  const r = await checkGroq(String(SET.groqKey).trim()); resetAsr(); toast(checkText("groq", r), 9000);
};
["setHost", "setAsrHost"].forEach(id => $("#" + id).addEventListener("change", () => {
  const k = id === "setHost" ? "host" : "asrHost", v = String(SET[k] || "").replace(/\/+$/, "");
  if (v && !okHost(v)) { toast(t("badHost"), 9000); SET[k] = ""; setChanged(); }
}));

/* ---------- setup guide (Priprema): keys, checked on the spot ---------- */
/* the speech engine as four cards; only the settings of the chosen engine are shown (Automatic shows all, it can use all) */
function renderEngPick() {
  const v = $("#setAsr").value;
  $$("#engPick button").forEach(b => b.classList.toggle("on", b.dataset.v === v));
  // the second tab shows the settings of both engines; the ones the chosen engine does not use are dimmed
  $$(".engsub").forEach(d => { d.hidden = false; d.classList.toggle("idle", !(v === "auto" || d.dataset.for === v)); });
}
$("#engPick").onclick = e => { const b = e.target.closest("[data-v]"); if (!b) return; const sel = $("#setAsr"); sel.value = b.dataset.v; sel.dispatchEvent(new Event("change", { bubbles: true })); renderEngPick(); };
function openSetup() {
  $("#suGroq").value = SET.groqKey || ""; $("#suGem").value = SET.gkey || "";
  ["suGroqRes", "suGemRes"].forEach(id => { $("#" + id).textContent = ""; $("#" + id).className = "mu small"; });
  show("mdSetup");
}
$("#btnSetup").onclick = openSetup;
async function suTest(inputId, resId, fn, svc, noKeyMsg) {
  const k = $("#" + inputId).value.trim(), out = $("#" + resId);
  if (!k) { out.textContent = t(noKeyMsg); out.className = "small bad"; return; }
  out.textContent = "..."; out.className = "mu small";
  const r = await fn(k); out.textContent = checkText(svc, r); out.className = "small " + (r === "ok" ? "ok" : "bad");
}
$("#suGroqTest").onclick = () => suTest("suGroq", "suGroqRes", checkGroq, "groq", "groqNoKey");
$("#suGemTest").onclick = () => suTest("suGem", "suGemRes", checkGemini, "gem", "gemNoKey");
$("#suDone").onclick = () => { SET.groqKey = $("#suGroq").value.trim(); SET.gkey = $("#suGem").value.trim(); SET.setupDone = true; resetAsr(); setChanged(); hide("mdSetup"); };
$("#suSkip").onclick = () => { SET.setupDone = true; saveSet(); hide("mdSetup"); };
$("#btnForgetGroq").onclick = () => { SET.groqKey = ""; resetAsr(); setChanged(); toast(t("keyForgotten")); };
$("#btnForgetKey").onclick = () => { SET.gkey = ""; setChanged(); toast(t("keyForgotten")); };
function showSec(sec) {
  $$("#setNav button").forEach(b => b.classList.toggle("on", b.dataset.sec === sec));
  $$(".setsec").forEach(x => { x.hidden = x.dataset.sec !== sec; });
}
$$("#setNav button").forEach(b => b.onclick = () => showSec(b.dataset.sec));
$("#btnSettings").onclick = () => { syncSettings(); show("mdSettings"); };
/* ---------- help: picture cards and a short guided tour instead of a wall of text ---------- */
const HELP = [            // icon, title key, text key, where the tour step points
  ["open", "h1T", "h1X", "#drop"], ["clip", "h2T", "h2X", "#hIn"], ["cut", "h3T", "h3X", "#wave"],
  ["cc", "h4T", "h4X", '#rail [data-tab="lines"]'], ["palette", "h5T", "h5X", '#capSeg [data-tab="look"]'],
  ["film", "h6T", "h6X", '#rail [data-tab="frame"]'], ["image", "h7T", "h7X", '#rail [data-tab="bg"]'], ["export", "h8T", "h8X", "#btnExport"]];
function renderHelp() {
  const g = $("#helpGrid"); g.innerHTML = "";
  for (const [ic, ti, tx] of HELP) {
    const d = document.createElement("div"); d.className = "hcard";
    d.innerHTML = `<span class="hic">${icon(ic, 22)}</span><b></b><p></p>`;
    d.querySelector("b").textContent = t(ti); d.querySelector("p").textContent = t(tx); g.appendChild(d);
  }
  const k = $("#keysList"); k.innerHTML = "";
  for (const [keys, what] of [["Space", "kPlay"], ["\u2190 \u2192", "kSeek"], ["Ctrl+Z / Ctrl+Y", "kUndo"], ["Delete", "kCut"], ["Esc", "kEsc"], ["I / O", "kInOut"]]) {
    const r = document.createElement("div"); r.className = "krow"; const kb = document.createElement("kbd"); kb.textContent = keys; const sp = document.createElement("span"); sp.textContent = t(what); r.append(kb, sp); k.appendChild(r);
  }
}
// part: "home" (first visit), "editor" (first time in the editor) or nothing (from Help: every step that is on the screen)
async function runTour(part) {
  hide("mdHelp");
  let steps = [
    { el: "#drop", title: t("h1T"), text: t("h1X") },
    { el: "#projBox", title: t("projTitle"), text: t("tProj") },
    { el: "#steps", title: t("tStepsT"), text: t("tSteps") },
    { el: "#hIn", title: t("h2T"), text: t("h2X") },
    { el: "#wave", title: t("h3T"), text: t("h3X") },
    { el: '#rail [data-tab="lines"]', title: t("h4T"), text: t("h4X") },
    { el: "#capSeg", title: t("h5T"), text: t("h5X") },
    { el: '#rail [data-tab="frame"]', title: t("h6T"), text: t("h6X") },
    { el: '#rail [data-tab="bg"]', title: t("h7T"), text: t("h7X") },
    { el: "#btnSnap", title: t("snapLbl"), text: t("snapTip") },
    { el: "#homeEng", title: t("tEngT"), text: t("tEng") },
    { el: "#btnExport", title: t("h8T"), text: t("h8X") }];
  if (part === "home") steps = [{ el: "#brandHome", title: t("tHomeT"), text: t("tHome") }, ...steps.slice(0, 3), { el: "#btnSetup", title: t("tSetupT"), text: t("tSetup") }, { el: "#btnHelp", title: t("tHelpT"), text: t("tHelp") }];
  if (part === "editor") steps = steps.slice(3);
  await tour(steps, { next: t("tourNext"), back: t("tourBack"), skip: t("tourSkip"), done: t("tourDone") });
  if (part !== "home") SET.touredEd = true;
  SET.toured = true; saveSet();
}
/* first visit: the language of the app first, then the short tour of the home screen */
function welcome() {
  if (!FIRST_RUN || window.__autoDialog !== undefined || SET.toured) return;
  const mark = () => $$("#mdWelcome .wl").forEach(b => b.classList.toggle("on", b.dataset.ui === SET.ui));
  $$("#mdWelcome .wl").forEach(b => b.onclick = () => { SET.ui = b.dataset.ui; saveSet(); applyUi(); mark(); });
  mark(); show("mdWelcome");
  $("#wSkip").onclick = () => { hide("mdWelcome"); SET.toured = true; saveSet(); };
  $("#wTour").onclick = () => { hide("mdWelcome"); saveSet(); runTour("home"); };
}
$("#btnHelp").onclick = () => { renderHelp(); show("mdHelp"); };
$("#btnTour").onclick = () => runTour();
$$("#uiSw button").forEach(b => b.onclick = () => { SET.ui = b.dataset.ui; saveSet(); applyUi(); });
// the interface language is also in the header, one click away
$$("#hdrLang button").forEach(b => b.onclick = () => { SET.ui = b.dataset.ui; saveSet(); applyUi(); });
function paintLogos() { $$("[data-logo]").forEach(e => { if (!e.firstChild) e.innerHTML = LOGO(+e.dataset.logo || 30); }); }
function applyUi() {
  paintLogos();
  setUi(SET.ui);
  renderKeyBar(); $$("#hdrLang button").forEach(b => b.classList.toggle("on", b.dataset.ui === SET.ui)); document.documentElement.lang = SET.ui; applyI18n(document); paintIcons(document); enhanceRanges(document); enhanceColors(document);
  syncLangs(); syncSettings(); renderTpl(); renderRows(); renderCoverPanel(); renderCands(); updPlay(); renderFramePanel();
  if (S.video) { renderTrim(); renderSceneUi(); }
  if (!$("#mdHelp").hidden) renderHelp();
  lastKey = "\u0000"; lastCv = "";
}

/* ---------- main loop ---------- */
function tick() {
  if (S.video && S.view === "editor") {
    if (sceneActive()) paintScene(); else if (SET.view === "safe") paintView();
    const D = S.video.dur;
    let tm = ct();
    const end = S.trim ? S.trim.b : D;
    if (!vid.paused && tm >= end - 0.02) { vid.pause(); seek(end); tm = end; }
    else if (tm < -0.3 && !vid.seeking && vid.readyState > 0) { seek(0); tm = 0; }
    let cue = null;
    for (const c of S.cues) { if (tm >= c.s && tm < c.e) { cue = c; break; } }
    const key = (cue ? cue.s.toFixed(3) + "|" + cue.lines.join("/") + "|" + cue.raise + "|" + JSON.stringify(cue.own || "") : "") + "|" + S.tab;
    if (key !== lastKey) { curCue = cue; showCue(cue, !!cue && !noAnim); lastKey = key; noAnim = false; }
    const ck = S.covers.map(c => coverVisible(c, tm) ? 1 : 0).join("") + S.tab + S.sel;
    if (ck !== lastCv) { lastCv = ck; renderCovers(); }
    if (kara.length) {
      // the word starts at its real spoken time when the caption knows it, else at an estimate from the word lengths
      const p = curCue ? (tm - curCue.s) / Math.max(curCue.e - curCue.s, 0.01) : (performance.now() % 2500) / 2500, an = S.style.anim;
      let act = -1; kara.forEach((k, j) => { if (curCue && k.at != null ? tm >= k.at : p >= k.start) act = j; });
      kara.forEach((k, j) => {
        const on = j <= act, state = an === "boxhl" ? (j === act ? 2 : 0) : on ? 1 : 0;
        if (state === k.on) return; k.on = state;
        if (an === "karaoke") k.el.style.color = on ? S.style.hlColor : S.style.textColor;
        else if (an === "words") k.el.style.visibility = on ? "visible" : "hidden";
        else { k.el.classList.toggle("hlbox", state === 2); k.el.style.background = state === 2 ? S.style.hlColor : ""; k.el.style.color = state === 2 ? "#111" : S.style.textColor; }
      });
    }
    if (bgClip.el && !vid.paused) syncBg(false);
    previewSound(tm);
    // the caption's exit in the preview (the canvas export draws the same in render.js)
    { const sb = $("#sub"), out = S.style && S.style.out;
      if (out && out !== "none" && curCue) { const ex = Sc.textOut({ out, to: curCue.e }, tm); sb.style.opacity = ex.a < 1 ? ex.a.toFixed(3) : ""; sb.style.translate = ex.dy ? "0 " + (ex.dy * stage.clientHeight).toFixed(1) + "px" : ""; sb.style.scale = ex.sc !== 1 ? ex.sc.toFixed(3) : ""; }
      else if (sb.style.opacity || sb.style.scale || sb.style.translate) { sb.style.opacity = ""; sb.style.scale = ""; sb.style.translate = ""; } }
    if (!vid.paused && S.cuts && S.cuts.length) { const to = X.skipTo(tm, S.cuts); if (to != null) seek(to); }
    if (typer && typer.spans.length) {
      const c = typer.cue, n = c.s != null ? typeCount(tm - c.s, c.e - c.s, typer.spans.length) : typer.spans.length;
      typer.spans.forEach((sp, i) => { if (sp) sp.style.visibility = i < n ? "visible" : "hidden"; });
    }
    $("#tlHead").style.left = (clamp(tm, 0, D) / D * 100) + "%";
    { const [a, b] = scrubRange(); $("#time").textContent = fmt(clamp(tm - a, 0, b - a)) + " / " + fmt(b - a); } renderScrub(tm);
    if (S.tab === "lines") {
      const idx = S.segs.findIndex(g => tm >= g.s && tm < g.e);
      if (idx !== lastSeg) {
        const kids = $("#rows").children;
        if (kids[lastSeg]) kids[lastSeg].classList.remove("active");
        if (kids[idx]) { kids[idx].classList.add("active"); if (!vid.paused) kids[idx].scrollIntoView({ block: "nearest", behavior: "smooth" }); }
        lastSeg = idx;
      }
    }
  }
  requestAnimationFrame(tick);
}

/* ---------- v21: actions on the selection, the timeline tools, effects, background video, right-click menus ---------- */
// Captions: split at the playhead, delete, duplicate, merge with the next. The selected caption is the open one, else the one under the playhead.
const capAtHead = () => { const tm = ct(); return S.segs.find(g => tm >= num(g.s) && tm < num(g.e)) || null; };
const selCap = () => (S.openSeg && S.segs.includes(S.openSeg) ? S.openSeg : null) || capAtHead();
function capSplit(g = selCap()) {
  if (!g) { toast(t("nothingSel")); return; }
  const tm = ct(), i = S.segs.indexOf(g);
  if (tm <= num(g.s) + 0.2 || tm >= num(g.e) - 0.2) { toast(t("splitHint")); return; }
  const ratio = (tm - num(g.s)) / (num(g.e) - num(g.s)), sp = splitText(g.src, ratio), tr = splitText(g.tr, ratio);
  S.segs.splice(i + 1, 0, { s: +tm.toFixed(2), e: g.e, src: sp[1], tr: tr[1], raise: g.raise || 0 });
  g.e = +tm.toFixed(2); g.src = sp[0]; g.tr = tr[0]; renderRows(); changed(); snap();
}
function capDelete(g = selCap()) {
  if (!g) { toast(t("nothingSel")); return; }
  if (S.openSeg === g) S.openSeg = null;
  S.segs.splice(S.segs.indexOf(g), 1); renderRows(); changed(); snap();
}
function capDuplicate(g = selCap()) {
  if (!g) { toast(t("nothingSel")); return; }
  const i = S.segs.indexOf(g), len = num(g.e) - num(g.s), nxt = S.segs[i + 1];
  const room = (nxt ? num(nxt.s) : S.video.dur) - num(g.e);
  const c = { ...g, s: +num(g.e).toFixed(2), e: +(num(g.e) + Math.max(0.3, Math.min(len, room))).toFixed(2) };
  delete c.merging;
  if (room < 0.3) { c.s = +num(g.s).toFixed(2); c.e = +(num(g.s) + len / 2).toFixed(2); g.s = c.e; }   // no room after it: the two share its time
  S.segs.splice(i + 1, 0, c); S.segs.sort((a, b) => num(a.s) - num(b.s)); S.openSeg = c; renderRows(); changed(); snap();
}
function capMergeNext(g = selCap()) {
  const i = S.segs.indexOf(g), n = S.segs[i + 1];
  if (!g || !n) { toast(t("lastCaption")); return; }
  g.e = n.e; g.src = ((g.src || "") + " " + (n.src || "")).trim(); g.tr = ((g.tr || "") + " " + (n.tr || "")).trim();
  S.segs.splice(i + 1, 1); renderRows(); changed(); snap();
}
function dupText(id) {
  const l = S.scene.texts.find(x => x.id === id); if (!l || S.scene.texts.length >= Sc.MAX_TEXTS) return;
  const c = Sc.newText({ ...l, id: undefined, y: clamp(l.y + 0.06, 0, 1) });
  S.selText = c.id; setScene({ ...S.scene, texts: [...S.scene.texts, c] }); snap();
}
function dupCover(id) {
  const c = S.covers.find(x => x.id === id); if (!c) return;
  const n = { ...c, id: uid(), x: clamp(c.x + 0.03, 0, 1 - c.w), y: clamp(c.y + 0.03, 0, 1 - c.h) };
  S.covers.push(n); S.sel = n.id; renderCoverPanel(); renderCovers(); changed(); snap();
}
function dupSelected() {
  if (PIC_TABS.includes(S.tab) && S.selText) dupText(S.selText);
  else if (S.tab === "hide" && S.sel) dupCover(S.sel);
  else capDuplicate();
}
function delSelected() {
  if (PIC_TABS.includes(S.tab) && S.selText) deleteText(S.selText);
  else if (S.tab === "hide" && S.sel) deleteCover(S.sel);
  else capDelete();
}
$("#btnSplit").onclick = () => capSplit();
$("#btnDelSel").onclick = () => delSelected();
$("#btnDup").onclick = () => dupSelected();
const renderSnapBtn = () => { const on = SET.snap !== false; $("#btnSnap").classList.toggle("on", on); $("#btnSnap").setAttribute("aria-pressed", String(on)); };
$("#btnSnap").onclick = () => { SET.snap = SET.snap === false; saveSet(); renderSnapBtn(); };
renderSnapBtn();

// Timeline zoom: the timeline gets wider inside its scroll box; Ctrl + wheel zooms around the mouse.
let tlZ = 1;
// the longer the recording, the further the timeline can be zoomed in (about 15 s across the whole width at most)
const tlZoomMax = () => clamp(S.video ? S.video.dur / 15 : 8, 8, 60);
let zoomRaf = 0;
const redrawSoon = () => { if (zoomRaf) return; zoomRaf = requestAnimationFrame(() => { zoomRaf = 0; drawWave(); drawFilm(); renderRuler(); }); };
// how much time the visible part of the timeline shows, in words a person reads at a glance: "12 s", "1 min 30 s"
const spanTxt = x => x < 10 ? x.toFixed(1).replace(".", ",") + " s" : x < 60 ? Math.round(x) + " s" : Math.floor(x / 60) + " min" + (Math.round(x % 60) ? " " + Math.round(x % 60) + " s" : "");
function setTlZoom(z, atX) {
  const box = $("#tlScroll"), tl = $("#tl"), old = tlZ;
  $("#tlZoom").max = tlZoomMax(); $("#tlZoom").step = "any";
  tlZ = clamp(+z || 1, 1, tlZoomMax()); $("#tlZoom").value = tlZ; $("#tlZoomV").textContent = S.video ? t("zoomSpan", spanTxt(S.video.dur / tlZ)) : "";
  const ref = atX == null ? box.clientWidth / 2 : atX, frac = (box.scrollLeft + ref) / Math.max(1, tl.clientWidth);
  tl.style.width = (tlZ * 100) + "%";
  if (tlZ !== old) { box.scrollLeft = frac * tl.clientWidth - ref; redrawSoon(); }
  $("#tlZoomIn").disabled = tlZ >= tlZoomMax() - 1e-6; $("#tlZoomOut").disabled = tlZ <= 1 + 1e-6;
}
$("#tlZoom").oninput = e => setTlZoom(e.target.value);
// A clip opens zoomed in on its own part (the rest of the recording is to the left and right, ready to drag into).
function zoomToTrim() {
  if (!S.video || !S.trim || S.view !== "editor") return;
  const D = S.video.dur, len = Math.max(1, S.trim.b - S.trim.a);
  setTlZoom(D / (len * 1.35));
  const box = $("#tlScroll"), tl = $("#tl");
  box.scrollLeft = ((S.trim.a + S.trim.b) / 2) / D * tl.clientWidth - box.clientWidth / 2;
}
$("#tlCut").onclick = () => setCutMode(!S.cutMode);
$("#tlZoomIn").onclick = () => setTlZoom(tlZ * 1.5);
$("#tlZoomOut").onclick = () => setTlZoom(tlZ / 1.5);
$("#tlScroll").addEventListener("wheel", e => {
  if (!(e.ctrlKey || e.metaKey)) return;
  e.preventDefault();
  const r = $("#tlScroll").getBoundingClientRect();
  setTlZoom(tlZ * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX - r.left);
}, { passive: false });

// Effects: colour filter, strength, camera move, and the animation of the captions (the same choice as in the style panel).
const FLT_NAMES = { none: "fltNone", bright: "fltBright", vivid: "fltVivid", warm: "fltWarm", cool: "fltCool", bw: "fltBw", film: "fltFilm", fade: "fltFade", vintage: "fltVintage", teal: "fltTeal", noir: "fltNoir", dream: "fltDream", punch: "fltPunch", sunset: "fltSunset" };
const CAP_ANIMS = [["none", "an2None"], ["pop", "an2Pop"], ["fade", "an2Fade"], ["slide", "an2Slide"], ["bounce", "an2Bounce"], ["zoom", "an2Zoom"], ["karaoke", "an2Kara"], ["words", "an2Words"], ["boxhl", "an2Box"], ["type", "an2Type"], ["slam", "an2Slam"], ["shake", "an2Shake"], ["rise", "an2Rise"]];
function renderFxPanel() {
  if (!S.video || !S.scene) return;
  const fx = S.scene.fx || Sc.cleanFx(null);
  const fb = $("#fxFilters"); fb.innerHTML = "";
  for (const id of Sc.FILTER_IDS) {
    const b = document.createElement("button"); b.className = "tile" + (fx.filter === id ? " on" : ""); b.dataset.flt = id;
    b.innerHTML = '<span class="sw"></span><span></span>';
    b.firstChild.style.filter = Sc.filterCss(id, 1) || "none"; b.lastChild.textContent = t(FLT_NAMES[id]);
    fb.appendChild(b);
  }
  $("#fxAmt").value = fx.amt; $("#fxAmtV").textContent = Math.round(fx.amt * 100) + "%"; $("#fxAmt").disabled = fx.filter === "none";
  $$("#fxKb button").forEach(b => b.classList.toggle("on", b.dataset.kb === fx.kb));
  renderVidFx();
}
// captions get the same exit animations as titles
function renderCapOut() {
  const box = $("#capOutT"); if (!box || !S.style) return; box.innerHTML = "";
  for (const [id, name] of M_titleanims.TX_OUT) {
    const b = document.createElement("button"); b.className = "tile sm" + ((S.style.out || "none") === id ? " on" : ""); b.dataset.co = id;
    b.innerHTML = '<span class="sw anv anv-' + (id === "down" ? "slide" : id) + ' rev"><span>Ab</span><span>cd</span></span><span></span>'; b.lastChild.textContent = t(name);
    box.appendChild(b);
  }
}
$("#capOutT").onclick = e => { const b = e.target.closest("[data-co]"); if (!b) return; S.style.out = b.dataset.co; syncLook(); changed(); snap(); renderCapOut(); toast(t("capOutSet"), 2500, "capout"); };
function renderAnimTiles() {
  renderCapOut();
  const ab = $("#fxAnims"); if (!ab || !S.style) return; ab.innerHTML = "";
  for (const [id, key] of CAP_ANIMS) {
    const b = document.createElement("button"); b.className = "tile" + ((S.style.anim || "none") === id ? " on" : ""); b.dataset.anim = id;
    // every tile plays its own animation, so the choice is seen, not read
    b.innerHTML = '<span class="sw anv anv-' + id + '"><span>Ab</span><span>cd</span><span>ef</span></span><span></span>'; b.lastChild.textContent = t(key);
    ab.appendChild(b);
  }
}
const setFx = (k, v) => { setScene({ ...S.scene, fx: { ...(S.scene.fx || {}), [k]: v } }, false); renderFxPanel(); };
$("#fxFilters").onclick = e => { const b = e.target.closest("[data-flt]"); if (b) { setFx("filter", b.dataset.flt); snap(); } };
$("#fxAmt").oninput = e => setFx("amt", num(e.target.value));
$("#fxAmt").onchange = () => snap();
$$("#fxKb button").forEach(b => b.onclick = () => { setFx("kb", b.dataset.kb); snap(); });
$("#fxAnims").onclick = e => {
  const b = e.target.closest("[data-anim]"); if (!b) return;
  S.style.anim = b.dataset.anim; syncLook(); changed(); snap(); renderAnimTiles();
  lastKey = "\u0000"; noAnim = false;                 // show the new animation at once
  if (!capAtHead() && S.segs[0]) seek(num(S.segs[0].s) + 0.01);
};

// Hovering a tile shows its choice on the video itself for a moment (the tile alone is small): the real setting changes
// only on a click. The setting is put back when the mouse leaves, and before the click is handled.
function hoverTry(box, sel, apply) {
  let undoFn = null;
  const back = () => { if (undoFn) { const u = undoFn; undoFn = null; u(); lastKey = "\u0000"; noAnim = false; pvDirty = true; } };
  box.addEventListener("pointerover", e => {
    const b = e.target.closest(sel); if (!b || !S.video || S.busy) return;
    back(); undoFn = apply(b); lastKey = "\u0000"; noAnim = false; pvDirty = true;
  });
  box.addEventListener("pointerleave", back);
  box.addEventListener("pointerdown", back, true);
}
hoverTry($("#quickBtns"), "[data-q]", b => { const prev = { ...S.style }; Object.assign(S.style, PRESETS[b.dataset.q] || {}); return () => { for (const k of Object.keys(S.style)) if (!(k in prev)) delete S.style[k]; Object.assign(S.style, prev); }; });
hoverTry($("#fxAnims"), "[data-anim]", b => { const prev = S.style.anim; S.style.anim = b.dataset.anim; return () => { S.style.anim = prev; }; });
hoverTry($("#capOutT"), "[data-co]", b => { const prev = S.style.out; S.style.out = b.dataset.co; return () => { S.style.out = prev; }; });
const tryFx = (b, k, v) => { const prev = S.scene; S.scene = { ...S.scene, fx: { ...(S.scene.fx || {}), [k]: v } }; return () => { S.scene = prev; }; };
hoverTry($("#fxFilters"), "[data-flt]", b => tryFx(b, "filter", b.dataset.flt));
hoverTry($("#fxTiles"), "[data-fx]", b => tryFx(b, b.dataset.fx, b.dataset.fx === "bars" ? true : ((S.scene.fx || {})[b.dataset.fx] > 0 ? 0 : 0.8)));
// Background: a picture, the same video blurred, a plain colour, or another video that loops without sound.
// A dropped video is not kept in the browser (too large): after a reload the panel asks for it again.
const bgClip = { el: null, name: "", url: "" };
function setBgVideoFile(f) {
  if (bgClip.url) URL.revokeObjectURL(bgClip.url);
  const el = document.createElement("video");
  el.muted = true; el.loop = true; el.playsInline = true; el.preload = "auto";
  bgClip.url = URL.createObjectURL(f); bgClip.name = f.name; bgClip.el = el; el.src = bgClip.url;
  el.addEventListener("loadeddata", () => { pvDirty = true; pvT = -1; syncBg(true); });
  let sc = S.scene; if (sc.format === "original") sc = Sc.withFormat(sc, "9:16", S.video.w, S.video.h);
  setScene({ ...sc, bg: { ...sc.bg, type: "clip", clip: f.name.slice(0, 200) } }); snap();
  toast(t("bgSet"), 2500);
}
function setBgFile(f) {
  if (!f || !S.video) return;
  if (/^video\//.test(f.type)) { setBgVideoFile(f); return; }
  if (!/^image\//.test(f.type)) { toast(t("notMedia")); return; }
  if (S.scene.format === "original") setScene(Sc.withFormat(S.scene, "9:16", S.video.w, S.video.h), false);
  S.imgFor = "bg";
  const dt = new DataTransfer(); dt.items.add(f); $("#imgInput").files = dt.files; $("#imgInput").onchange({ target: $("#imgInput") });
  toast(t("bgSet"), 2500);
}
// The background video follows the clip: it plays and stops with it and is put back in place when it drifts.
/* ---------- what the video box shows: the recording, or a picture or another video in its place (the sound stays the recording's) ---------- */
const mainMedia = { el: null, kind: "", url: "", name: "", img: "" };
function mainEl() {
  const m = S.scene && S.scene.main; if (!m || m.type === "video") return null;
  if (m.type === "image") {
    if (mainMedia.kind !== "image" || mainMedia.img !== m.img) { const im = new Image(); im.src = m.img; Object.assign(mainMedia, { el: im, kind: "image", img: m.img }); im.onload = () => { pvDirty = true; }; }
    return mainMedia.el;
  }
  return mainMedia.kind === "clip" ? mainMedia.el : null;
}
function syncMain(force, at) {
  const el = mainMedia.el; if (!el || mainMedia.kind !== "clip" || !S.scene || !S.scene.main || S.scene.main.type !== "clip" || !(el.duration > 0)) return;
  const want = ((at != null ? at : ct()) % el.duration + el.duration) % el.duration;
  if (force || Math.abs(el.currentTime - want) > 0.3) { try { el.currentTime = want; } catch (e) {} }
}
vid.addEventListener("play", () => { if (mainMedia.kind === "clip" && S.scene && S.scene.main && S.scene.main.type === "clip") { syncMain(true); mainMedia.el.play().catch(() => {}); } });
vid.addEventListener("pause", () => { if (mainMedia.kind === "clip") mainMedia.el.pause(); });
vid.addEventListener("seeked", () => syncMain(true));
function renderMainPick() {
  const m = (S.scene && S.scene.main) || { type: "video" };
  $$("#mainPick .mpc").forEach(b => b.classList.toggle("on", (b.dataset.main === "video") === (m.type === "video")));
  const lost = m.type === "clip" && mainMedia.kind !== "clip";
  $("#mainNow").textContent = m.type === "video" ? t("mainNowVideo") : lost ? t("mainLost", m.name) : t("mainNowMedia", m.name || t("elImage"));
}
async function setMainFile(f) {
  if (/^video\//.test(f.type)) {
    if (mainMedia.url) URL.revokeObjectURL(mainMedia.url);
    const el = document.createElement("video"); el.muted = true; el.loop = true; el.playsInline = true; el.preload = "auto";
    const url = URL.createObjectURL(f); el.src = url;
    await new Promise(r => { el.onloadeddata = r; el.onerror = r; setTimeout(r, 8000); });
    Object.assign(mainMedia, { el, kind: "clip", url, name: f.name, img: "" });
    setScene({ ...S.scene, main: { type: "clip", name: f.name }, hideVideo: false });
  } else {
    // a picture is made smaller (at most 1600 px) and kept in the project
    const bmp = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    let url = c.toDataURL("image/jpeg", 0.9); if (f.type === "image/png") { const p = c.toDataURL("image/png"); if (p.length < 2400000) url = p; }
    setScene({ ...S.scene, main: { type: "image", img: url, name: f.name }, hideVideo: false });
  }
  // the box takes the shape of the new picture, so nothing is stretched or cut
  snap(); renderMainPick(); renderHideState(); renderTimeline(); toast(t("mainSet"), 5000);
}
$("#mainPick").onclick = e => {
  const b = e.target.closest("[data-main]"); if (!b) return;
  if (b.dataset.main === "media") { $("#mainFileIn").click(); return; }
  setScene({ ...S.scene, main: { type: "video" } }); snap(); renderMainPick(); toast(t("mainBack"), 3000);
};
$("#mainFileIn").onchange = e => { const f = e.target.files[0]; e.target.value = ""; if (f) setMainFile(f).catch(() => toast(t("elBad"), 4000)); };
function syncBg(force, at) {
  const el = bgClip.el; if (!el || !S.scene || S.scene.bg.type !== "clip" || !(el.duration > 0)) return;
  const want = ((at != null ? at : ct()) % el.duration + el.duration) % el.duration;
  if (force || Math.abs(el.currentTime - want) > 0.3) { try { el.currentTime = want; } catch (e) {} }
}
vid.addEventListener("play", () => { if (bgClip.el && S.scene && S.scene.bg.type === "clip") { syncBg(true); bgClip.el.play().catch(() => {}); } });
vid.addEventListener("pause", () => { if (bgClip.el) bgClip.el.pause(); });
vid.addEventListener("seeked", () => syncBg(true));
$("#bgDrop").onclick = () => $("#bgFileIn").click();
$("#bgDrop").onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("#bgFileIn").click(); } };
$("#bgFileIn").onchange = e => { const f = e.target.files[0]; e.target.value = ""; if (f) setBgFile(f); };
for (const el of [$("#bgDrop"), stage]) {
  el.addEventListener("dragover", e => {
    if (!S.video || S.view !== "editor" || !e.dataTransfer || ![...e.dataTransfer.types].includes("Files")) return;
    e.preventDefault(); e.stopPropagation(); el.classList.add(el === stage ? "dropping" : "over");
    if (el === stage) stage.dataset.drop = t("bgDropT");
  });
  el.addEventListener("dragleave", () => el.classList.remove("dropping", "over"));
  el.addEventListener("drop", e => {
    el.classList.remove("dropping", "over");
    if (!S.video || S.view !== "editor") return;
    const f = e.dataTransfer && e.dataTransfer.files[0]; if (!f) return;
    e.preventDefault(); e.stopPropagation(); setBgFile(f);
  });
}

// The video can be hidden: its sound stays, the picture is the background with the texts and captions (for example a lecture poster).
function toggleHideVideo(on = !(S.scene && S.scene.hideVideo)) {
  if (!S.video || !S.scene) return;
  let sc = S.scene;
  if (on && sc.format === "original") sc = Sc.withFormat(sc, "9:16", S.video.w, S.video.h);
  setScene({ ...sc, hideVideo: on }); snap(); renderSceneUi(); renderHideState(); renderTimeline();
  toast(t(on ? "videoHidden" : "videoShown"), 3000);
}
$("#hideVid").onchange = e => toggleHideVideo(e.target.checked);

// Right-click menus: the same actions as the buttons, where the mouse already is.
function ctxMenu(ev, items) {
  ev.preventDefault(); ev.stopPropagation();
  closeCtx();
  const m = document.createElement("div"); m.className = "ctxmenu"; m.id = "ctxMenu"; m.setAttribute("role", "menu");
  for (const it of items) {
    if (it === "-") { m.appendChild(document.createElement("hr")); continue; }
    const b = document.createElement("button"); b.setAttribute("role", "menuitem"); if (it.bad) b.className = "bad";
    b.innerHTML = icon(it.ic, 16) + "<span></span>" + (it.k ? '<span class="k"></span>' : "");
    b.children[1].textContent = t(it.label); if (it.k) b.lastChild.textContent = it.k;
    b.onclick = () => { closeCtx(); it.run(); };
    m.appendChild(b);
  }
  document.body.appendChild(m);
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.min(ev.clientX, innerWidth - w - 8) + "px"; m.style.top = Math.min(ev.clientY, innerHeight - h - 8) + "px";
  const first = m.querySelector("button"); if (first) first.focus();
}
function closeCtx() { const m = $("#ctxMenu"); if (m) m.remove(); }
window.addEventListener("pointerdown", e => { if (!e.target.closest("#ctxMenu")) closeCtx(); }, true);
window.addEventListener("keydown", e => { if (e.key === "Escape") closeCtx(); });
window.addEventListener("blur", closeCtx);
const capItems = g => [
  { ic: "edit", label: "cmEdit", k: "", run: () => { switchTab("lines"); openRow(g, true); const r = $("#rows .row.open [data-f=tr]"); if (r) r.focus(); } },
  { ic: "style", label: "cmStyle", run: () => switchTab("look") },
  { ic: "fx", label: "cmAnim", run: () => switchTab("fx") },
  { ic: "split", label: "cmSplit", k: "S", run: () => capSplit(g) },
  { ic: "copy", label: "cmDup", k: "Ctrl+D", run: () => capDuplicate(g) },
  { ic: "mergeN", label: "cmMergeNext", run: () => capMergeNext(g) },
  { ic: "center", label: "cmCenter", run: () => capReset() },
  "-",
  { ic: "trash", label: "cmDel", k: "Del", bad: true, run: () => capDelete(g) },
];
const textItems = id => [
  { ic: "edit", label: "cmEdit", run: () => { S.selText = id; switchTab("text"); const x = $("#txText"); if (x) { x.focus(); x.select(); } } },
  { ic: "fx", label: "cmAnim", run: () => { S.selText = id; switchTab("text"); const a = $("#txAnim"); if (a) a.focus(); } },
  { ic: "copy", label: "cmDup", k: "Ctrl+D", run: () => dupText(id) },
  "-",
  { ic: "trash", label: "cmDel", k: "Del", bad: true, run: () => deleteText(id) },
];
const pictureItems = () => [
  { ic: "swap", label: "cmBgReplace", run: () => $("#bgFileIn").click() },
  { ic: "blur", label: "cmBgBlur", run: () => { let sc = S.scene; if (sc.format === "original") sc = Sc.withFormat(sc, "9:16", S.video.w, S.video.h); setScene({ ...sc, bg: { ...sc.bg, type: "video" } }); snap(); } },
  { ic: "square", label: "cmBgColor", run: () => { setScene({ ...S.scene, bg: { ...S.scene.bg, type: "color" } }); snap(); switchTab("bg"); } },
  { ic: "trash", label: "cmBgRemove", bad: true, run: () => { setScene({ ...S.scene, bg: { ...S.scene.bg, type: "color", color: "#000000" } }); snap(); } },
  "-",
  { ic: "film", label: S.scene && S.scene.hideVideo ? "cmShowVideo" : "cmHideVideo", run: () => toggleHideVideo() },
  { ic: "film", label: "cmVideoFit", run: () => { if (S.scene.format !== "original") { $("#bxFit").click(); } } },
  { ic: "film", label: "cmVideoFill", run: () => { if (S.scene.format !== "original") { $("#bxFill").click(); } } },
  { ic: "fx", label: "cmFx", run: () => switchTab("fx") },
  "-",
  { ic: "text", label: "cmAddText", run: () => { switchTab("text"); addText(); } },
  { ic: "plus", label: "cmAddCap", run: () => { switchTab("lines"); $("#btnAdd").click(); } },
];
stage.addEventListener("contextmenu", e => {
  if (!S.video || S.busy) return;
  if (e.target.closest("#subWrap")) { const g = capAtHead() || S.openSeg; if (g) { ctxMenu(e, capItems(g)); return; } }
  const tx = e.target.closest(".bx.text"); if (tx) { S.selText = tx.dataset.id; renderSceneUi(); ctxMenu(e, textItems(tx.dataset.id)); return; }
  const cv = e.target.closest("#covers .cv[data-id]");
  if (cv && S.tab === "hide") { const id = cv.dataset.id; ctxMenu(e, [{ ic: "copy", label: "cmDup", k: "Ctrl+D", run: () => dupCover(id) }, "-", { ic: "trash", label: "cmDel", k: "Del", bad: true, run: () => deleteCover(id) }]); return; }
  ctxMenu(e, pictureItems());
});
$("#tlBlocks").addEventListener("contextmenu", e => {
  const b = e.target.closest(".tlb"); if (!b || !S.video) return;
  if (b.classList.contains("cap")) { const g = S.segs[+b.dataset.i]; if (g) { S.openSeg = g; renderTimeline(); ctxMenu(e, capItems(g)); } }
  else if (b.dataset.tx) { S.selText = b.dataset.tx; ctxMenu(e, textItems(b.dataset.tx)); }
  else if (b.dataset.cov) { const id = b.dataset.cov; S.sel = id; ctxMenu(e, [{ ic: "edit", label: "cmEdit", run: () => { switchTab("hide"); renderCoverPanel(); } }, { ic: "copy", label: "cmDup", run: () => dupCover(id) }, "-", { ic: "trash", label: "cmDel", bad: true, run: () => deleteCover(id) }]); }
  else if (b.dataset.fx) { S.selFx = b.dataset.fx; renderTimeline(); ctxMenu(e, M_fxtrack.items(b.dataset.fx)); }
  else if (b.dataset.av) ctxMenu(e, avItems(b.dataset.av));
});

// The keys of the editor as small key caps under the timeline; a right click is named too, since it opens the most options
const KEYS = [["Space", "kbPlay"], ["S", "kbSplit"], ["Del", "kbDel"], ["Ctrl+Z", "kbUndo"], ["I · O", "kbInOut"], ["kbRight", "kbMore"]];
function renderKeyBar() {
  const bar = $("#keyBar"); if (!bar) return; bar.innerHTML = "";
  bar.hidden = SET.hideKeys === true;
  for (const [k, what] of KEYS) {
    const d = document.createElement("span"); d.className = "kb1";
    const cap = document.createElement("kbd"); cap.textContent = k.startsWith("kb") ? t(k) : k === "Space" ? t("kbSpace") : k;
    const w = document.createElement("span"); w.textContent = t(what); d.append(cap, w); bar.appendChild(d);
  }
  const x = document.createElement("button"); x.className = "kbx"; x.textContent = "×"; x.title = t("kbHide");
  x.onclick = () => { SET.hideKeys = true; saveSet(); renderKeyBar(); toast(t("kbHidden"), 4000); };
  bar.appendChild(x);
}
// What is picked now (a caption, a title, an element, an effect, a cover-up or the video), shown in the toolbar; a click opens
// the same menu as a right click, so every option can also be found without one
function pickNow() {
  if (!S.video) return null;
  const P = S.lastPick;
  if (P === "cap" && S.openSeg && S.segs.includes(S.openSeg)) return { kind: "pkCap", name: S.openSeg.tr || S.openSeg.src || "", items: () => capItems(S.openSeg) };
  if (P === "text" && S.selText) { const l = (S.scene.texts || []).find(x => x.id === S.selText); if (l) return { kind: l.kind === "text" ? "pkText" : "pkEl", name: l.kind === "text" ? l.text : t(l.kind === "image" ? "elImage" : "el_" + l.st), items: () => textItems(l.id) }; }
  if (P === "fx" && S.selFx && M_fxtrack.spans().some(x => x.k === S.selFx)) return { kind: "pkFx", name: M_fxtrack.name(S.selFx), items: () => M_fxtrack.items(S.selFx) };
  if (P === "cover" && S.sel && S.covers.some(c => c.id === S.sel)) { const id = S.sel; return { kind: "pkCover", name: "", items: () => [{ ic: "copy", label: "cmDup", run: () => dupCover(id) }, "-", { ic: "trash", label: "cmDel", bad: true, run: () => deleteCover(id) }] }; }
  if (P === "main" && S.selMain) return { kind: "pkMain", name: "", items: () => [...pictureItems(), "-", { ic: "trash", label: "cmMainDel", k: "Del", bad: true, run: () => deleteMain() }] };
  return null;
}
function renderSelChip() {
  const c = $("#selChip"); if (!c) return;
  const p = pickNow(); c.hidden = !p; if (!p) return;
  $("#selKind").textContent = t(p.kind); $("#selName").textContent = p.name ? String(p.name).slice(0, 40) : "";
}
$("#selChip").onclick = e => { const p = pickNow(); if (!p) return; const r = e.currentTarget.getBoundingClientRect(); ctxMenu({ preventDefault() {}, stopPropagation() {}, clientX: r.left, clientY: r.bottom + 4 }, p.items()); };
// the Video and Sound rows of the timeline
const avItems = k => k === "pic" ? [
  { ic: S.scene && S.scene.hideVideo ? "eye" : "eyeoff", label: S.scene && S.scene.hideVideo ? "cmShowVideo" : "cmHideVideo", run: () => toggleHideVideo() },
  { ic: "image", label: "cmMainMedia", run: () => { switchTab("frame"); $("#mainFileIn").click(); } },
  { ic: "frameck", label: "cmCrop", run: () => switchTab("frame") },
  { ic: "fx", label: "cmFx", run: () => switchTab("fx") },
  ...(S.av && S.av.pic ? [{ ic: "reset", label: "cmWhole", run: () => { S.av = AF.cleanAv({ ...S.av, pic: null }); changed(); snap(); renderTimeline(); } }] : []),
] : [
  { ic: "music", label: S.av && S.av.gain === 0 ? "auUnmute" : "auMute", run: () => { switchTab("audio"); $("#auMute").click(); } },
  { ic: "music", label: "cmSound", run: () => switchTab("audio") },
  { ic: "plus", label: "cmAddMusic", run: () => { switchTab("audio"); const b = $("#auMusicIn"); if (b) b.click(); } },
  ...(S.av && (S.av.aud || S.av.shift) ? [{ ic: "reset", label: "cmWhole", run: () => { S.av = AF.cleanAv({ ...S.av, aud: null, shift: 0 }); changed(); snap(); renderTimeline(); } }] : []),
];
// Delete on the video in the frame: a picture or another video put in its place goes, and the recording comes back;
// the recording itself is hidden (its sound stays), and the Video panel opens at the place to choose what comes instead
function deleteMain() {
  if (!S.video || !S.scene) return;
  if (S.scene.main && S.scene.main.type !== "video") { setScene({ ...S.scene, main: { type: "video" } }); snap(); renderMainPick(); toast(t("mainBack"), 3000); return; }
  if (!S.scene.hideVideo) toggleHideVideo(true);
  switchTab("frame");
  const mp = $("#mainPick"); if (mp) { mp.scrollIntoView({ block: "center", behavior: "smooth" }); mp.classList.remove("flash"); void mp.offsetWidth; mp.classList.add("flash"); }
  toast(t("mainDeleted"), 6000, "del");
}
// The steps in the header are buttons: back to the start (or the clip list), the editor, the export.
$("#stepOpen").onclick = () => { if (S.view === "editor") { saveNow(); vid.pause(); if (S.video && S.video.windowed && S.full) enterClips(S.full); else if (S.full) showView("choose"); else showView("home"); } else if (S.view === "home") $("#btnOpen").click(); else showView("home"); };
$("#stepEdit").onclick = () => { if (S.video && S.view !== "editor") { showView("editor"); fit(); } };
function renderSteps() { $("#stepEdit").disabled = !S.video && !S.lastEd; $("#stepExport").disabled = S.view !== "editor" || !S.video || $("#btnExport").disabled; }
$("#stepExport").onclick = () => { if (S.view === "editor" && !$("#btnExport").disabled) $("#btnExport").click(); };

// the Sound panel: volume, fades, evening out, mute, and M_sound.music under the voice (rules in fea: moved to panels/sound.js
function finishSound(...a) { return M_sound.finishSound(...a); }
function previewSound(...a) { return M_sound.previewSound(...a); }
function renderAudioPanel(...a) { return M_sound.renderAudioPanel(...a); }
// crop: the edges of the recording cut away (Video panel): moved to panels/crop.js
function renderCropPanel(...a) { return M_crop.renderCropPanel(...a); }
// effects of the picture: in and out animations, vignette, grain, shake: moved to panels/effects.js
function renderVidFx(...a) { return M_effects.renderVidFx(...a); }
// titles: animation in and out as moving tiles: moved to panels/titleanims.js
function renderTextAnimTiles(...a) { return M_titleanims.renderTextAnimTiles(...a); }
// Elements: animated stickers and your own picture (stickers.js draws them): moved to panels/elements.js
function renderElements(...a) { return M_elements.renderElements(...a); }
/* ---------- the panels that live in their own files (panels/*.js) get what they need ---------- */
let M_sound, M_crop, M_effects, M_titleanims, M_elements, M_languages, M_aicard, M_fxtrack;
const PANEL_DEPS = { $, $$, AF, C, S, SET, STICKERS, STICKER_TEXT, Sc, changed, clamp, confirmBox, ct, drawElement, editText, fixTexts, imageFor, langName, num, openSetup, polishTr, previewFx, readSound, renderRows, renderTimeline, reportError, runJob, seek, setFx, setScene, snap, srcCode, switchTab, t, toast, translateAll, vid };
M_sound = init_sound(PANEL_DEPS);
M_crop = init_crop(PANEL_DEPS);
M_effects = init_effects(PANEL_DEPS);
M_titleanims = init_titleanims(PANEL_DEPS);
M_elements = init_elements(PANEL_DEPS);
M_languages = init_languages(PANEL_DEPS);
M_aicard = init_aicard(PANEL_DEPS);
M_fxtrack = init_fxtrack({ ...PANEL_DEPS, trackPointer, FLT_NAMES, effects: M_effects });

// the font fields get a picker that shows every font in its own letters
fontPicker($("#txFont"), { t, onPick: () => { lastKey = "\u0000"; pvDirty = true; } });
fontPicker($("#lkFont"), { t, onPick: () => { lastKey = "\u0000"; pvDirty = true; } });
// Quick tools over the preview: the most used actions one click away, without looking for the right panel first
const openAcc = name => { const d = document.querySelector('details[data-acc="' + name + '"]'); if (d) { d.open = true; d.scrollIntoView({ block: "start", behavior: "smooth" }); d.classList.remove("flash"); void d.offsetWidth; d.classList.add("flash"); } };
$("#qTools").onclick = e => {
  const b = e.target.closest("[data-q]"); if (!b || !S.video || S.busy) return;
  const q = b.dataset.q;
  if (q === "crop") { switchTab("frame"); setTimeout(() => openAcc("crop"), 30); }
  else if (q === "fit" || q === "fill") { if (S.scene.format === "original") { toast(t("qNeedFmt"), 4000); switchTab("frame"); setTimeout(() => openAcc("format"), 30); } else $(q === "fit" ? "#bxFit" : "#bxFill").click(); }
  else if (q === "hide") toggleHideVideo();
  else if (q === "text") { switchTab("text"); addText(); }
  else if (q === "el") switchTab("elements");
  else if (q === "fx") switchTab("fx");
  else if (q === "bg") switchTab("bg");
  else if (q === "blur") switchTab("hide");
};
// the other videos of the page get the app's own player
const PV = makePlayer($("#pvid"), { icon, fmt, t });
makePlayer($("#clipVid"), { icon, fmt, t }); makePlayer($("#exPlay"), { icon, fmt, t });
/* ---------- inside the v30 app ----------
   The new app (React, src/) shows this editor in a frame at /editor. It sends a file to open and the interface language;
   this editor tells it when it is ready and when a project is saved (the new app then saves it, encrypted, to the account). */
const EMBEDDED = new URLSearchParams(location.search).has("embedded") && window.parent !== window;
// the plan's export rules, sent by the app (src/lib/session.tsx): a watermark on exported videos when the plan has one
const PLAN = { watermark: false };
function toParent(msg) { if (EMBEDDED) { try { window.parent.postMessage(msg, location.origin); } catch (e) { /* no parent */ } } }
if (EMBEDDED) {
  document.body.classList.add("embedded");
  window.addEventListener("message", e => {
    if (e.origin !== location.origin || !e.data || typeof e.data !== "object") return;
    const m = e.data;
    if (m.type === "open-file" && m.file instanceof File) openFile(m.file);
    if (m.type === "lang" && (m.lang === "bs" || m.lang === "en") && m.lang !== SET.ui) { SET.ui = m.lang; saveSet(); applyUi(); }
    if (m.type === "plan" && m.plan && typeof m.plan === "object") PLAN.watermark = m.plan.watermark === true;
    if (m.type === "project" && typeof m.key === "string" && m.key.startsWith("ss3:") && typeof m.raw === "string") store.set(m.key, m.raw);
  });
}
/* ---------- start ---------- */
syncLangs(); applyUi(); NAV.pop = true; showView("home"); NAV.pop = false;
requestAnimationFrame(tick);
// first visit: the language and the short tour (the setup guide for keys stays under Priprema in the header)
// inside the v30 app the language comes from the app, so the welcome window is not shown there
if (FIRST_RUN && !EMBEDDED) welcome();
else if (!SET.setupDone && !SET.groqKey && !SET.gkey) openSetup();
toParent({ type: "ready" });
