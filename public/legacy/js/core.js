// Subtitle Studio, core logic (no browser APIs, so it can be tested in Node).
// Ported from the desktop version (app.py): same rules for captions, timing and translation split.

// code, name shown in the app (Bosnian), name sent to Gemini (English)
export const LANGS = [
  ["en", "Engleski", "English"], ["bs", "Bosanski", "Bosnian"], ["hr", "Hrvatski", "Croatian"],
  ["sr", "Srpski", "Serbian"], ["sl", "Slovenski", "Slovenian"], ["mk", "Makedonski", "Macedonian"],
  ["sq", "Albanski", "Albanian"], ["de", "Njemački", "German"], ["fr", "Francuski", "French"],
  ["es", "Španski", "Spanish"], ["it", "Italijanski", "Italian"], ["pt", "Portugalski", "Portuguese"],
  ["nl", "Holandski", "Dutch"], ["pl", "Poljski", "Polish"], ["cs", "Češki", "Czech"],
  ["sk", "Slovački", "Slovak"], ["hu", "Mađarski", "Hungarian"], ["ro", "Rumunski", "Romanian"],
  ["bg", "Bugarski", "Bulgarian"], ["el", "Grčki", "Greek"], ["ru", "Ruski", "Russian"],
  ["uk", "Ukrajinski", "Ukrainian"], ["tr", "Turski", "Turkish"], ["ar", "Arapski", "Arabic"],
  ["fa", "Perzijski", "Persian"], ["hi", "Hindi", "Hindi"], ["ur", "Urdu", "Urdu"],
  ["bn", "Bengalski", "Bengali"], ["id", "Indonezijski", "Indonesian"], ["ms", "Malajski", "Malay"],
  ["vi", "Vijetnamski", "Vietnamese"], ["th", "Tajlandski", "Thai"], ["zh", "Kineski", "Chinese"],
  ["ja", "Japanski", "Japanese"], ["ko", "Korejski", "Korean"], ["sv", "Švedski", "Swedish"],
  ["da", "Danski", "Danish"], ["no", "Norveški", "Norwegian"], ["fi", "Finski", "Finnish"],
  ["lt", "Litvanski", "Lithuanian"], ["lv", "Latvijski", "Latvian"], ["et", "Estonski", "Estonian"],
];
export const LANG_NAME = Object.fromEntries(LANGS.map(l => [l[0], l[1]]));
export const LANG_EN = Object.fromEntries(LANGS.map(l => [l[0], l[2]]));
export const SOUTH_SLAVIC = ["bs", "hr", "sr"];
export const NO_SPACE = ["zh", "ja", "th"];

export const SENT_END = [".", "?", "!", "…", "。", "？", "！"];
export const CLAUSE_END = [",", ";", ":", "，", "、"];
export const MIN_DUR = 1.0, MAX_DUR = 6.5, MAX_CHARS = 70, BREAK_PAUSE = 0.7;
export const MAX_CPS = 17.0, GAP = 0.04;

export const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const endsAny = (t, arr) => arr.some(x => t.endsWith(x));
const join = (parts, ns) => parts.join(ns ? "" : " ");
// Python rounds halves to even, and the desktop version used it, so keep the same behaviour
export function pyRound(x) {
  const f = Math.floor(x), d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}
export const round2 = x => Math.round(x * 100) / 100;

// ---------- Cyrillic to Latin for Bosnian, Croatian, Serbian
const CYR = {
  "А": "A", "Б": "B", "В": "V", "Г": "G", "Д": "D", "Ђ": "Đ", "Е": "E", "Ж": "Ž", "З": "Z", "И": "I",
  "Ј": "J", "К": "K", "Л": "L", "Љ": "Lj", "М": "M", "Н": "N", "Њ": "Nj", "О": "O", "П": "P", "Р": "R",
  "С": "S", "Т": "T", "Ћ": "Ć", "У": "U", "Ф": "F", "Х": "H", "Ц": "C", "Ч": "Č", "Џ": "Dž", "Ш": "Š",
};
for (const [k, v] of Object.entries({ ...CYR })) CYR[k.toLowerCase()] = v.toLowerCase();
export const toLatin = text => Array.from(text).map(ch => CYR[ch] ?? ch).join("");

// ---------- words to captions
export function toWords(items, lang) {
  const out = [];
  for (const w of items) {
    let t = String(w.w ?? "").trim();
    if (SOUTH_SLAVIC.includes(lang)) t = toLatin(t);
    if (!t) continue;
    const s = Number(w.s);
    out.push({ s, e: Math.max(Number(w.e), s + 0.02), w: t });
  }
  return out;
}

