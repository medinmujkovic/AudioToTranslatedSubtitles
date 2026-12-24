// Runs Whisper inside the browser (a separate thread, so the page stays responsive).
// Library: transformers.js, loaded from jsDelivr. Models: Hugging Face (onnx-community/*_timestamped).
import { pipeline, Tensor, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";
import { splitAudio } from "./core.js";

const MODELS = {
  tiny: "onnx-community/whisper-tiny_timestamped",
  base: "onnx-community/whisper-base_timestamped",
  small: "onnx-community/whisper-small_timestamped",
};
let asr = null, loadedKey = "", usedDevice = "";

const post = (m, transfer) => self.postMessage(m, transfer || []);

async function load(size, device, host) {
  if (host) env.remoteHost = host.replace(/\/+$/, "") + "/";
  const key = size + "|" + device;
  if (asr && loadedKey === key) { post({ type: "loaded", device: usedDevice }); return; }
  asr = null;
  const files = {};
  const progress_callback = p => {
    if (p && p.status === "progress" && p.total) {
      files[p.file] = { loaded: p.loaded, total: p.total };
      let l = 0, t = 0;
      for (const f of Object.values(files)) { l += f.loaded; t += f.total; }
      post({ type: "progress", stage: "download", pct: t ? l / t : 0, mb: Math.round(t / 1048576) });
    }
  };
  const hasGpu = typeof navigator !== "undefined" && "gpu" in navigator;
  // the graphics card is used only when it is chosen explicitly: on weak laptops it can freeze the whole computer
  const wantGpu = device === "webgpu" && hasGpu;
  const attempts = [];
  if (wantGpu) {
    attempts.push({ device: "webgpu", dtype: { encoder_model: "fp32", decoder_model_merged: "q4" } });
    attempts.push({ device: "webgpu", dtype: { encoder_model: "fp32", decoder_model_merged: "fp32" } });
  }
  attempts.push({ device: "wasm", dtype: "q8" });
  attempts.push({ device: "wasm", dtype: "fp32" });
  const errs = [];
  for (const a of attempts) {
    try {
      asr = await pipeline("automatic-speech-recognition", MODELS[size] || MODELS.base, { ...a, progress_callback });
      usedDevice = a.device; loadedKey = key;
      post({ type: "loaded", device: usedDevice });
      return;
    } catch (e) { errs.push(`${a.device}/${typeof a.dtype === "string" ? a.dtype : a.dtype.decoder_model_merged}: ${e && e.message ? e.message : e}`); asr = null; }
  }
  throw new Error("Model se nije mogao učitati.\n" + errs.join("\n"));
}

// Whisper language detection: one decoder step, then the highest language token wins.
// transformers.js 4.x has no detection of its own (it silently assumes English), so it is done here.
async function detect(audio) {
  const sr = 16000;
  const start = Math.min(5 * sr, Math.floor(audio.length * 0.1));
  const seg = audio.subarray(start, Math.min(audio.length, start + 30 * sr));
  const feats = await asr.processor(seg);
  const gc = asr.model.generation_config;
  const sot = gc.decoder_start_token_id;
  const dec = new Tensor("int64", BigInt64Array.from([BigInt(sot)]), [1, 1]);
  const out = await asr.model({ input_features: feats.input_features, decoder_input_ids: dec });
  const lg = out.logits;
  const data = typeof lg.getData === "function" ? await lg.getData() : lg.data;
  const V = lg.dims[lg.dims.length - 1];
  const off = data.length - V;
  const scores = {};
  for (const [tok, id] of Object.entries(gc.lang_to_id || {})) scores[tok.replace(/^<\|/, "").replace(/\|>$/, "")] = data[off + id];
  if (!Object.keys(scores).length) throw new Error("Nema tablice jezika u modelu.");
  return scores;
}

function rms(a, s, e) {
  let t = 0, n = 0;
  for (let i = s; i < e; i += 16) { t += a[i] * a[i]; n++; }
  return Math.sqrt(t / Math.max(n, 1));
}

async function transcribe(audio, lang) {
  const sr = 16000;
  const parts = splitAudio(audio, 30, sr);
  const words = [];
  for (let k = 0; k < parts.length; k++) {
    const [a, b] = parts[k];
    post({ type: "progress", stage: "listen", pct: a / audio.length, sec: (b - a) / sr, done: a / sr, total: audio.length / sr });
    if (rms(audio, a, b) < 0.002) continue; // silence, Whisper would invent text here
    const out = await asr(audio.subarray(a, b), {
      language: lang, task: "transcribe", return_timestamps: "word", chunk_length_s: 30, stride_length_s: 5,
    });
    const off = a / sr;
    for (const c of out.chunks || []) {
      const ts = c.timestamp || [0, 0];
      const s = Number(ts[0] ?? 0) + off;
      const e = ts[1] == null ? s + 0.3 : Number(ts[1]) + off;
      words.push({ w: c.text, s, e });
    }
  }
  post({ type: "progress", stage: "listen", pct: 1, sec: 0, done: audio.length / sr, total: audio.length / sr });
  return words;
}

self.onmessage = async ev => {
  const m = ev.data;
  try {
    if (m.type === "load") await load(m.size, m.device, m.host);
    else if (m.type === "detect") post({ type: "detected", scores: await detect(m.audio) });
    else if (m.type === "transcribe") post({ type: "words", words: await transcribe(m.audio, m.lang) });
  } catch (e) {
    post({ type: "error", where: m.type, message: String(e && e.message ? e.message : e) });
  }
};
