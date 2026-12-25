import worker from "../worker/legacy.js";
let fails = 0; const ok = (n, c, x) => { if (!c) { fails++; console.log("FAIL", n, x ?? ""); } };
const SITE = "https://site.acct.workers.dev";
const calls = []; let mode = "ok";
const env = {
  AI: { run: async (model, input) => {
    calls.push({ model, input });
    if (mode === "limit") throw new Error("you have used up your daily free allocation of 10,000 neurons");
    if (mode === "boom") throw new Error("something broke");
    if (mode === "noprompt" && "initial_prompt" in input) throw new Error("must NOT have additional properties");
    return { text: "dobar dan", word_count: 2, words: [{ word: "dobar", start: 0.1, end: 0.5 }, { word: "dan", start: 0.5, end: 0.9 }], vtt: "WEBVTT" };
  } },
  ASSETS: { fetch: async req => new Response("asset " + new URL(req.url).pathname, { status: 200 }) },
};
const req = (path, init = {}) => new Request(SITE + path, init);
const post = (origin, body, qs = "", e = env, extra = {}) => worker.fetch(req("/api/asr" + qs, { method: "POST", headers: { ...(origin ? { Origin: origin } : {}), ...extra }, body }), e);

// health
let r = await worker.fetch(req("/api/health"), env); let j = await r.json();
ok("health", r.status === 200 && j.ok && j.hasAI === true);
r = await worker.fetch(req("/api/health"), { ASSETS: env.ASSETS }); j = await r.json(); ok("health without the binding", j.ok && j.hasAI === false);
r = await worker.fetch(req("/api/asr"), env); j = await r.json(); ok("GET on /api/asr is a health check", j.ok && j.hasAI === true);
ok("JSON content type", (await worker.fetch(req("/api/health"), env)).headers.get("Content-Type").includes("application/json"));
ok("answers cannot be sniffed as another type", (await worker.fetch(req("/api/health"), env)).headers.get("X-Content-Type-Options") === "nosniff");

// the page files go to the assets
r = await worker.fetch(req("/index.html"), env); ok("page files go to assets", (await r.text()) === "asset /index.html");
r = await worker.fetch(req("/js/app.js"), { ASSETS: undefined }); ok("no assets binding means 404", r.status === 404);
r = await worker.fetch(req("/api/nothing"), env); ok("unknown API path is 404", r.status === 404 && (await r.json()).error);

// who may recognise
r = await post("https://evil.example", "AAAA"); ok("other site blocked", r.status === 403);
r = await post("https://site.acct.workers.dev.evil.example", "AAAA"); ok("look-alike address blocked", r.status === 403);
r = await post("http://site.acct.workers.dev", "AAAA"); ok("same host with another scheme blocked", r.status === 403);
r = await post(null, "AAAA"); ok("no Origin and no same-origin mark blocked", r.status === 403);
r = await post(null, "QUJD", "", env, { "Sec-Fetch-Site": "same-origin" }); ok("no Origin but same-origin mark passes", r.status === 200);
r = await post(null, "QUJD", "", env, { "Sec-Fetch-Site": "cross-site" }); ok("cross-site mark blocked", r.status === 403);
r = await post(SITE, "AAAA", "", { ASSETS: env.ASSETS }); ok("missing binding message", r.status === 500 && (await r.json()).error.message.includes("binding"));
r = await post(SITE, ""); ok("no audio", r.status === 400);
r = await post(SITE, "A".repeat(7 * 1024 * 1024)); ok("too big", r.status === 413);
r = await post(SITE, "AAAA", "", env, { "Content-Length": String(7 * 1024 * 1024) }); ok("too big by the declared length", r.status === 413);
r = await worker.fetch(req("/api/asr", { method: "PUT", headers: { Origin: SITE }, body: "x" }), env); ok("other methods refused", r.status === 405);
r = await worker.fetch(req("/api/asr", { method: "OPTIONS", headers: { Origin: SITE } }), env); ok("no cross-origin permission is given", r.status === 405 && !r.headers.get("Access-Control-Allow-Origin"));