export function mergeShort(segs, ns = false) {
  const out = [];
  for (const g of segs) {
    if (out.length) {
      const p = out[out.length - 1];
      const gap = g.s - p.e;
      const short = (p.e - p.s) < MIN_DUR || (g.e - g.s) < MIN_DUR;
      const chars = p.src.length + g.src.length + 1;
      if (short && gap < 1.0 && (g.e - p.s) <= MAX_DUR * 1.3 && chars <= MAX_CHARS * 1.3) {
        p.e = g.e;
        p.src = join([p.src, g.src], ns);
        continue;
      }
    }
    out.push(g);
  }
  return out;
}

export function wordsToSegs(words, lang = "en") {
  const ns = NO_SPACE.includes(lang);
  const segs = [];
  let cur = [];
  const textOf = ws => join(ws.map(w => w.w), ns).trim();
  const make = ws => ({ s: round2(ws[0].s), e: round2(ws[ws.length - 1].e), src: textOf(ws), tr: "", raise: 0 });
  const flush = () => { if (cur.length) { segs.push(make(cur)); cur = []; } };
  for (const w of words) {
    if (cur.length && w.s - cur[cur.length - 1].e >= BREAK_PAUSE) flush();
    cur.push(w);
    const dur = cur[cur.length - 1].e - cur[0].s;
    const chars = textOf(cur).length;
    if (endsAny(w.w, SENT_END) && (dur >= 1.5 || chars >= 24)) {
      flush();
    } else if (dur >= MAX_DUR || chars >= MAX_CHARS) {
      let k = null;
      for (let i = cur.length - 1; i > Math.floor(cur.length / 2) - 1; i--) {
        if (endsAny(cur[i].w, CLAUSE_END)) { k = i; break; }
      }
      if (k === null) flush();
      else { const head = cur.slice(0, k + 1); cur = cur.slice(k + 1); segs.push(make(head)); }
    }
  }
  flush();
  return mergeShort(segs, ns);
}

export function retimeSegs(segs, total = null) {
  segs.sort((a, b) => num(a.s) - num(b.s));
  const n = segs.length;
  for (let i = 0; i < n; i++) {
    const g = segs[i];
    let s = num(g.s), e = num(g.e);
    const text = String(g.tr || g.src || "").trim();
    if (!text || e <= s) continue;
    const need = Math.max(MIN_DUR, text.length / MAX_CPS);
    if (e - s >= need) continue;
    const nxt = i + 1 < n ? num(segs[i + 1].s) : (total ? total : e + need);
    const newE = Math.min(s + need, nxt - GAP);
    if (newE > e) e = newE;
    if (e - s < need) {
      const lo = i > 0 ? num(segs[i - 1].e) + GAP : 0.0;
      s = Math.min(s, Math.max(lo, s - (need - (e - s)), 0.0));
    }
    g.s = round2(s); g.e = round2(e);
  }
  return segs;
}

// ---------- translation groups and split back
const END_PUNCT = [".", "?", "!", "…"];
export function makeGroups(texts, maxChars = 280, maxItems = 4) {
  const groups = [];
  let cur = [], size = 0;
  texts.forEach((raw, i) => {
    const t = String(raw).trim();
    if (!t) { if (cur.length) { groups.push(cur); cur = []; size = 0; } return; }
    cur.push(i);
    size += t.length + 1;
    if (endsAny(t, END_PUNCT) || cur.length >= maxItems || size >= maxChars) { groups.push(cur); cur = []; size = 0; }
  });
  if (cur.length) groups.push(cur);
  return groups;
}

const units = (text, ns) => ns ? Array.from(text.replace(/ /g, "")) : text.split(/\s+/).filter(Boolean);

