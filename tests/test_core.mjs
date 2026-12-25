import fs from "fs";
import * as C from "../public/legacy/js/core.js";
const F = JSON.parse(fs.readFileSync(new URL("./fixtures.json", import.meta.url)));
let fails = 0;
const ok = (name, cond, extra) => { if (!cond) { fails++; console.log("FAIL", name, extra ?? ""); } };
// 1. words to captions and retime must match Python
F.cases.forEach((c, i) => {
  const segs = C.wordsToSegs(JSON.parse(JSON.stringify(c.words)), "bs");
  const same = segs.length === c.segs.length && segs.every((g, k) => Math.abs(g.s - c.segs[k].s) < 0.011 && Math.abs(g.e - c.segs[k].e) < 0.011 && g.src === c.segs[k].src);
  ok("wordsToSegs case " + i, same, JSON.stringify([segs.length, c.segs.length]));
  const rt = C.retimeSegs(segs.map(g => ({ ...g, tr: "translated " + g.src })), c.total);
  const same2 = rt.length === c.retimed.length && rt.every((g, k) => Math.abs(g.s - c.retimed[k].s) < 0.011 && Math.abs(g.e - c.retimed[k].e) < 0.011);
  ok("retime case " + i, same2, JSON.stringify(rt.slice(0, 2)) + JSON.stringify(c.retimed.slice(0, 2)));
  // rules that must always hold
  ok("no overlap " + i, rt.every((g, k) => k === 0 || g.s >= rt[k - 1].e - 1e-6));
  ok("start before end " + i, rt.every(g => g.e > g.s));
});
// 2. split_back
F.sb.forEach((c, i) => {
  const r = C.splitBack(c.src, c.src.map((_, k) => k), c.tgt, c.durs, c.ns);
  const got = c.src.map((_, k) => r[k]);
  ok("splitBack " + i, JSON.stringify(got) === JSON.stringify(c.out), JSON.stringify([got, c.out]));
});
// 3. groups
F.gr.forEach((c, i) => ok("makeGroups " + i, JSON.stringify(C.makeGroups(c.texts)) === JSON.stringify(c.groups)));
// 4. SRT and VTT
const segs = [{ s: 0.5, e: 2.25, src: "a", tr: "Hello" }, { s: 3661.007, e: 3662, src: "b", tr: "" }, { s: 4, e: 5, src: "c", tr: "World" }];
ok("srt", C.toSrt(segs) === "1\n00:00:00,500 --> 00:00:02,250\nHello\n\n2\n00:00:04,000 --> 00:00:05,000\nWorld\n\n", JSON.stringify(C.toSrt(segs)));
ok("vtt", C.toVtt(segs) === "WEBVTT\n\n00:00:00.500 --> 00:00:02.250\nHello\n\n00:00:04.000 --> 00:00:05.000\nWorld\n\n");
ok("srt hours", C.toSrt([{ s: 3661.007, e: 3662, tr: "x" }]).includes("01:01:01,007"));
// 5. translateSegs with a fake translator: every caption gets text, order kept
const mk = [{ s: 0, e: 2, src: "Dobar dan svima." }, { s: 2.1, e: 4, src: "Kako ste danas" }, { s: 4.1, e: 6, src: "mi je lijepo." }];
await C.translateSegs(mk, "bs", "en", async t => "Good day everyone. How are you today it is nice.");
ok("translateSegs fills all", mk.every(g => g.tr.length > 0), JSON.stringify(mk));
ok("translateSegs keeps all words", mk.map(g => g.tr).join(" ").split(" ").length >= 8);
// 5b. each caption is sent on its own line and gets back its own line, so the meaning stays with the time it is heard
{
  const segs = [{ s: 0, e: 2, src: "Danas govorimo" }, { s: 2, e: 4, src: "o prijenosu signala" }, { s: 4, e: 6, src: "kroz ćeliju." }];
  let sent = "";
  await C.translateSegs(segs, "bs", "en", async x => { sent = x; return "Today we talk\nabout signal transmission\nthrough the cell."; });
  ok("lines: the group is sent one caption per line", sent === "Danas govorimo\no prijenosu signala\nkroz ćeliju.", JSON.stringify(sent));
  ok("lines: each caption gets exactly its own line", segs.map(g => g.tr).join("|") === "Today we talk|about signal transmission|through the cell.", JSON.stringify(segs));
  const segs2 = segs.map(g => ({ ...g, tr: "" }));
  await C.translateSegs(segs2, "bs", "en", async () => "Today we talk about signal transmission through the cell.");
  ok("lines: a translator that drops the lines still fills every caption, in order", segs2.every(g => g.tr) && segs2.map(g => g.tr).join(" ") === "Today we talk about signal transmission through the cell.", JSON.stringify(segs2));
  const segs3 = segs.map(g => ({ ...g, tr: "" }));
  await C.translateSegs(segs3, "bs", "en", async () => "Today we talk\n\nabout signal transmission through the cell.");
  ok("lines: a wrong number of lines falls back to dividing by length", segs3.every(g => g.tr) && segs3.map(g => g.tr).join(" ").replace(/\s+/g, " ") === "Today we talk about signal transmission through the cell.", JSON.stringify(segs3));
  ok("lines: byLines keeps empty lines out", JSON.stringify(C.byLines(["a", "b"], [0, 1], "A\n\nB\n")) === '{"0":"A","1":"B"}');
}
// 6. misc
ok("latin", C.toLatin("Здраво свима, љуљашка") === "Zdravo svima, ljuljaška", C.toLatin("Здраво свима, љуљашка"));
ok("numbered", JSON.stringify(C.parseNumbered("1| Hi\n 2 | There\nnoise")) === '{"1":"Hi","2":"There"}');
ok("bestLanguage", C.bestLanguage({ hr: 1, bs: 3, en: 9 }, C.SOUTH_SLAVIC) === "bs");
const audio = new Float32Array(16000 * 130).map((_, i) => (i % 16000 > 8000 && i % 16000 < 8100) ? 0 : 0.3);
const parts = C.splitAudio(audio, 60);
ok("splitAudio covers all", parts[0][0] === 0 && parts[parts.length - 1][1] === audio.length && parts.every((p, k) => k === 0 || p[0] === parts[k - 1][1]), JSON.stringify(parts));
const wr = C.wrapLines("one two three four five six seven eight", t => t.length * 10, 120);
ok("wrap respects width", wr.every(l => l.length * 10 <= 120) && wr.length >= 2, JSON.stringify(wr));
const cues = C.buildCues([{ s: 0, e: 1, src: "x", tr: "one two three four five six" }], t => C.wrapLines(t, x => x.length * 10, 100), { forExport: true });
ok("buildCues keeps one short caption on one page", cues.length === 1, JSON.stringify(cues));

