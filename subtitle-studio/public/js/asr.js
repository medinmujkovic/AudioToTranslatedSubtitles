// Speech recognition: which engine to use, in which order, and how to read their answers.
// Pure functions (no page, no network), so they can be tested in node.

export const ENGINES = ["groq", "cloudflare", "local"];
export const ENGINE_NAMES = { groq: "Groq", cloudflare: "Cloudflare", local: "Računar" };

// 00:00 UTC of the next day: when the free daily allowance of Cloudflare renews
export function nextUtcMidnight(now = Date.now()) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

// The engines to try, best first. The computer is always the last one, so there is always something that works.
// mode: "auto" | "groq" | "cloudflare" | "browser"; cool: {engine: time until which it rests}
export function engineOrder({ mode = "auto", groqKey = "", hasCloudflare = true, cool = {}, now = Date.now() } = {}) {
  const resting = id => Number(cool[id]) > now;
  const usable = id => id === "local" || (id === "groq" ? !!String(groqKey).trim() : hasCloudflare) && !resting(id);
  let list;
  if (mode === "browser") list = ["local"];
  else if (mode === "groq") list = ["groq", "local"];
  else if (mode === "cloudflare") list = ["cloudflare", "local"];
  else list = ["groq", "cloudflare", "local"];   // own key first, so that the shared daily allowance of Cloudflare is kept for the others
  return list.filter(usable);
}

// What kind of failure is it? quota: waiting does not help today. auth: wrong key. rate: wait a little and try again.
export function classifyError(status, message = "") {
  const m = String(message);
  if (status === 401 || (status === 403 && /key|auth|permission/i.test(m))) return "auth";
  if (/neuron|allocation|quota|per day|daily|\bASD\b/i.test(m)) return "quota";
  if (status === 429) return "rate";
  return "other";
}

// A short list of names and terms that helps Whisper to spell them right: it reads only a few hundred characters
export function glossaryPrompt(text, maxChars = 200) {
  const seen = new Set(), out = [];
  for (const raw of String(text || "").split(/[\n\r;,]+/)) {
    const w = raw.trim();
    if (!w || seen.has(w.toLowerCase())) continue;
    seen.add(w.toLowerCase());
    if ((out.join(", ") + (out.length ? ", " : "") + w).length > maxChars) break;
    out.push(w);
  }
  return out.join(", ");
}

// Words of one answer ({word,start,end} for both Groq and Cloudflare), with times moved by `off` seconds to the time of the whole sound.
// When the answer has no word times, the words of its text are spread evenly over the piece (`len` seconds).
export function partWords(res, off, len) {
  let words = ((res && res.words) || []).map(w => ({ w: w.word ?? w.w, s: +w.start, e: +w.end })).filter(w => Number.isFinite(w.s) && Number.isFinite(w.e) && String(w.w ?? "").trim());
  if (!words.length && res && res.text) {
    const ws = String(res.text).split(/\s+/).filter(Boolean), d = len / Math.max(1, ws.length);
    ws.forEach((w, k) => words.push({ w, s: k * d, e: (k + 1) * d }));
  }
  return words.map(w => ({ w: w.w, s: w.s + off, e: w.e + off }));
}

// The language the engine says it heard: a code ("bs") or a name ("bosnian"); langs = LANGS of core.js. "auto" when unknown.
export function languageOf(res, langs) {
  const name = String((res && ((res.transcription_info && res.transcription_info.language) || res.language)) || "").toLowerCase();
  const e = langs.find(l => l[0] === name || String(l[2]).toLowerCase() === name);
  return e ? e[0] : "auto";
}

// How long the engine asks to wait, read from its message ("Please try again in 7m12.5s"); 0 when it does not say.
// (The Retry-After header cannot be read by a page from another site, so the message is the safer place.)
export function waitFromMessage(msg) {
  const m = String(msg).match(/try again in\s+(?:(\d+)h)?\s*(?:(\d+)m(?!s))?\s*(?:([\d.]+)s)?/i);
  if (!m) return 0;
  return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
}

// The address of a sibling Worker of the same account, found from the address of this page: for "site.myname.workers.dev" and "asr-proxy"
// it is "https://asr-proxy.myname.workers.dev". Empty when the page is not on workers.dev (the address is then set in Settings).
export function siblingHost(hostname, name) {
  const m = String(hostname || "").toLowerCase().match(/^[a-z0-9-]+\.([a-z0-9-]+\.workers\.dev)$/);
  return m ? `https://${name}.${m[1]}` : "";
}
