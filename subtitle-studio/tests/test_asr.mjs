import * as A from "../public/js/asr.js";
import * as C from "../public/js/core.js";
let fails = 0;
const ok = (name, cond, extra) => { if (!cond) { fails++; console.log("FAIL", name, extra ?? ""); } };
const now = Date.UTC(2026, 11, 3, 12, 0, 0);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// order of the engines
ok("auto without a key: Cloudflare, then the computer", eq(A.engineOrder({ mode: "auto", now }), ["cloudflare", "local"]), A.engineOrder({ mode: "auto", now }));
ok("auto with a Groq key: Groq first", eq(A.engineOrder({ mode: "auto", groqKey: "gsk_x", now }), ["groq", "cloudflare", "local"]));
ok("blank key is no key", eq(A.engineOrder({ mode: "auto", groqKey: "   ", now }), ["cloudflare", "local"]));
ok("an engine that rests is skipped", eq(A.engineOrder({ mode: "auto", groqKey: "k", cool: { groq: now + 1000 }, now }), ["cloudflare", "local"]));
ok("a rested engine is used again", eq(A.engineOrder({ mode: "auto", groqKey: "k", cool: { groq: now - 1 }, now }), ["groq", "cloudflare", "local"]));
ok("all rest: the computer", eq(A.engineOrder({ mode: "auto", groqKey: "k", cool: { groq: now + 5, cloudflare: now + 5 }, now }), ["local"]));
ok("no Worker address: no Cloudflare", eq(A.engineOrder({ mode: "auto", hasCloudflare: false, now }), ["local"]));
ok("manual Cloudflare ignores the Groq key", eq(A.engineOrder({ mode: "cloudflare", groqKey: "k", now }), ["cloudflare", "local"]));
ok("manual Groq without a key: the computer", eq(A.engineOrder({ mode: "groq", now }), ["local"]));
ok("manual Groq with a key", eq(A.engineOrder({ mode: "groq", groqKey: "k", now }), ["groq", "local"]));
ok("computer only", eq(A.engineOrder({ mode: "browser", groqKey: "k", now }), ["local"]));

// renewal of the allowance
ok("next midnight UTC", A.nextUtcMidnight(now) === Date.UTC(2026, 11, 4), A.nextUtcMidnight(now));
ok("next midnight UTC at the end of the year", A.nextUtcMidnight(Date.UTC(2026, 11, 31, 23, 59)) === Date.UTC(2027, 0, 1));

// kinds of failure
ok("401 is a wrong key", A.classifyError(401, "Invalid API Key") === "auth");
ok("daily allowance of Cloudflare", A.classifyError(429, "you have used up your daily free allocation of 10,000 neurons") === "quota");
ok("daily limit of Groq", A.classifyError(429, "Rate limit reached ... on audio seconds per day (ASD)") === "quota");
ok("short rate limit", A.classifyError(429, "Rate limit reached ... please try again in 5s") === "rate");
ok("server error", A.classifyError(502, "something broke") === "other");

// waiting time from a message
ok("wait: minutes and seconds", Math.abs(A.waitFromMessage("Please try again in 7m12.5s.") - 432.5) < 1e-9, A.waitFromMessage("Please try again in 7m12.5s."));
ok("wait: hours and minutes", A.waitFromMessage("try again in 1h2m") === 3720);
ok("wait: seconds only", A.waitFromMessage("Please try again in 5s") === 5 && A.waitFromMessage("Please try again in 1.5s") === 1.5);
ok("wait: milliseconds are not minutes", A.waitFromMessage("Please try again in 250ms") === 0, A.waitFromMessage("Please try again in 250ms"));
ok("wait: not said", A.waitFromMessage("something broke") === 0 && A.waitFromMessage("") === 0);

// terms list
ok("terms: separators, duplicates", A.glossaryPrompt("Ana\nBrdo; ana, Čaj") === "Ana, Brdo, Čaj", A.glossaryPrompt("Ana\nBrdo; ana, Čaj"));
ok("terms: cut at a whole term", A.glossaryPrompt("aaaa, bbbb, cccc", 10) === "aaaa, bbbb", A.glossaryPrompt("aaaa, bbbb, cccc", 10));
ok("terms: empty", A.glossaryPrompt("  \n ") === "" && A.glossaryPrompt(undefined) === "");

// words of an answer
let w = A.partWords({ words: [{ word: " dobar", start: 0.1, end: 0.5 }, { word: "dan", start: 0.5, end: 0.9 }, { word: "", start: 1, end: 1.1 }] }, 10, 2);
ok("words moved to the time of the whole sound, empty ones dropped", w.length === 2 && Math.abs(w[0].s - 10.1) < 1e-9 && w[1].w === "dan", JSON.stringify(w));
w = A.partWords({ text: "jedan dva tri četiri" }, 5, 4);
ok("no word times: spread evenly", w.length === 4 && Math.abs(w[1].s - 6) < 1e-9 && Math.abs(w[3].e - 9) < 1e-9, JSON.stringify(w));
ok("nothing in the answer", A.partWords({}, 0, 3).length === 0 && A.partWords(null, 0, 3).length === 0);

// language of an answer
ok("language from a name", A.languageOf({ language: "bosnian" }, C.LANGS) === "bs");
ok("language from transcription_info", A.languageOf({ transcription_info: { language: "croatian" } }, C.LANGS) === "hr");
ok("language from a code", A.languageOf({ language: "en" }, C.LANGS) === "en");
ok("unknown language", A.languageOf({}, C.LANGS) === "auto" && A.languageOf({ language: "klingon" }, C.LANGS) === "auto");

// Worker addresses found from the address of the page
ok("sibling of a workers.dev page", A.siblingHost("site.acct.workers.dev", "asr-proxy") === "https://asr-proxy.acct.workers.dev");
ok("sibling: upper case host", A.siblingHost("Site.Acct.Workers.Dev", "hf-proxy") === "https://hf-proxy.acct.workers.dev");
ok("sibling: custom domain gives nothing", A.siblingHost("studio.example.com", "asr-proxy") === "" && A.siblingHost("localhost", "x") === "" && A.siblingHost("127.0.0.1", "x") === "" && A.siblingHost("", "x") === "");
ok("sibling: bare account host gives nothing", A.siblingHost("acct.workers.dev", "asr-proxy") === "");
ok("sibling: other domain that only ends alike gives nothing", A.siblingHost("a.b.workers.dev.evil.com", "asr-proxy") === "");

console.log(fails ? "FAILED " + fails : "ASR ALL PASSED"); process.exit(fails ? 1 : 0);