// pages: no orphan pages, every page stays on screen long enough
{
  const words = "get an education go to study and pay attention to this because it matters a lot for your future career and life so please let me know how it goes on your thesis and everything else".split(" ");
  let bad = 0, total = 0;
  for (let n = 4; n <= 30; n++) for (const dur of [2.5, 3, 4, 6, 9]) {
    const text = words.slice(0, n).join(" ");
    const cues = C.buildCues([{ s: 0, e: dur, src: "x", tr: text }], t => C.wrapLines(t, x => x.length, 26), { forExport: true });
    total++;
    const multi = cues.length > 1;
    if (multi && cues.some(c => c.lines.join(" ").split(" ").length < 3)) bad++;
    if (multi && dur >= 2.5 && cues.some(c => c.e - c.s < 0.9)) bad++;
    if (Math.abs(cues[0].s) > 1e-9) bad++;
    if (cues.some(c => c.lines.length > 4)) bad++;
  }
  ok("long captions paged without orphans or flashes (" + total + " cases)", bad === 0, "bad=" + bad);
}

console.log(fails ? "FAILED " + fails : "ALL PASSED", `(${F.cases.length} timing cases, ${F.sb.length} split cases)`);


// recognition clean-up
{
  const loop = Array.from({ length: 12 }, (_, i) => ({ w: "da", s: i, e: i + 0.5 }));
  ok("loop of one word cut to 6", C.collapseRepeats(loop).length === 6);
  ok("normal repeats kept", C.collapseRepeats([{ w: "da", s: 0, e: 1 }, { w: "da", s: 1, e: 2 }, { w: "ne", s: 2, e: 3 }]).length === 3);
  const a = new Float32Array(16000 * 4); for (let i = 0; i < 16000 * 2; i++) a[i] = 0.05 * Math.sin(i / 10);
  const r = C.dropSilentWords([{ w: "x", s: 0.2, e: 0.8 }, { w: "y", s: 2.5, e: 3.5 }, { w: "z", s: 3.9, e: 3.905 }], a);
  ok("words on silence dropped, words on sound and very short words kept", r.map(w => w.w).join("") === "xz", r.map(w => w.w).join(""));
}