export function splitBack(src, idxs, target, durs = null, ns = false) {
  target = String(target || "").trim();
  const out = {};
  if (idxs.length === 1) { out[idxs[0]] = target; return out; }
  const u = units(target, ns);
  const n = idxs.length, m = u.length;
  if (!m) { idxs.forEach(i => { out[i] = ""; }); return out; }
  const cw = idxs.map(i => Math.max(String(src[i]).length, 1));
  const dw = durs ? idxs.map(i => Math.max(num(durs[i]), 0.1)) : cw;
  const sc = cw.reduce((a, b) => a + b, 0), sd = dw.reduce((a, b) => a + b, 0);
  const shares = idxs.map((_, k) => 0.5 * cw[k] / sc + 0.5 * dw[k] / sd);
  const bounds = [0];
  let acc = 0, prev = 0;
  for (let k = 0; k < n - 1; k++) {
    acc += shares[k];
    const c = pyRound(m * acc);
    let best = c;
    for (const d of [0, -1, 1, -2, 2]) {
      const j = c + d;
      if (j > 0 && j < m && endsAny(u[j - 1], CLAUSE_END.concat(SENT_END))) { best = j; break; }
    }
    if (m >= n) { best = Math.max(best, prev + 1); best = Math.min(best, m - (n - 1 - k)); }
    best = Math.max(prev, Math.min(best, m));
    bounds.push(best);
    prev = best;
  }
  bounds.push(m);
  idxs.forEach((i, k) => { out[i] = join(u.slice(bounds[k], bounds[k + 1]), ns); });
  return out;
}

// The translation of a group whose captions were sent one per line: line k belongs to caption k. Empty source captions keep an empty line.
// If the number of lines does not match, the lines are joined and divided by length (splitBack).
export function byLines(src, idxs, target, durs = null, ns = false) {
  target = String(target || "").trim();
  if (idxs.length === 1) return splitBack(src, idxs, target.replace(/\s*\n\s*/g, ns ? "" : " "), durs, ns);
  const lines = target.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length === idxs.length) { const out = {}; idxs.forEach((i, k) => { out[i] = lines[k]; }); return out; }
  return splitBack(src, idxs, target.replace(/\s*\n\s*/g, ns ? "" : " "), durs, ns);
}

// Translates with any function that takes the text of one group and returns the translation (a string, or {text, eng} to name the engine that did it).
// Fills seg.tr for every caption (and seg.eng when the engine is named). Reports progress through onProgress(0..1).
// A group that comes back empty is tried again in up to rounds - 1 more rounds, after `delay` ms each; translateFn(text, k, round) can use other engines in later rounds.
const sleepMs = ms => new Promise(r => setTimeout(r, ms));
const resText = r => String((r && typeof r === "object" ? r.text : r) || "").trim();
export async function translateSegs(segs, srcLang, tgtLang, translateFn, onProgress = () => {}, { concurrency = 1, shouldStop = () => false, rounds = 1, delay = 0 } = {}) {
  const texts = segs.map(g => String(g.src || ""));
  const groups = makeGroups(texts);
  const nsSrc = NO_SPACE.includes(srcLang), nsTgt = NO_SPACE.includes(tgtLang);
  // Every caption goes on its own line, so the translation of each caption comes back on its own line and stays with the words heard at that time.
  // Only when the translator does not keep the lines is the translated group divided by length (splitBack), as before.
  const lineOf = i => texts[i].trim().replace(/\s*\n\s*/g, nsSrc ? "" : " ");
  const joined = groups.map(g => g.map(lineOf).join("\n"));
  const durs = segs.map(g => num(g.e) - num(g.s));
  const results = new Array(joined.length).fill("");
  let done = 0;
  const pass = async (list, round, conc) => {
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        if (shouldStop()) throw new Error("cancelled");
        const k = list[next++];
        results[k] = await translateFn(joined[k], k, round);
        if (round === 0) onProgress(++done / joined.length);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(conc, list.length)) }, worker));
  };
  await pass(joined.map((_, k) => k), 0, concurrency);
  for (let round = 1; round < rounds; round++) {
    const todo = joined.map((_, k) => k).filter(k => !resText(results[k]));
    if (!todo.length) break;
    if (delay) await sleepMs(delay);
    if (shouldStop()) throw new Error("cancelled");
    await pass(todo, round, 1);
  }
  onProgress(1);
  segs.forEach(g => { g.tr = ""; delete g.eng; });
  groups.forEach((g, k) => {
    const parts = byLines(texts, g, resText(results[k]), durs, nsTgt);
    const eng = results[k] && typeof results[k] === "object" ? results[k].eng : "";
    for (const i of g) { segs[i].tr = parts[i] || ""; if (eng && segs[i].tr) segs[i].eng = eng; }
  });
  return segs;
}

