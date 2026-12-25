// Translating captions into one or more languages. Free engines first (Google's web translator, then MyMemory), Gemini with
// the person's own key for the best quality, Chrome's built-in translator where it exists. The times of the captions stay.
import type { Project } from "./types";
import { captionTrack } from "./model";
import { getSet } from "./speech";
import { deepl } from "./stock";
// @ts-ignore engine module
import * as T from "@engine/translate.js";
// @ts-ignore engine module
import * as C from "@engine/core.js";

async function geminiText(prompt: string) {
  const s = getSet();
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(s.gmodel || "gemini-flash-lite-latest") + ":generateContent", {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": s.gkey },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } }),
  });
  if (!r.ok) throw Object.assign(new Error("Gemini HTTP " + r.status), { status: r.status });
  const j: any = await r.json();
  return (((j.candidates || [])[0] || {}).content || {}).parts?.map((p: any) => p.text || "").join("").trim() || "";
}
export { geminiText };
const chromeTr: Record<string, any> = {};
function chromeEngine(src: string, tgt: string) {
  const w = self as any; if (!("Translator" in w) || src === "auto") return null;
  const code = (c: string) => ({ bs: "hr", sr: "hr" } as Record<string, string>)[c] || c;
  return { name: "Chrome", run: async (x: string) => {
    const k = src + ">" + tgt;
    if (!chromeTr[k]) {
      const o = { sourceLanguage: code(src), targetLanguage: code(tgt) }, av = await T.withTimeout(w.Translator.availability(o), 6000, "Chrome");
      if (av === "unavailable") throw new Error("unsupported");
      chromeTr[k] = await T.withTimeout(w.Translator.create(o), 30000, "Chrome");
    }
    return T.withTimeout(chromeTr[k].translate(x), 20000, "Chrome");
  } };
}
export function engines(src: string, tgt: string) {
  const s = getSet(), g = { name: "Google", run: (x: string) => T.googleTranslate(x, src, tgt) }, m = { name: "MyMemory", run: (x: string) => T.myMemoryTranslate(x, src, tgt) };
  const ge = s.gkey ? { name: "Gemini", run: (x: string) => geminiText(`Translate the following text from ${C.LANG_EN[src] || src} to ${C.LANG_EN[tgt] || tgt}. Each line is one subtitle: translate every line on its own and keep exactly the same number of lines, in the same order. Reply with only the translation, nothing else.\n\n${x}`) } : null;
  const ch = chromeEngine(src, tgt);
  const dl = s.deeplKey ? { name: "DeepL", run: (x: string) => deepl(x, src, tgt) } : null;
  // DeepL does not have every language (for example Bosnian); the next engine takes over by itself
  const order = s.tr === "chrome" ? [ch, g, m, dl, ge] : s.tr === "google" ? [g, m, ch, dl, ge] : s.tr === "deepl" ? [dl, ge, g, m, ch] : s.tr === "gemini" ? [ge, dl, g, m, ch] : [dl, ge, g, m, ch];
  return order.filter(Boolean) as { name: string; run: (x: string) => Promise<string> }[];
}
// Translates every caption into `tgt`. Returns the translated texts by caption id and the engines that were used.
export async function translateCaptions(p: Project, tgt: string, onFrac: (f: number) => void, stop: () => boolean) {
  const t = captionTrack(p); if (!t) return { texts: {}, used: [] as string[], empty: 0 };
  const src = p.captions.lang && p.captions.lang !== "auto" ? p.captions.lang : "auto";
  const list = t.items.map(i => ({ id: i.id, s: i.start, e: i.start + i.dur, src: i.src || "", tr: "" }));
  if (src === tgt) { const texts: Record<string, string> = {}; list.forEach(g => { texts[g.id] = g.src; }); return { texts, used: [], empty: 0 }; }
  const all = engines(src, tgt), weak = all.find(e => e.name === "MyMemory");
  const ch = T.chain(all.filter(e => e !== weak)), chW = weak ? T.chain([weak]) : null;
  const safe = async (x: string, _k: number, round: number) => {
    try { return { text: await ch.fn(x), eng: "" }; }
    catch (e: any) { if (e.message === "cancelled") throw e; if (round >= 2 && chW) { try { return { text: await chW.fn(x), eng: "MyMemory" }; } catch { /* nothing */ } } return ""; }
  };
  await C.translateSegs(list, src, tgt, safe, onFrac, { concurrency: 2, shouldStop: stop, rounds: 3, delay: 3000 });
  const texts: Record<string, string> = {}; let empty = 0;
  for (const g of list) { texts[g.id] = g.tr || ""; if (g.src.trim() && !g.tr.trim()) empty++; }
  return { texts, used: ch.used() as string[], empty };
}