// correcting the recognized text
{
  ok("similar: same", C.similar("dobar dan", "dobar dan") === 1);
  ok("similar: small fix is high", C.similar("zasto ne radi", "zašto ne radi") > 0.9);
  ok("similar: rewrite is low", C.similar("dobar dan svima", "hvala puno i vidimo se uskoro") < 0.55);
  const segs = [{ s: 0, e: 1, src: "zasto ne radi" }, { s: 1, e: 2, src: "dobar dan svima" }, { s: 2, e: 3, src: "bez izmjene" }, { s: 3, e: 4, src: "bez odgovora" }];
  const r = C.applyFixes(segs, [0, 1, 2, 3], { 1: "Зашто не ради", 2: "Hvala puno i vidimo se uskoro na sljedećem predavanju", 3: "bez izmjene" }, "bs");
  ok("fix applied and turned to Latin", segs[0].src === "Zašto ne radi" && segs[0].orig === "zasto ne radi", JSON.stringify(segs[0]));
  ok("rewrite rejected", segs[1].src === "dobar dan svima" && segs[1].orig === undefined && r.rejected === 1, JSON.stringify([segs[1], r]));
  ok("unchanged and missing lines untouched", segs[2].orig === undefined && segs[3].orig === undefined && segs[3].src === "bez odgovora" && r.changed === 1, JSON.stringify(r));
  const p = C.fixPrompt(["a", "b"], "bs", "Ana Anić, Firma");
  ok("prompt has the lines, the count and the terms", p.includes("1| a\n2| b") && p.includes("exactly 2 lines") && p.includes("Ana Anić, Firma") && p.includes("Bosnian"), p);
  ok("prompt without terms has no list", !C.fixPrompt(["a"], "en").includes("Names and terms"));
  ok("numbered reply read back", JSON.stringify(C.parseNumbered("1| a\n2| b")) === JSON.stringify({ 1: "a", 2: "b" }));
}
// translation: a group that fails is tried again in later rounds, the engine that did it is named, an engine that fails rests and comes back
{
  const T = await import("../public/legacy/js/translate.js");
  const mk = () => [{ s: 0, e: 2, src: "Dobar dan." }, { s: 2, e: 4, src: "Danas govorimo o znanju." }, { s: 4, e: 6, src: "Hvala." }];
  // 1. group 1 fails in round 0 and 1, then the backup answers in round 2 and is named
  let calls = [];
  let segs = mk();
  await C.translateSegs(segs, "bs", "en", async (x, k, round) => { calls.push([k, round]); if (k === 1 && round < 2) return ""; return round === 2 ? { text: "WEAK " + x, eng: "MyMemory" } : { text: "OK " + x, eng: "" }; }, () => {}, { concurrency: 2, rounds: 3, delay: 1 });
  ok("retry: every caption has a translation", segs.every(g => g.tr), JSON.stringify(segs));
  ok("retry: only the failed group is tried again", calls.filter(c => c[1] > 0).every(c => c[0] === 1) && calls.filter(c => c[1] > 0).length === 2, JSON.stringify(calls));
  ok("retry: the weak engine is named only where it was used", segs[1].eng === "MyMemory" && !segs[0].eng && !segs[2].eng, JSON.stringify(segs));
  // 2. nothing fails: one round, plain strings still work
  calls = []; segs = mk();
  await C.translateSegs(segs, "bs", "en", async (x, k, round) => { calls.push(round); return "T " + x; }, () => {}, { rounds: 3, delay: 1 });
  ok("plain strings work and no extra rounds", calls.every(r => r === 0) && segs.every(g => g.tr.startsWith("T ")), JSON.stringify(calls));
  // 3. all fail: captions stay empty, no crash
  segs = mk();
  await C.translateSegs(segs, "bs", "en", async () => "", () => {}, { rounds: 2, delay: 1 });
  ok("all fail: empty, no crash", segs.every(g => g.tr === ""));
  // 4. cancelled in a later round
  let stop = false, threw = false;
  try { await C.translateSegs(mk(), "bs", "en", async (x, k, r) => { if (r === 0) stop = true; return ""; }, () => {}, { rounds: 3, delay: 1, shouldStop: () => stop }); } catch (e) { threw = e.message === "cancelled"; }
  ok("cancel is honoured between rounds", threw);
  // 5. chain: an engine that fails three times rests, the next one answers, and it is tried again after the pause
  let aCalls = 0, aWorks = false;
  const ch = T.chain([{ name: "A", run: async x => { aCalls++; if (!aWorks) throw new Error("boom"); return "A:" + x; } }, { name: "B", run: async x => "B:" + x }]);
  const r1 = [await ch.fn("1"), await ch.fn("2"), await ch.fn("3"), await ch.fn("4")];
  ok("chain: backup answers while A fails", r1.every(x => x.startsWith("B:")), JSON.stringify(r1));
  ok("chain: A rests after three failures (not asked a fourth time)", aCalls === 3, String(aCalls));
  aWorks = true; await new Promise(r => setTimeout(r, T.COOLDOWN_MS + 150));
  ok("chain: A is back after the pause", (await ch.fn("5")) === "A:5");
  // 6. timeout
  let to = "";
  try { await T.withTimeout(new Promise(() => {}), 30, "too slow"); } catch (e) { to = e.message; }
  ok("withTimeout gives up", to === "too slow");
  ok("withTimeout passes the result", (await T.withTimeout(Promise.resolve(7), 50)) === 7);
}
process.exit(fails ? 1 : 0);