// ---------- Gemini polishing (prompt and reply parsing)
export function polishPrompt(srcLines, trLines, srcLang, tgtLang) {
  const sname = LANG_EN[srcLang] || srcLang, tname = LANG_EN[tgtLang] || tgtLang;
  const orig = srcLines.map((t, n) => `${n + 1}| ${t}`).join("\n");
  const cur = trLines.map((t, n) => `${n + 1}| ${t}`).join("\n");
  return `You are a professional subtitle editor. Improve the ${tname} subtitles below.\n`
    + `The original ${sname} speech was transcribed automatically and may contain mistakes, `
    + `so use the context to fix likely errors. Keep the meaning, make the ${tname} sound `
    + `natural and spoken, and keep each line short.\n`
    + `Do not merge, split, add or remove lines, and do not move words from one line to another.\n`
    + `Reply with only the improved lines, in the format "number| text", exactly ${srcLines.length} lines.\n\n`
    + `Original (${sname}, for reference):\n${orig}\n\n${tname} to improve:\n${cur}\n`;
}
export function parseNumbered(reply) {
  const got = {};
  for (const line of String(reply).split(/\r?\n/)) {
    const m = line.match(/^\s*(\d+)\s*\|\s*(.*)$/);
    if (m) got[Number(m[1])] = m[2].trim();
  }
  return got;
}

// ---------- correcting the recognized text (Gemini): prompt, safety check, applying
export function fixPrompt(lines, lang, glossary = "") {
  const name = LANG_EN[lang] || lang;
  return `You correct the output of an automatic speech recognizer. The language is ${name}.\n`
    + `Fix wrongly recognized or wrongly split words, spelling, missing diacritics (for example č, ć, š, ž, đ) and punctuation, using the context of the neighbouring lines.\n`
    + `Keep the wording and the variant of the language as the speaker used it (for example ijekavian or ekavian): do not paraphrase, do not translate, do not add or remove information.\n`
    + `Do not merge, split, add or remove lines. If a line is already correct, repeat it unchanged.\n`
    + (glossary ? `Names and terms that may appear (write them exactly like this): ${glossary}\n` : "")
    + `Reply with only the lines, in the format "number| text", exactly ${lines.length} lines.\n\n`
    + lines.map((t, n) => `${n + 1}| ${t}`).join("\n") + "\n";
}
// how alike two texts are, from 0 to 1 (1 minus the edit distance as a share of the longer text)
export function similar(a, b) {
  a = String(a); b = String(b);
  const n = a.length, m = b.length;
  if (!n && !m) return 1;
  let prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const cur = [i];
    for (let j = 1; j <= m; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[m] / Math.max(n, m);
}
// Puts the corrected lines into the segments. A line that is changed too much is not a correction but a rewrite: it is kept as it was.
// The original stays in `orig`, so that it can be restored. Returns {changed, rejected}.
export function applyFixes(segs, idxs, got, lang = "") {
  let changed = 0, rejected = 0;
  idxs.forEach((si, k) => {
    let n = got[k + 1];
    if (!n) return;
    if (SOUTH_SLAVIC.includes(lang)) n = toLatin(n);
    const g = segs[si];
    if (n === g.src) return;
    if (similar(g.src, n) < 0.55) { rejected++; return; }
    if (g.orig === undefined) g.orig = g.src;
    g.src = n; changed++;
  });
  return { changed, rejected };
}

// ---------- language choice from Whisper logits
// scores: {code: logit}. Returns the best code among the allowed ones.
export function bestLanguage(scores, allowed = null) {
  let best = null, bv = -Infinity;
  for (const [c, v] of Object.entries(scores)) {
    if (allowed && !allowed.includes(c)) continue;
    if (v > bv) { bv = v; best = c; }
  }
  return best;
}

// ---------- cutting audio at a quiet point, so words are not split between two parts
// radius is in seconds
export function findQuietCut(audio, target, radius, sr = 16000) {
  const win = Math.floor(sr * 0.1);
  const lo = Math.max(0, Math.floor(target - radius * sr)), hi = Math.min(audio.length - win, Math.floor(target + radius * sr));
  if (hi <= lo) return Math.min(target, audio.length);
  let best = target, bv = Infinity;
  for (let p = lo; p <= hi; p += Math.floor(win / 2)) {
    let e = 0;
    for (let i = p; i < p + win; i += 8) e += audio[i] * audio[i];
    if (e < bv) { bv = e; best = p + (win >> 1); }
  }
  return best;
}
export function splitAudio(audio, partSec = 60, sr = 16000) {
  const parts = [];
  let start = 0;
  const part = partSec * sr;
  while (start < audio.length) {
    if (audio.length - start <= part * 1.25) { parts.push([start, audio.length]); break; }
    const cut = Math.max(findQuietCut(audio, start + part, 3, sr), start + Math.floor(part / 2));
    parts.push([start, cut]);
    start = cut;
  }
  return parts;
}

// ---------- line wrapping and display cues
// measure(text) returns the width in pixels, maxW is the largest allowed width.
export function wrapLines(text, measure, maxW, ns = false) {
  const toks = ns ? Array.from(text.replace(/\s+/g, "")) : text.split(/\s+/).filter(Boolean);
  const sep = ns ? "" : " ";
  const lines = [];
  let cur = "";
  for (const t of toks) {
    const next = cur ? cur + sep + t : t;
    if (cur && measure(next) > maxW) { lines.push(cur); cur = t; } else cur = next;
  }
  if (cur) lines.push(cur);
  // balance two lines so the second one is not a single word hanging
  if (lines.length === 2 && !ns) {
    const w = toks;
    let bestK = null, bestV = Infinity;
    for (let k = 1; k < w.length; k++) {
      const a = w.slice(0, k).join(" "), b = w.slice(k).join(" ");
      const wa = measure(a), wb = measure(b);
      if (wa > maxW || wb > maxW) continue;
      const v = Math.abs(wa - wb);
      if (v < bestV) { bestV = v; bestK = k; }
    }
    if (bestK !== null) return [w.slice(0, bestK).join(" "), w.slice(bestK).join(" ")];
  }
  // three or more lines: narrow the width as far as the line count allows, so no line is a lone word
  if (lines.length >= 3 && !ns) {
    const greedy = w => { const out = []; let cur = ""; for (const t of toks) { const nx = cur ? cur + sep + t : t; if (cur && measure(nx) > w) { out.push(cur); cur = t; } else cur = nx; } if (cur) out.push(cur); return out; };
    let lo = Math.max(...toks.map(t => measure(t))), hi = maxW;
    while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (greedy(mid).length <= lines.length) hi = mid; else lo = mid + 1; }
    const bal = greedy(lo);
    if (bal.length === lines.length) return bal;
  }
  return lines;
}

