// Translation engines. Free online ones need no key and work in every browser:
//   google    : Google Translate web endpoint (the same service the desktop version used through deep-translator)
//   mymemory  : MyMemory, a free fallback with a daily limit
// Optional extras: Chrome built-in Translator (desktop Chrome 138+) and Gemini (needs the user's own key).

const sleep = ms => new Promise(r => setTimeout(r, ms));
const gcode = c => ({ zh: "zh-CN", he: "iw", no: "no" }[c] || c);
const mmcode = c => ({ bs: "hr", sr: "hr", zh: "zh-CN", no: "nb" }[c] || c);

async function fetchJson(url, opts, timeoutMs = 15000) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...opts, signal: ctl.signal });
    if (!r.ok) { const e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
    return await r.json();
  } finally { clearTimeout(timer); }
}

export async function googleTranslate(text, src, tgt) {
  const sl = !src || src === "auto" ? "auto" : gcode(src);
  const base = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${gcode(tgt)}&dt=t`;
  const j = text.length > 1200
    ? await fetchJson(base, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ q: text }) })
    : await fetchJson(base + "&q=" + encodeURIComponent(text));
  if (!Array.isArray(j) || !Array.isArray(j[0])) throw new Error("neočekivan odgovor");
  return j[0].map(x => x[0] || "").join("").trim();
}

export async function myMemoryTranslate(text, src, tgt) {
  if (!src || src === "auto") throw new Error("MyMemory traži poznat izvorni jezik");
  const q = text.slice(0, 480);
  const j = await fetchJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=${encodeURIComponent(mmcode(src) + "|" + mmcode(tgt))}`);
  const status = Number(j.responseStatus);
  const out = j.responseData && j.responseData.translatedText;
  if (status !== 200 || !out || /MYMEMORY WARNING|INVALID/i.test(out)) throw new Error("MyMemory: " + (out || j.responseDetails || "greška"));
  return String(out).trim();
}

// Runs fn over items with limited parallelism. Stops early when shouldStop() is true.
export async function mapLimit(items, limit, fn, onDone = () => {}, shouldStop = () => false) {
  const out = new Array(items.length);
  let next = 0, done = 0;
  async function worker() {
    while (next < items.length) {
      if (shouldStop()) throw new Error("cancelled");
      const i = next++;
      out[i] = await fn(items[i], i);
      onDone(++done / items.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// Builds fn(text) that tries the engines in order. An engine that fails three times in a row rests for a few seconds (not for good: a limit of the
// service passes), and the next engine takes over meanwhile.
// engines: [{name, run(text), }]. Returns {fn, errors, used}.
export const COOLDOWN_MS = 3500;
export function chain(engines) {
  const st = engines.map(e => ({ ...e, fails: 0, until: 0, last: "" }));
  const fn = async text => {
    for (const e of st) {
      if (Date.now() < e.until) continue;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const r = await e.run(text);
          if (r && r.trim()) { e.fails = 0; e.used = (e.used || 0) + 1; return r; }
          throw new Error("prazan odgovor");
        } catch (err) {
          if (err.message === "cancelled") throw err;
          e.last = err.message;
          if (err.status === 429 || err.status === 503) await sleep(900 * (attempt + 1)); else break;
        }
      }
      if (++e.fails >= 3) { e.until = Date.now() + COOLDOWN_MS; e.fails = 2; }   // the next failure rests it again
    }
    throw new Error(st.map(e => `${e.name}: ${e.last || "pauza"}`).join("; "));
  };
  return { fn, errors: () => st.filter(e => e.last).map(e => `${e.name}: ${e.last}`), used: () => st.filter(e => e.used).map(e => e.name) };
}

// A promise that gives up after ms (the Chrome translator can wait for ever for a language pack).
export function withTimeout(p, ms, what = "timeout") {
  let timer;
  return Promise.race([p, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(what)), ms); })]).finally(() => clearTimeout(timer));
}