// recognition
calls.length = 0; r = await post(SITE, "QUJD", "?language=bs"); j = await r.json();
ok("normal call", r.status === 200 && j.words.length === 2 && calls[0].model === "@cf/openai/whisper-large-v3-turbo" && calls[0].input.audio === "QUJD" && calls[0].input.language === "bs" && calls[0].input.task === "transcribe", JSON.stringify(calls));
ok("answer is not cached", r.headers.get("Cache-Control") === "no-store");
calls.length = 0; await post(SITE, "QUJD", "?language=../x"); ok("bad language ignored", !("language" in calls[0].input));
calls.length = 0; await post(SITE, "QUJD"); ok("no language means automatic", !("language" in calls[0].input));
calls.length = 0; mode = "ok"; await post(SITE, "QUJD", "?prompt=" + encodeURIComponent("Ana Anić, Firma")); ok("term list passed on", calls[0].input.initial_prompt === "Ana Anić, Firma", JSON.stringify(calls));
calls.length = 0; await post(SITE, "QUJD", "?prompt=" + "x".repeat(900)); ok("term list cut", calls[0].input.initial_prompt.length === 400);
calls.length = 0; mode = "noprompt"; r = await post(SITE, "QUJD", "?prompt=abc"); ok("retried without the list when the model refuses it", r.status === 200 && calls.length === 2 && !("initial_prompt" in calls[1].input), JSON.stringify(calls));
mode = "limit"; calls.length = 0; r = await post(SITE, "QUJD", "?prompt=abc"); ok("used up allowance reported as 429, no second try", r.status === 429 && calls.length === 1, r.status + " " + calls.length);
mode = "boom"; r = await post(SITE, "QUJD"); ok("other failure is 502", r.status === 502 && (await r.json()).error.message === "something broke");
mode = "ok";

// model files
const sent = []; const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => { sent.push({ url: String(url), init }); return new Response("MODEL", { status: 206, headers: { "Content-Range": "bytes 0-4/10", "Set-Cookie": "a=b" } }); };
const P = "/api/hf/onnx-community/whisper-base_timestamped/resolve/main/onnx/encoder_model_q4.onnx";
r = await worker.fetch(req(P, { headers: { Range: "bytes=0-4" } }), env);
ok("model file forwarded", r.status === 206 && (await r.text()) === "MODEL" && sent[0].url === "https://huggingface.co/onnx-community/whisper-base_timestamped/resolve/main/onnx/encoder_model_q4.onnx", JSON.stringify(sent));
ok("range passed on", sent[0].init.headers.get("Range") === "bytes=0-4");
ok("cookies removed, cached by the browser", r.headers.get("Set-Cookie") === null && r.headers.get("Cache-Control").includes("max-age"));
ok("no open CORS on model files", !r.headers.get("Access-Control-Allow-Origin"));
sent.length = 0;
for (const bad of ["/api/hf/onnx-community/whisper-large_timestamped/resolve/main/x.onnx", "/api/hf/someone/else/resolve/main/x", "/api/hf/onnx-community/whisper-base_timestamped/resolve/main/../../../secret", "/api/hf/onnx-community/whisper-base_timestamped/resolve/main/%2e%2e/%2e%2e/x", "/api/hf/", "/api/hf/onnx-community/whisper-base_timestamped/resolve/other/x"]) {
  r = await worker.fetch(req(bad), env); ok("model path refused: " + bad, r.status === 403 && sent.length === 0, r.status);
}
r = await worker.fetch(req(P, { method: "POST", body: "x" }), env); ok("model files only by GET or HEAD", r.status === 405);
globalThis.fetch = realFetch;

console.log(fails ? "WORKER FAILED " + fails : "WORKER ALL PASSED");
process.exit(fails ? 1 : 0);