// Splits long captions into pages, so a caption never needs more than maxLines lines at once.
// Pages are balanced by text length (no page with a single leftover word), every page stays on screen
// long enough to read, and the last page is held a moment after the speech ends.
export const MIN_PAGE = 1.1, HOLD = 0.3;
function cutPoints(toks, n, sep) {
  // positions (word index) where a new page starts, as close as possible to equal text length, preferring pauses in the sentence
  const cum = []; let acc = 0;
  toks.forEach(w => { acc += w.length + sep.length; cum.push(acc); });
  const total = acc, cuts = [];
  let prev = 0;
  for (let k = 1; k < n; k++) {
    const target = total * k / n, win = total / n * 0.18;
    let best = -1, bestV = Infinity;
    for (let i = prev + 1; i < toks.length - (n - k); i++) {
      const dist = Math.abs(cum[i - 1] - target);
      if (dist > win && best !== -1) continue;
      const stop = /[.,;:!?…]$/.test(toks[i - 1]) ? -win * 0.9 : 0;
      const v = dist + stop;
      if (v < bestV) { bestV = v; best = i; }
    }
    if (best === -1) best = Math.min(toks.length - (n - k), prev + 1);
    cuts.push(best); prev = best;
  }
  return cuts;
}
export function buildCues(segs, wrap, { maxLines = 2, forExport = false } = {}) {
  const cues = [];
  for (const g of segs) {
    let text = String(g.tr || "").trim(), ghost = false;
    if (!text) { if (forExport) continue; text = String(g.src || "").trim(); ghost = true; }
    if (!text) continue;
    const s = num(g.s), e = num(g.e);
    if (e <= s) continue;
    const dur = e - s, lines = wrap(text);
    // how many pages: as few as the time allows, 2 lines per page, then 3, then 4 as a last resort
    let per = maxLines, n = Math.ceil(lines.length / per);
    while (n > 1 && per < 4 && dur / n < Math.max(MIN_PAGE, text.length / n / 22)) { per++; n = Math.ceil(lines.length / per); }
    const spaced = /\s/.test(text), sep = spaced ? " " : "";
    const toks = spaced ? text.split(/\s+/).filter(Boolean) : Array.from(text);
    n = Math.max(1, Math.min(n, toks.length));
    const cuts = cutPoints(toks, n, sep), pages = [];
    let from = 0;
    for (const c of [...cuts, toks.length]) { pages.push(toks.slice(from, c).join(sep)); from = c; }
    const wts = pages.map(p => Math.max(p.length, 16)), tot = wts.reduce((a, b) => a + b, 0);
    // the real times of the spoken words (g.w) are used only when the caption shows exactly the spoken words
    const srcToks = spaced ? String(g.src || "").trim().split(/\s+/).filter(Boolean) : [];
    const real = spaced && Array.isArray(g.w) && g.w.length === toks.length && srcToks.length === toks.length && srcToks.every((w, i) => w === toks[i]) &&
      g.w.every(x => num(x[0]) >= s - 0.3 && num(x[0]) <= e + 0.3) ? g.w : null;      // a caption moved by hand no longer matches its words: estimate
    let t = s, wi = 0;
    pages.forEach((p, k) => {
      const nT = (spaced ? p.split(/\s+/).filter(Boolean) : Array.from(p)).length;
      let d = dur * wts[k] / tot;
      if (real && k < pages.length - 1 && real[wi + nT]) d = Math.max(0.3, num(real[wi + nT][0]) - t);   // the next page starts with its first word
      const pl = wrap(p), cue = { s: t, e: t + d, lines: pl.length ? pl : [""], raise: num(g.raise), ghost, last: k === pages.length - 1, own: cleanOwn(g.own) };
      if (real) cue.wt = real.slice(wi, wi + nT).map(x => num(x[0]));
      cues.push(cue);
      t += d; wi += nT;
    });
  }
  // hold the end of each caption for a moment, as long as the next caption has not started
  const order = cues.slice().sort((a, b) => a.s - b.s);
  order.forEach((c, i) => {
    if (!c.last) return;
    const nxt = order[i + 1], room = nxt ? nxt.s - c.e : HOLD;
    if (room > 0) c.e += Math.min(HOLD, room);
  });
  return cues;
}

