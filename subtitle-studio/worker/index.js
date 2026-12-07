// Subtitle Studio, the Cloudflare Worker.
// One Worker serves the page (the files in ./public, which Cloudflare answers before this code runs) and a small API:
//   GET  /api/health   : {ok, hasAI}, used by the page to find out that the API is here
//   POST /api/asr      : speech recognition with Workers AI (Whisper large v3 turbo); GET on the same path is a health check too
//   GET  /api/hf/...   : only the Whisper model files from Hugging Face (the browser may not download them directly)
// Only the page of this same address may call the API. That keeps other sites from spending the free daily allowance,
// but it is not a lock: a program outside a browser can send any Origin header.

const MODEL = "@cf/openai/whisper-large-v3-turbo";
const MAX_CHARS = 6 * 1024 * 1024;   // about 4.5 MB of audio per request (the page sends pieces of 40 seconds)
const HF_ALLOWED = /^\/onnx-community\/whisper-(tiny|base|small)_timestamped\/resolve\/main\/[A-Za-z0-9_.\-\/]+$/;
const LIMIT_RE = /neuron|quota|allocation|limit|429/i;

const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), {
  status,
  headers: { ...headers, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
});
const fail = (status, message) => json({ error: { message } }, status);

// true when the request comes from the page of this same address
function fromThisSite(req, url) {
  const origin = req.headers.get("Origin");
  if (origin) return origin === url.origin;
  return req.headers.get("Sec-Fetch-Site") === "same-origin";
}

async function recognise(req, url, env) {
  if (!fromThisSite(req, url)) return fail(403, "This address is not allowed.");
  if (!env.AI) return fail(500, "The Workers AI binding is missing (variable name AI).");
  if (Number(req.headers.get("Content-Length") || 0) > MAX_CHARS) return fail(413, "The audio piece is too large.");
  // the body is the audio as base64 text (the page sends a WAV file), passed on as it is: no work for the Worker's processor
  const audio = (await req.text()).trim();
  if (!audio) return fail(400, "No audio.");
  if (audio.length > MAX_CHARS) return fail(413, "The audio piece is too large.");
  const lang = url.searchParams.get("language") || "";
  const input = { audio, task: "transcribe" };
  if (/^[a-z]{2,3}$/.test(lang)) input.language = lang;
  // a short list of names and terms that helps the model to spell them right (optional)
  const prompt = (url.searchParams.get("prompt") || "").slice(0, 400);
  if (prompt) input.initial_prompt = prompt;
  try {
    let out;
    try { out = await env.AI.run(MODEL, input); }
    catch (e) {
      // if the model does not accept the list of terms, try once more without it
      if (!prompt || LIMIT_RE.test(String((e && e.message) || e))) throw e;
      delete input.initial_prompt;
      out = await env.AI.run(MODEL, input);
    }
    return json(out);
  } catch (e) {
    const msg = String((e && e.message) || e);
    // when the free daily allowance is used up, the error says so: report it as "too many requests"
    return fail(LIMIT_RE.test(msg) ? 429 : 502, msg.slice(0, 300));
  }
}

async function modelFile(req, url) {
  if (req.method !== "GET" && req.method !== "HEAD") return fail(405, "Method not allowed.");
  const path = url.pathname.slice("/api/hf".length);
  if (!HF_ALLOWED.test(path) || path.includes("..")) return fail(403, "Not allowed.");
  const headers = new Headers();
  const range = req.headers.get("Range");
  if (range) headers.set("Range", range);
  const r = await fetch("https://huggingface.co" + path, { method: req.method, headers, redirect: "follow" });
  const out = new Headers(r.headers);
  out.delete("set-cookie");
  out.set("Cache-Control", "public, max-age=86400");
  return new Response(r.body, { status: r.status, headers: out });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (p === "/api/health") return json({ ok: true, hasAI: !!env.AI });
    if (p === "/api/asr") {
      if (req.method === "GET") return json({ ok: true, hasAI: !!env.AI });
      if (req.method === "POST") return recognise(req, url, env);
      return fail(405, "Method not allowed.");
    }
    if (p.startsWith("/api/hf/")) return modelFile(req, url);
    if (p.startsWith("/api/")) return fail(404, "Not found.");
    // anything else is a page file; Cloudflare normally answers those before this code runs
    return env.ASSETS ? env.ASSETS.fetch(req) : new Response("Not found", { status: 404 });
  },
};