// ---------- SRT and VTT
function ts(t, comma) {
  const ms = Math.round(Math.max(0, t) * 1000);
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, f = ms % 1000;
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(h)}:${p(m)}:${p(s)}${comma ? "," : "."}${p(f, 3)}`;
}
export function toSrt(segs, field = "tr") {
  let n = 0, out = "";
  for (const g of segs) {
    const text = String(g[field] || "").trim();
    if (!text || num(g.e) <= num(g.s)) continue;
    n++;
    out += `${n}\n${ts(g.s, true)} --> ${ts(g.e, true)}\n${text}\n\n`;
  }
  return out;
}
export function toVtt(segs, field = "tr") {
  let out = "WEBVTT\n\n";
  for (const g of segs) {
    const text = String(g[field] || "").trim();
    if (!text || num(g.e) <= num(g.s)) continue;
    out += `${ts(g.s, false)} --> ${ts(g.e, false)}\n${text}\n\n`;
  }
  return out;
}

// ---------- cleaning up recognition results
// A recognizer sometimes makes up text over silence or noise. Words that lie on (almost) silent sound are dropped,
// and a word repeated more than max times in a row (a typical loop) is cut off. floor is the RMS level of the sound under which a word is not trusted.
export function dropSilentWords(words, audio, sr = 16000, floor = 0.003) {
  return words.filter(w => {
    const a = Math.max(0, Math.floor(w.s * sr)), b = Math.min(audio.length, Math.ceil(w.e * sr));
    if (b - a < sr * 0.02) return true;
    let sum = 0; for (let i = a; i < b; i++) sum += audio[i] * audio[i];
    return Math.sqrt(sum / (b - a)) >= floor;
  });
}
export function collapseRepeats(words, max = 6) {
  const out = []; let run = 0, last = "";
  for (const w of words) {
    const k = String(w.w).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    run = k && k === last ? run + 1 : 1; last = k;
    if (run <= max) out.push(w);
  }
  return out;
}

// A caption's own look, over the look of all captions: its colour, size and box. Anything else stays as for all captions.
export function cleanOwn(o) {
  if (!o || typeof o !== "object") return null;
  const out = {}, hex = v => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
  if (hex(o.textColor)) out.textColor = o.textColor;
  if (Number.isFinite(+o.size) && +o.size >= 1 && +o.size <= 12) out.size = Math.round(+o.size * 10) / 10;
  if (typeof o.box === "boolean") out.box = o.box;
  if (hex(o.boxColor)) out.boxColor = o.boxColor;
  return Object.keys(out).length ? out : null;
}
