import json, subprocess, sys, threading, time, http.server, socketserver, functools, os, urllib.parse, re
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # the repository folder
OUT = "/tmp/ss_ui_out"; os.makedirs(OUT, exist_ok=True)   # screenshots and exported files go here, not into the repository
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        self.send_header("Cache-Control", "no-store"); super().end_headers()
srv = socketserver.TCPServer(("127.0.0.1", 0), functools.partial(Q, directory=ROOT)); PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{PORT}/public/index.html"
fails = []
def check(n, c, x=""):
    print(("PASS " if c else "FAIL ") + n + ("" if c else " | " + str(x)[:400]))
    if not c: fails.append(n)
INIT = """
window.__ASR_HOST__ = 'https://asr-proxy.testacct.workers.dev'; window.__HF_HOST__ = 'https://hf-proxy.testacct.workers.dev';
window.__WORKER_URL__ = '/tests/mock-worker.js' + (location.hash.includes('detfail') ? '?detfail' : '');
if (location.hash.includes('discover')) { delete window.__ASR_HOST__; delete window.__HF_HOST__; }
if (location.hash.includes('nochrome')) { delete window.Translator; }
if (location.hash.includes('nowc')) { delete window.VideoEncoder; }
{ const og = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { const v = og.call(this, k); if (k === 'ss_set3') { try { const j = JSON.parse(v || '{}'); if (!location.hash.includes('groq')) j.asr = 'browser'; if (!location.hash.includes('firstrun')) j.setupDone = true; return JSON.stringify(j); } catch (e) {} } return v; }; }
"""
CORS = {"access-control-allow-origin": "*"}
STATE = {"google": "ok", "mm": "ok", "gcalls": 0, "mcalls": 0, "gem": [], "asr": "ok", "asrcalls": [], "asr429": 0, "groq": "ok", "groqcalls": [], "gemfix": "same", "health": "ok", "gemrate": [], "gemget": []}
def google_route(route, request):
    STATE["gcalls"] += 1
    if STATE["google"] != "ok":
        route.fulfill(status=500, headers=CORS, body="x"); return
    if request.method == "POST":
        q = urllib.parse.parse_qs(request.post_data or "").get("q", [""])[0]
    else:
        q = urllib.parse.parse_qs(urllib.parse.urlparse(request.url).query).get("q", [""])[0]
    route.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps([[["EN: " + q, q, None, None, 1]], None, "bs"]))
def mm_route(route, request):
    STATE["mcalls"] += 1
    if STATE["mm"] != "ok":
        route.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps({"responseStatus": 403, "responseData": {"translatedText": "MYMEMORY WARNING"}})); return
    q = urllib.parse.parse_qs(urllib.parse.urlparse(request.url).query).get("q", [""])[0]
    route.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps({"responseStatus": 200, "responseData": {"translatedText": "MM: " + q}}))
ASR_JSON = {"text": "Dobar dan svima ovo je test", "word_count": 6, "vtt": "WEBVTT", "transcription_info": {"language": "bosnian", "language_probability": 0.97, "duration": 8.0},
  "words": [{"word": w, "start": 0.3 + 0.35 * i, "end": 0.6 + 0.35 * i} for i, w in enumerate("Dobar dan svima ovo je test".split())]}
def asr_route(route, request):
    if request.method == "OPTIONS":
        route.fulfill(status=204, headers={**CORS, "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS"}); return
    if request.method == "GET":
        route.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps({"ok": True, "hasAI": STATE["asr"] != "noai"})); return
    body = request.post_data or ""
    q = urllib.parse.parse_qs(urllib.parse.urlparse(request.url).query)
    STATE["asrcalls"].append({"url": request.url.split("?")[0], "secs": max(0.0, (len(body) * 3 / 4 - 44) / 32000), "chars": len(body), "lang": q.get("language", [""])[0], "prompt": q.get("prompt", [""])[0], "wav": body.startswith("UklGR")})   # "UklGR" is base64 for RIFF
    if STATE["asr"] in ("sentences", "silent"):
        # words for the whole piece that was sent: sentences of 5 words (0.4 s each), 0.5 s between sentences, the last word with a full stop
        secs = STATE["asrcalls"][-1]["secs"]; ws = []; tt = 0.3; k = 0
        while STATE["asr"] == "sentences" and tt + 0.5 < secs:
            for i in range(5):
                if tt + 0.5 >= secs: break
                ws.append({"word": "Rečenica%d%s" % (k, "." if i == 4 else ""), "start": round(tt, 2), "end": round(tt + 0.4, 2)})
                tt += 0.4 + (0.5 if i == 4 else 0)
            k += 1
        j = dict(ASR_JSON); j["words"] = ws; j["text"] = " ".join(w["word"] for w in ws); j["word_count"] = len(ws)
        route.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps(j)); return
    if STATE["asr"] == "down":
        route.fulfill(status=502, content_type="application/json", headers=CORS, body=json.dumps({"error": {"message": "Workers AI binding is missing"}})); return
    if STATE["asr"] == "quota":
        route.fulfill(status=429, content_type="application/json", headers=CORS, body=json.dumps({"error": {"message": "daily free allocation of neurons used up"}})); return
    if STATE["asr"] == "429once" and STATE["asr429"] == 0:
        STATE["asr429"] = 1
        route.fulfill(status=429, content_type="application/json", headers={**CORS, "retry-after": "1"}, body=json.dumps({"error": {"message": "slow down"}})); return
    j = dict(ASR_JSON)
    if STATE["asr"] == "nolang": j.pop("transcription_info")
    route.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps(j))
def health_route(route, request):
    h = STATE["health"]
    if h == "404": route.fulfill(status=404, content_type="text/plain", body="not found"); return
    if h == "html": route.fulfill(status=200, content_type="text/html", body="<!doctype html><title>page</title>"); return
    route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "hasAI": h != "noai"}))
def gem_route(route, request):
    if request.method == "GET":          # key check: the list of models, answered only for the good key
        good = request.headers.get("x-goog-api-key") == "AIza_good"; STATE["gemget"].append((request.headers.get("x-goog-api-key"), request.url))
        route.fulfill(status=200 if good else 400, content_type="application/json", headers={**CORS, "access-control-allow-headers": "*"}, body=json.dumps({"models": []} if good else {"error": {"message": "API key not valid"}})); return
    if request.method == "OPTIONS":
        route.fulfill(status=204, headers={**CORS, "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS"}); return
    body = json.loads(request.post_data)
    prompt = body["contents"][0]["parts"][0]["text"]
    STATE["gem"].append({"key": request.headers.get("x-goog-api-key"), "prompt": prompt})
    if prompt.startswith("You correct the output"):
        lines = [l for l in prompt.splitlines() if re.match(r"^\d+\| ", l)]
        def fixed(l):
            n, txt = l.split("|", 1); txt = txt.strip()
            if STATE["gemfix"] == "ok": txt = txt.rstrip(".") + "."
            elif STATE["gemfix"] == "rewrite": txt = "Potpuno druga rečenica koja nema veze s izgovorenim"
            return n + "| " + txt
        out = "\n".join(fixed(l) for l in lines)
        route.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps({"candidates": [{"content": {"parts": [{"text": out}]}}]})); return
    if '"number| score| title"' in prompt:
        lines = [l for l in prompt.splitlines() if re.match(r"^\d+\| ", l)]
        STATE["gemrate"].append(len(lines))
        out = "\n".join("%d| %d| %s" % (i + 1, i + 1, "<i>Prvi</i> klip" if i == 0 else "Naslov %d" % (i + 1)) for i in range(len(lines)))
        route.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps({"candidates": [{"content": {"parts": [{"text": out}]}}]})); return
    if "number| text" in prompt:
        lines = [l for l in prompt.splitlines() if re.match(r"^\d+\| ", l)]
        last = []
        for l in lines:
            if l.startswith("1| "): last = []
            last.append(l)
        out = "\n".join(l.split("|", 1)[0] + "| P: " + l.split("|", 1)[1].strip() for l in last)
    else:
        out = "GEM: " + prompt.split("\n\n", 1)[1]
    route.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps({"candidates": [{"content": {"parts": [{"text": out}]}}]}))

def row(pg, i):
    """the caption list shows one line per caption; the editor of a row opens by a click on its line"""
    r = pg.locator("#rows .row").nth(i)
    if "open" not in (r.get_attribute("class") or ""):
        r.locator(".rsum").click()
    return r


def reveal_all(pg):
    """the settings are in sections now; the older checks need all fields reachable"""
    pg.evaluate("document.querySelectorAll('#mdSettings .setsec').forEach(x => { x.hidden = false; })")

GROQ_WORDS = "Groq prepoznaje ovu rečenicu veoma dobro".split()
def groq_route(route, request):
    h = {**CORS, "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS"}
    if request.method == "OPTIONS":
        route.fulfill(status=204, headers=h); return
    if request.url.endswith("/models"):
        good = request.headers.get("authorization") == "Bearer gsk_good"
        route.fulfill(status=200 if good else 401, content_type="application/json", headers=h, body=json.dumps({"data": []} if good else {"error": {"message": "Invalid API Key"}})); return
    raw = (request.post_data_buffer or b"").decode("utf-8", "replace")
    field = lambda n: (re.search(r'name="%s"\r\n\r\n(.*?)\r\n--' % re.escape(n), raw, re.S) or [None, None])[1]
    STATE["groqcalls"].append({"auth": request.headers.get("authorization"), "model": field("model"), "lang": field("language"), "prompt": field("prompt"), "gran": field("timestamp_granularities[]"), "file": 'filename="audio.wav"' in raw, "fmt": field("response_format")})
    if STATE["groq"] == "auth":
        route.fulfill(status=401, content_type="application/json", headers=h, body=json.dumps({"error": {"message": "Invalid API Key"}})); return
    if STATE["groq"] == "daily":
        route.fulfill(status=429, content_type="application/json", headers=h, body=json.dumps({"error": {"message": "Rate limit reached for model whisper-large-v3-turbo on audio seconds per day (ASD): Limit 28800"}})); return
    if STATE["groq"] == "longwait":
        route.fulfill(status=429, content_type="application/json", headers={**h, "retry-after": "600"}, body=json.dumps({"error": {"message": "Rate limit reached on audio seconds per hour (ASH). Please try again in 10m0s."}})); return
    words = [{"word": w, "start": round(0.3 + 0.4 * i, 2), "end": round(0.65 + 0.4 * i, 2)} for i, w in enumerate(GROQ_WORDS)]
    route.fulfill(status=200, content_type="application/json", headers=h, body=json.dumps({"task": "transcribe", "language": "bosnian", "duration": 8.0, "text": " ".join(GROQ_WORDS), "words": words, "segments": []}))

with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--autoplay-policy=no-user-gesture-required"], headless=True)
    def new_page(hash="", ctx=None):
        ctx = ctx or br.new_context(accept_downloads=True, viewport={"width": 1280, "height": 900})
        pg = ctx.new_page()
        pg.errors = []
        pg.on("pageerror", lambda e: pg.errors.append(str(e)))
        pg.on("console", lambda m: pg.errors.append("console:" + m.text) if m.type == "error" else None)
        pg.on("dialog", lambda d: d.accept("Moj sablon") if d.type == "prompt" else d.accept())
        pg.add_init_script(INIT)
        pg.route("https://translate.googleapis.com/**", google_route)
        pg.route("https://api.mymemory.translated.net/**", mm_route)
        pg.route("https://generativelanguage.googleapis.com/**", gem_route)
        pg.route("https://asr-proxy.testacct.workers.dev/**", asr_route)
        pg.route("**/api/health", health_route)
        pg.route("**/api/asr**", asr_route)
        pg.route("https://my.example/**", asr_route)
        pg.route("https://api.groq.com/**", groq_route)
        pg.goto(URL + hash)
        return pg
    def wait_idle(pg, to=60000):
        pg.wait_for_function("document.querySelector('#mdBusy').hidden", timeout=to)
    # ---------------- 1. home screen
    pg = new_page()
    check("home shown, editor hidden", pg.is_visible("#home") and not pg.is_visible("#editor"))
    check("home in Bosnian", "Prevuci" in pg.inner_text("#drop") or "video" in pg.inner_text("#drop").lower(), pg.inner_text("#drop"))
    check("language selects filled", pg.locator("#hLang option").count() >= 40 and pg.locator("#hTgt option").count() >= 40)
    check("export button hidden on home", not pg.is_visible("#btnExport"))
    check("no data-i left empty", pg.evaluate("[...document.querySelectorAll('[data-i]')].filter(e=>!e.textContent.trim() && !e.title).length") == 0)
    pg.click("#btnSettings"); reveal_all(pg); pg.click("#uiSw button[data-ui=en]")
    check("switch to English", "Settings" in pg.inner_text("#mdSettings h2"), pg.inner_text("#mdSettings h2"))
    pg.click("[data-close=mdSettings]")
    check("home English", "Drop" in pg.inner_text("#drop") or "video" in pg.inner_text("#drop").lower(), pg.inner_text("#drop"))
    pg.click("#btnSettings"); reveal_all(pg); pg.click("#uiSw button[data-ui=bs]"); pg.click("[data-close=mdSettings]")
    # ---------------- 2. open short video, full automatic flow
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000)
    wait_idle(pg)
    S = pg.evaluate("({n: __ss.segs.length, lang: __ss.srcLang, tr: __ss.segs.map(g=>g.tr), src: __ss.segs.map(g=>g.src), t: __ss.segs.map(g=>[g.s,g.e])})")
    print("   segments:", json.dumps(S, ensure_ascii=False)[:600])
    check("language detected bs", S["lang"] == "bs", S["lang"])
    check("segments made", S["n"] >= 2, S)
    check("all translated by Google", all(t.strip() for t in S["tr"]) and "EN: " in S["tr"][0], S["tr"])
    check("rows rendered", pg.locator("#rows .row").count() == S["n"])
    check("timeline blocks", pg.locator("#tlBlocks .tlb.cap").count() == S["n"])
    check("export enabled", not pg.is_disabled("#btnExport") and pg.is_visible("#btnExport"))
    check("file name shown", "test.webm" in pg.inner_text("#fileName"))
    row(pg, 0)
    check("translated field label", "en" in pg.inner_text("#rows .row.open .flab").lower() or "engleski" in pg.inner_text("#rows .row.open .flab").lower(), pg.inner_text("#rows .row.open .flab"))
    # preview shows a cue when seeking into a caption
    s0 = S["t"][0][0]
    pg.evaluate(f"document.querySelector('#vid').currentTime = {s0 + 0.5}")
    pg.wait_for_function("document.querySelector('#sub').textContent.includes('EN:') || document.querySelector('#sub').textContent.length > 3", timeout=5000)
    check("caption preview text", "EN:" in pg.inner_text("#sub"), pg.inner_text("#sub"))
    check("preview centred in the zone in the lower part of the picture", pg.evaluate("(()=>{const w=document.querySelector('#subWrap'),st=document.querySelector('#stage')||document.querySelector('#layer');const H=document.querySelector('#layer').clientHeight,W=document.querySelector('#layer').clientWidth;return parseFloat(w.style.top)>H*0.5 && Math.abs(parseFloat(w.style.left)-W/2)<2 && w.style.transform.includes('-50%')})()"))
    pg.screenshot(path=OUT + "/shot_editor.png")
    # ---------------- 3. edit, undo, redo
    ta = row(pg, 0).locator("[data-f=tr]")
    ta.fill("Hello everyone, my own text")
    time.sleep(0.7)
    check("edit applied to cues", any("my own text" in " ".join(c["lines"]) for c in pg.evaluate("__ss.cues")))
    pg.keyboard.press("Escape")
    pg.click("#btnUndo")
    check("undo restores", pg.evaluate("__ss.segs[0].tr").startswith("EN: "), pg.evaluate("__ss.segs[0].tr"))
    pg.click("#btnRedo")
    check("redo reapplies", "my own text" in pg.evaluate("__ss.segs[0].tr"))
    # ---------------- 4. row menu: split, merge, add, delete
    n0 = pg.evaluate("__ss.segs.length")
    row(pg, 0).locator("[data-a=more]").click()
    pg.evaluate(f"document.querySelector('#vid').currentTime = {S['t'][0][0] + 0.8}")
    time.sleep(0.4)
    row(pg, 0).locator("[data-a=split]").click()
    check("split adds a caption", pg.evaluate("__ss.segs.length") == n0 + 1, pg.evaluate("__ss.segs.length"))
    row(pg, 0).locator("[data-a=more]").click()
    row(pg, 0).locator("[data-a=merge]").click()
    check("merge removes it again", pg.evaluate("__ss.segs.length") == n0)
    pg.click("#btnAdd")
    check("add caption", pg.evaluate("__ss.segs.length") == n0 + 1)
    row(pg, 0).locator("[data-a=more]").click()
    idx_new = pg.evaluate("__ss.segs.findIndex(g=>!g.src && !g.tr)")
    row(pg, idx_new).locator("[data-a=more]").click()
    row(pg, idx_new).locator("[data-a=del]").click()
    check("delete caption", pg.evaluate("__ss.segs.length") == n0)
    # ---------------- 5. manual translate this line and Claude paste
    row(pg, 1).locator("[data-f=tr]").fill("")
    row(pg, 1).locator("[data-a=more]").click()
    row(pg, 1).locator("[data-a=tr]").click()
    pg.wait_for_function("__ss.segs[1].tr.length > 0", timeout=10000)
    check("translate this line works", True)
    pg.evaluate("document.querySelector('#p-lines details').open = true")
    pg.fill("#pasteBox", "1| First pasted\n2| Second pasted\nrubbish line")
    pg.click("#btnPaste")
    check("paste numbered lines", pg.evaluate("[__ss.segs[0].tr, __ss.segs[1].tr]") == ["First pasted", "Second pasted"], pg.evaluate("[__ss.segs[0].tr, __ss.segs[1].tr]"))
    # overlapping caption times must not give two captions at once
    e0 = pg.evaluate("__ss.segs[0].e")
    row(pg, 1).locator("[data-f=s]").fill(str(round(e0 - 0.6, 2)))
    time.sleep(0.2)
    cues = pg.evaluate("__ss.cues")
    check("cues never overlap", all(cues[i]["e"] <= cues[i+1]["s"] + 1e-6 for i in range(len(cues)-1)), cues)
    row(pg, 1).locator("[data-f=s]").fill(str(S["t"][1][0]))
    pg.context.grant_permissions(["clipboard-read", "clipboard-write"], origin=f"http://127.0.0.1:{PORT}")
    pg.click("#btnCopy")
    clip = pg.evaluate("navigator.clipboard.readText()")
    check("copy for Claude has numbered lines", "1| " in clip and "Improve" in clip or "Poboljšaj" in clip, clip[:200])
    # ---------------- 6. style tab
    pg.click(".tabs button[data-tab=look]")
    check("style panel visible", pg.is_visible("#p-look") and not pg.is_visible("#p-lines"))
    check("template chips", pg.locator("#tplList .chip").count() >= 6)
    pg.locator("#tplList .chip").nth(1).click()
    check("preset applied (Bold yellow)", pg.evaluate("__ss.style.font") == "Impact" and pg.evaluate("__ss.style.textColor").lower() == "#ffe600", pg.evaluate("__ss.style"))
    pg.locator("#tplList .chip").nth(5).click()
    check("karaoke shows highlight picker", pg.is_visible("#hlWrap"))
    pg.fill("#lkChars", "18"); pg.dispatch_event("#lkChars", "input")
    check("chars per line changes wrapping", all(max(len(l) for l in c["lines"]) <= 40 for c in pg.evaluate("__ss.cues")))
    pg.click("#btnSaveTpl")
    check("user template saved", pg.locator("#tplList .chip", has_text="Moj sablon").count() == 1)
    pg.locator("#tplList .chip").nth(0).click()
    check("sample caption in style tab", "caption" in pg.inner_text("#sub").lower() or "titlovi" in pg.inner_text("#sub").lower() or len(pg.inner_text("#sub")) > 5, pg.inner_text("#sub"))
    pg.screenshot(path=OUT + "/shot_style.png")
    # ---------------- 7. cover-ups
    pg.click(".tabs button[data-tab=hide]")
    box = pg.locator("#stage").bounding_box()
    pg.mouse.move(box["x"] + box["width"] * 0.2, box["y"] + box["height"] * 0.2)
    pg.mouse.down(); pg.mouse.move(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.35, steps=5); pg.mouse.up()
    check("cover drawn", pg.evaluate("__ss.covers.length") == 1, pg.evaluate("__ss.covers"))
    check("cover in list", pg.locator("#cvList .cvitem").count() == 1 and pg.is_visible("#cvProps"))
    check("cover on timeline", pg.locator("#tlBlocks .tlb.cov").count() == 1)
    pg.check("#cpHold")
    check("caption centered in cover (hold)", pg.is_visible("#lockNote") or pg.evaluate("__ss.covers[0].hold") is True)
    pg.select_option("#cpType", "blur")
    check("cover type blur", pg.evaluate("__ss.covers[0].type") == "blur")
    pg.screenshot(path=OUT + "/shot_covers.png")
    # ---------------- 8. exact frame, test clip
    pg.evaluate(f"document.querySelector('#vid').currentTime = {S['t'][0][0] + 0.6}")
    time.sleep(0.5)
    pg.click("#btnFrame")
    pg.wait_for_selector("#mdFrame:not([hidden])", timeout=10000)
    pg.wait_for_function("document.querySelector('#frameImg').naturalWidth > 10", timeout=10000)
    dims = pg.evaluate("[document.querySelector('#frameImg').naturalWidth, document.querySelector('#frameImg').naturalHeight]")
    check("frame check image rendered", dims[0] > 100, dims)
    pg.evaluate("document.querySelector('#frameImg').src").__class__
    pg.click("#mdFrame [data-close=mdFrame]")
    t0 = time.time()
    pg.click("#btnClip")
    pg.wait_for_selector("#mdClip:not([hidden])", timeout=40000)
    pg.wait_for_function("document.querySelector('#clipVid').src.startsWith('blob:')", timeout=10000)
    check("test clip made", time.time() - t0 < 25, time.time() - t0)
    pg.click("#mdClip [data-close=mdClip]")
    # ---------------- 9. SRT and export
    with pg.expect_download() as dl:
        pg.click("#btnExport"); pg.click("#btnSrt")
    srt = open(dl.value.path(), encoding="utf-8").read()
    check("srt has cues", "-->" in srt and len(srt) > 40, srt[:200])
    pg.evaluate("document.querySelector('#exSize').value = '480'")
    t0 = time.time()
    pg.click("#doExport")
    pg.wait_for_selector("#exResult:not([hidden])", timeout=60000)
    el = time.time() - t0
    href = pg.get_attribute("#exLink", "href"); name = pg.get_attribute("#exLink", "download")
    data = pg.evaluate("fetch(document.querySelector('#exLink').href).then(r=>r.arrayBuffer()).then(b=>Array.from(new Uint8Array(b)))")
    out = OUT + "/exported_" + name
    open(out, "wb").write(bytes(data))
    print("   export", name, len(data), "bytes in", round(el, 1), "s")
    check("export file made", len(data) > 20000, len(data))
    pr = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,width,height,duration", "-of", "json", out], capture_output=True, text=True)
    info = json.loads(pr.stdout or "{}").get("streams", [])
    print("   streams:", info)
    check("export keeps source size (video is smaller than 480)", any(s.get("codec_type") == "video" and s.get("width") == 320 and s.get("height") == 568 for s in info), info)
    check("export has audio stream", any(s.get("codec_type") == "audio" for s in info), info)
    pg.click("#exResult [data-close=mdExport]")
    check("no page errors", not pg.errors, pg.errors)
    # ---------------- 10. restore after reload
    pg.reload()
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000)
    time.sleep(1.5)
    check("earlier work restored (accepted dialog)", pg.evaluate("__ss.segs.length") == n0 and pg.evaluate("__ss.covers.length") == 1, pg.evaluate("[__ss.segs.length, __ss.covers.length]"))
    pg.context.close()
    # ---------------- 11. Google down: MyMemory fallback
    STATE.update(google="fail", mm="ok", gcalls=0, mcalls=0)
    pg = new_page()
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    S2 = pg.evaluate("__ss.segs.map(g=>g.tr)")
    check("MyMemory used when Google fails", S2 and all(t.strip() for t in S2) and S2[0].startswith("MM: "), S2)
    check("toast says who translated", "MyMemory" in pg.inner_text("#toast"), pg.inner_text("#toast"))
    pg.context.close()
    # ---------------- 12. all free engines down: kept source text, manual paths
    STATE.update(google="fail", mm="fail")
    pg = new_page("#nochrome")
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    S3 = pg.evaluate("({tr: __ss.segs.map(g=>g.tr), src: __ss.segs.map(g=>g.src)})")
    check("source text kept, no translation", all(t == "" for t in S3["tr"]) and all(s for s in S3["src"]), S3)
    check("failure note visible with manual hint", pg.is_visible("#trNote") and "Claude" in pg.inner_text("#trNote"), pg.inner_text("#trNote"))
    check("ghost captions still shown (source text)", pg.evaluate("__ss.cues.length") >= 1 and pg.evaluate("__ss.cues.every(c=>c.ghost)"))
    check("v17: export is allowed without captions (picture only)", not pg.is_disabled("#btnExport"))
    pg.evaluate("document.querySelector('#p-lines details').open = true")
    pg.fill("#pasteBox", "\n".join(f"{i+1}| Manual {i+1}" for i in range(len(S3["src"]))))
    pg.click("#btnPaste")
    check("manual paste gives captions to export", pg.evaluate("__ss.cues.length") >= 1)
    pg.context.close()
    # ---------------- 13. Gemini key: used as extra, polish
    STATE.update(google="fail", mm="fail", gem=[])
    pg = new_page("#nochrome")
    pg.evaluate("localStorage.setItem('ss_set3', JSON.stringify({ui:'bs',lang:'auto',tgt:'en',engine:'gemini',auto:true,gkey:'KEY123',polish:true}))")
    pg.reload()
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    S4 = pg.evaluate("__ss.segs.map(g=>g.tr)")
    check("Gemini translated and polished", S4 and all(t.strip() for t in S4) and S4[0].startswith("P: "), S4)
    check("Gemini key sent as header", STATE["gem"] and STATE["gem"][0]["key"] == "KEY123")
    pg.context.close()
    # ---------------- 14. same language: no translation needed
    STATE.update(google="ok", mm="ok")
    pg = new_page("#nochrome")
    pg.evaluate("localStorage.setItem('ss_set3', JSON.stringify({ui:'bs',lang:'bs',tgt:'bs',engine:'online',auto:true}))")
    pg.reload()
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    S5 = pg.evaluate("__ss.segs.map(g=>[g.src,g.tr])")
    check("same language copies the text", S5 and all(a == b for a, b in S5), S5)
    pg.context.close()
    # ---------------- 15. language detection failure
    pg = new_page("#detfail")
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    check("detect failure toast", "jezik" in pg.inner_text("#toast").lower() or "language" in pg.inner_text("#toast").lower(), pg.inner_text("#toast"))
    pg.context.close()
    # ---------------- 16. long video: clip finder
    long_path = "/tmp/long_test.mp4"
    if not os.path.exists(long_path):
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=5", "-f", "lavfi", "-i", "sine=frequency=300:sample_rate=16000", "-af", "volume='if(lt(mod(t,20),14),1,0.03)':eval=frame", "-t", "620", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", long_path], check=True)
    STATE.update(google="ok", mm="ok")
    pg = new_page("#nochrome")
    pg.set_input_files("#fileIn", long_path)
    pg.click("#chFind")
    pg.wait_for_selector("#clipsView:not([hidden])", timeout=30000)
    check("long video goes to clip finder", pg.is_visible("#clipsView") and not pg.is_visible("#editor"))
    pg.select_option("#cN", "5")
    pg.click("#btnFind")
    wait_idle(pg, 90000)
    nc = pg.locator("#cands .cand").count()
    check("clip candidates listed", nc >= 1, nc)
    cands = pg.evaluate("__ss.cands")
    print("   candidates:", [(c['rank'], round(c['s']), round(c['e'])) for c in cands][:6])
    check("candidates have sensible lengths", all(30 <= c["e"] - c["s"] <= 200 for c in cands), cands)
    pg.locator("#cands .cand").first.locator("[data-a=peek]").click()
    wait_idle(pg)
    check("read the start shows text", pg.locator("#cands .ctext").count() >= 1, pg.inner_text("#cands"))
    pg.locator("#cands .cand").first.locator("[data-a=edit]").click()
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    v = pg.evaluate("({t0: __ss.video.t0, dur: __ss.video.dur, w: __ss.video.windowed, n: __ss.segs.length})")
    check("clip opened as windowed editor", v["w"] and v["dur"] > 20, v)
    check("back to clips button visible", pg.is_visible("#btnBack"))
    pg.click("#btnBack")
    check("back shows finder", pg.is_visible("#clipsView"))
    pg.fill("#mFrom", "1:00"); pg.fill("#mTo", "1:40"); pg.click("#mOpen")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    check("manual range opens (60 to 100 s)", abs(pg.evaluate("__ss.video.t0") - 60) < 0.01 and abs(pg.evaluate("__ss.video.dur") - 40) < 0.01)
    check("no page errors (long)", not pg.errors, pg.errors)
    pg.context.close()
    # ---------------- 17. browser without WebCodecs: falls back to real time recording
    pg = new_page("#nowc")
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    pg.click("#btnExport"); pg.evaluate("document.querySelector('#exSize').value = '480'"); pg.click("#doExport")
    pg.wait_for_selector("#exResult:not([hidden])", timeout=60000)
    check("fallback export works without WebCodecs", pg.evaluate("document.querySelector('#exLink').download").startswith("test_subtitled."), pg.evaluate("document.querySelector('#exLink').download"))
    pg.context.close()
    # ---------------- 18. fast recognition on the server (Whisper in Cloudflare Workers AI, through the Worker)
    STATE["asr"] = "ok"; STATE["asrcalls"].clear()
    pg = new_page("#groq")
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    src = pg.evaluate("window.__ss.segs.map(g=>g.src).join(' ')")
    check("server recognition: audio sent as base64 WAV, language left to the server", len(STATE["asrcalls"]) >= 1 and all(c["wav"] and c["lang"] == "" for c in STATE["asrcalls"][:1]), STATE["asrcalls"])
    check("server recognition: captions from the answer", "Dobar dan" in src, src)
    check("server recognition: source language from the answer", pg.evaluate("window.__ss.srcLang") == "bs", pg.evaluate("window.__ss.srcLang"))
    check("server recognition: no errors", not pg.errors, pg.errors)
    pg.context.close()
    # the answer does not tell the language: still works
    STATE["asr"] = "nolang"; STATE["asrcalls"].clear()
    pg = new_page("#groq")
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    check("no language in the answer: captions and translation still made", "Dobar dan" in pg.evaluate("window.__ss.segs.map(g=>g.src).join(' ')") and any((g.get("tr") or "") for g in pg.evaluate("window.__ss.segs")), pg.evaluate("window.__ss.segs"))
    pg.context.close()
    # the server fails: fallback to the browser, with a message
    STATE["asr"] = "down"; STATE["asrcalls"].clear()
    pg = new_page("#groq")
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    check("server down: fallback gives captions from the browser model", "Dobar dan svima" in pg.evaluate("window.__ss.segs.map(g=>g.src).join(' ')"), pg.evaluate("window.__ss.segs.map(g=>g.src)"))
    check("server down: message shown", "Workers AI binding is missing" in pg.evaluate("document.body.innerText"), pg.evaluate("document.body.innerText")[:300])
    pg.context.close()
    # free allowance used up: no waiting, clear message, fallback
    STATE["asr"] = "quota"; STATE["asrcalls"].clear()
    pg = new_page("#groq")
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    check("quota used up: one request, message, fallback", len(STATE["asrcalls"]) == 1 and ("kvota" in pg.evaluate("document.body.innerText").lower() or "allowance" in pg.evaluate("document.body.innerText").lower()) and "Dobar dan svima" in pg.evaluate("window.__ss.segs.map(g=>g.src).join(' ')"), STATE["asrcalls"])
    pg.context.close()
    # rate limit: waits and tries again
    STATE["asr"] = "429once"; STATE["asr429"] = 0; STATE["asrcalls"].clear()
    pg = new_page("#groq")
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    check("429: retried and succeeded", len(STATE["asrcalls"]) == 2 and "Dobar dan" in pg.evaluate("window.__ss.segs.map(g=>g.src).join(' ')"), STATE["asrcalls"])
    # settings: check the server
    pg.click("#btnSettings"); reveal_all(pg); pg.click("#btnAsrTest")
    pg.wait_for_function("document.body.innerText.includes('radi') || document.body.innerText.includes('works')", timeout=5000)
    check("settings: server check says ok", True)
    pg.context.close()
    STATE["asr"] = "ok"
    # ---------------- 19. several engines: Groq with the user's own key, Cloudflare, the computer; order, fallback, glossary, correction
    def set_ui(pg, **kw):
        pg.click("#btnSettings"); reveal_all(pg)
        for k, v in kw.items():
            if k == "asr": pg.select_option("#setAsr", v)
            else: pg.fill("#" + k, v)
        pg.click("[data-close=mdSettings]")
    def run_file(pg):
        pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
        pg.click("#chWhole")
        pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
        return pg.evaluate("window.__ss.segs.map(g=>g.src).join(' ')")
    def reset_calls():
        STATE["asr"] = "ok"; STATE["groq"] = "ok"; STATE["gemfix"] = "same"; STATE["asrcalls"].clear(); STATE["groqcalls"].clear(); STATE["gem"].clear()
    # 19a. automatic: with a Groq key, Groq goes first and Cloudflare is not touched; the request has the right form
    reset_calls()
    pg = new_page("#groq"); set_ui(pg, setGroqKey="gsk_good", setGlossary="Ana Anić\nFirma")
    src = run_file(pg)
    gc = STATE["groqcalls"]
    check("auto with key: Groq recognized, Cloudflare untouched", "Groq prepoznaje" in src and len(gc) >= 1 and len(STATE["asrcalls"]) == 0, (src, gc, STATE["asrcalls"]))
    check("Groq request: key, model, word times, WAV file, details", gc and gc[0]["auth"] == "Bearer gsk_good" and gc[0]["model"] == "whisper-large-v3-turbo" and gc[0]["gran"] == "word" and gc[0]["file"] and gc[0]["fmt"] == "verbose_json", gc[:1])
    check("Groq request: the glossary goes along", gc and gc[0]["prompt"] == "Ana Anić, Firma", gc[:1])
    check("language from the Groq answer", pg.evaluate("window.__ss.srcLang") == "bs", pg.evaluate("window.__ss.srcLang"))
    check("Groq: no page errors", not pg.errors, pg.errors)
    # 19b. the same page, manual Cloudflare: Groq stays untouched, the glossary goes in the query
    reset_calls(); set_ui(pg, asr="cloudflare")
    pg.click("#btnListen"); wait_idle(pg)
    check("manual Cloudflare: Groq not called", len(STATE["groqcalls"]) == 0 and len(STATE["asrcalls"]) >= 1 and "Dobar dan" in pg.evaluate("window.__ss.segs.map(g=>g.src).join(' ')"), (STATE["groqcalls"], STATE["asrcalls"]))
    check("Cloudflare request: the glossary goes in the query", STATE["asrcalls"] and STATE["asrcalls"][0]["prompt"] == "Ana Anić, Firma", STATE["asrcalls"][:1])
    pg.context.close()
    # 19c. Groq rejects the key: falls to Cloudflare, with a message
    reset_calls(); STATE["groq"] = "auth"
    pg = new_page("#groq"); set_ui(pg, setGroqKey="gsk_bad")
    src = run_file(pg)
    check("wrong key: Cloudflare takes over", "Dobar dan" in src and len(STATE["groqcalls"]) == 1 and len(STATE["asrcalls"]) >= 1, (src, STATE["groqcalls"]))
    check("wrong key: message names Groq", "Groq" in pg.evaluate("document.body.innerText"), pg.evaluate("document.body.innerText")[:300])
    # 19d. a daily limit: Cloudflare takes over, and Groq rests for the next runs (kept in the browser)
    set_ui(pg, setGroqKey="gsk_good")   # a new key clears the rest after the wrong key
    reset_calls(); STATE["groq"] = "daily"
    pg.click("#btnListen"); wait_idle(pg)
    n1 = len(STATE["groqcalls"])
    check("daily limit: one request, then Cloudflare", n1 == 1 and "Dobar dan" in pg.evaluate("window.__ss.segs.map(g=>g.src).join(' ')"), n1)
    check("daily limit: Groq is resting", "groq" in pg.evaluate("localStorage.getItem('ss_cool') || ''"), pg.evaluate("localStorage.getItem('ss_cool')"))
    reset_calls()
    pg.click("#btnListen"); wait_idle(pg)
    check("resting Groq is skipped next time", len(STATE["groqcalls"]) == 0 and len(STATE["asrcalls"]) >= 1, STATE["groqcalls"])
    # a new key clears the rest
    set_ui(pg, setGroqKey="gsk_good"); reset_calls()
    pg.click("#btnListen"); wait_idle(pg)
    check("new key: Groq is used again", len(STATE["groqcalls"]) >= 1 and "Groq prepoznaje" in pg.evaluate("window.__ss.segs.map(g=>g.src).join(' ')"), STATE["groqcalls"])
    pg.context.close()
    # 19e. a long wait on Groq counts as a used up allowance (no waiting)
    reset_calls(); STATE["groq"] = "longwait"
    pg = new_page("#groq"); set_ui(pg, setGroqKey="gsk_good")
    t0 = time.time(); src = run_file(pg)
    check("long wait: no waiting, Cloudflare takes over", len(STATE["groqcalls"]) == 1 and "Dobar dan" in src and time.time() - t0 < 30, (len(STATE["groqcalls"]), time.time() - t0))
    pg.context.close()
    # 19f. manual Groq without a key: the computer
    reset_calls()
    pg = new_page("#groq"); set_ui(pg, asr="groq")
    src = run_file(pg)
    check("manual Groq without a key: the computer does it", len(STATE["groqcalls"]) == 0 and len(STATE["asrcalls"]) == 0 and "Dobar dan svima" in src, (src, STATE["groqcalls"]))
    pg.context.close()
    # 19g. checking the Groq key
    reset_calls()
    pg = new_page("#groq"); pg.click("#btnSettings"); reveal_all(pg)
    pg.click("#btnGroqTest"); pg.wait_for_function("document.body.innerText.includes('Prvo upiši')", timeout=5000)
    pg.fill("#setGroqKey", "gsk_good"); pg.click("#btnGroqTest"); pg.wait_for_function("document.body.innerText.includes('Groq ključ radi')", timeout=5000)
    pg.fill("#setGroqKey", "gsk_bad"); pg.click("#btnGroqTest"); pg.wait_for_function("document.body.innerText.includes('ne prihvata')", timeout=5000)
    check("key check says working and rejected", True)
    pg.click("#btnForgetGroq")
    check("forgetting the Groq key", pg.evaluate("JSON.parse(localStorage.getItem('ss_set3')).groqKey") == "", pg.evaluate("localStorage.getItem('ss_set3')"))
    pg.context.close()
    # 19h. correcting the text with Gemini: times stay, the original is kept and can be restored, a rewrite is refused
    reset_calls(); STATE["gemfix"] = "ok"
    pg = new_page("#groq"); set_ui(pg, setGKey="AIza_test", setGlossary="Ana Anić")
    src = run_file(pg)
    fixcalls = [g for g in STATE["gem"] if g["prompt"].startswith("You correct the output")]
    segs = pg.evaluate("window.__ss.segs")
    check("correction: Gemini called with the lines and the glossary", len(fixcalls) == 1 and "Ana Anić" in fixcalls[0]["prompt"] and "1| " in fixcalls[0]["prompt"], len(fixcalls))
    check("correction: text changed, original kept", all(g["src"].endswith(".") and g.get("orig") and not g["orig"].endswith(".") for g in segs), segs)
    check("correction: translation made from the corrected text", all((g["tr"] or "").endswith(".") for g in segs), segs)
    check("correction: restore button visible", pg.is_visible("#btnRestoreSrc"))
    t_before = [[g["s"], g["e"]] for g in segs]
    pg.click("#btnRestoreSrc")
    segs2 = pg.evaluate("window.__ss.segs")
    check("restore: original text back, times the same, button hidden", all(not g["src"].endswith(".") and "orig" not in g for g in segs2) and [[g["s"], g["e"]] for g in segs2] == t_before and not pg.is_visible("#btnRestoreSrc"), segs2)
    reset_calls(); STATE["gemfix"] = "rewrite"
    pg.click("#btnListen"); wait_idle(pg)
    segs3 = pg.evaluate("window.__ss.segs")
    check("correction: a rewrite is refused", all("Potpuno druga" not in g["src"] and "orig" not in g for g in segs3), segs3)
    reset_calls()
    set_ui(pg); pg.click("#btnSettings"); reveal_all(pg); pg.uncheck("#setFixText"); pg.click("[data-close=mdSettings]")
    STATE["gemfix"] = "ok"; pg.click("#btnListen"); wait_idle(pg)
    check("correction switched off: Gemini gets no correction request", not [g for g in STATE["gem"] if g["prompt"].startswith("You correct the output")], len(STATE["gem"]))
    check("correction: no page errors", not pg.errors, pg.errors)
    pg.context.close()
    reset_calls()
    # ---------------- 20. safe picture: the video is drawn on a canvas as well
    pg = new_page("#groq")
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    pg.evaluate("document.querySelector('#vid').currentTime = 1"); pg.wait_for_timeout(500)
    check("normal view: canvas not shown, video visible", pg.evaluate("getComputedStyle(document.querySelector('#pvc')).display") == "none" and pg.evaluate("getComputedStyle(document.querySelector('#vid')).opacity") == "1")
    pg.click("#btnSettings"); reveal_all(pg); pg.select_option("#setView", "safe"); pg.click("[data-close=mdSettings]")
    pg.evaluate("document.querySelector('#vid').currentTime = 2"); pg.wait_for_timeout(700)
    px = pg.evaluate("(() => { const c = document.querySelector('#pvc'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i+1] + d[i+2] > 60) n++; return [c.width, c.height, n / (d.length / 4)]; })()")
    check("safe view: canvas shown with the picture, video hidden", pg.evaluate("getComputedStyle(document.querySelector('#pvc')).display") == "block" and pg.evaluate("getComputedStyle(document.querySelector('#vid')).opacity") == "0" and px[0] > 0 and px[2] > 0.05, px)
    pg.evaluate("document.querySelector('#vid').currentTime = 6"); pg.wait_for_timeout(700)
    px2 = pg.evaluate("(() => { const c = document.querySelector('#pvc'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0, s = 0; for (let i = 0; i < d.length; i += 4) { s += d[i] + d[i+1] + d[i+2]; } return s; })()")
    px1 = pg.evaluate("(() => { document.querySelector('#vid').currentTime = 2; return 0; })()"); pg.wait_for_timeout(700)
    px3 = pg.evaluate("(() => { const c = document.querySelector('#pvc'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 4) { s += d[i] + d[i+1] + d[i+2]; } return s; })()")
    check("safe view: the picture follows seeking", px2 != px3, (px2, px3))
    pg.evaluate("document.querySelector('#vid').pause()")
    pg.click("#stage"); pg.wait_for_timeout(300)
    started = pg.evaluate("!document.querySelector('#vid').paused")
    pg.click("#stage"); pg.wait_for_timeout(300)
    check("safe view: clicking the picture still plays and pauses", started and pg.evaluate("document.querySelector('#vid').paused"), started)
    check("safe view: no page errors", not pg.errors, pg.errors)
    pg.context.close()
    # ---------------- 21. the page finds the Worker by itself: the same address, /api/health
    def run_clip(hash):
        STATE["asrcalls"].clear()
        pg = new_page(hash)
        pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
        pg.click("#chWhole")
        pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
        return pg
    STATE["asr"] = "ok"; STATE["health"] = "ok"
    pg = run_clip("#groq#discover")
    check("discovery: the Worker of the same address is used", len(STATE["asrcalls"]) >= 1 and STATE["asrcalls"][0]["url"].endswith("/api/asr") and STATE["asrcalls"][0]["url"].startswith("http://127.0.0.1:"), STATE["asrcalls"][:1])
    check("discovery: captions from the answer", "Dobar dan" in pg.evaluate("window.__ss.segs.map(g=>g.src).join(' ')"))
    pg.click("#btnSettings"); reveal_all(pg)
    check("discovery: the found addresses are shown as hints, the fields stay empty", pg.get_attribute("#setAsrHost", "placeholder").endswith("/api/asr") and pg.get_attribute("#setHost", "placeholder").endswith("/api/hf") and pg.input_value("#setAsrHost") == "" and pg.input_value("#setHost") == "")
    check("discovery: no page errors", not pg.errors, pg.errors)
    pg.context.close()
    for h, label in (("404", "no API on this address"), ("html", "an HTML answer is not the API"), ("noai", "the Worker has no AI binding")):
        STATE["health"] = h
        pg = run_clip("#groq#discover")
        check("discovery, " + label + ": Cloudflare is skipped, the computer does the work", len(STATE["asrcalls"]) == 0 and "Dobar dan" in pg.evaluate("window.__ss.segs.map(g=>g.src).join(' ')"), STATE["asrcalls"])
        check("discovery, " + label + ": no page errors", not [e for e in pg.errors if not (h == "404" and "404" in e)], pg.errors)   # the browser itself reports the 404 of the probe
        pg.context.close()
    STATE["health"] = "ok"
    pg = new_page("#groq#discover")   # from the home screen, so that nothing is left over from earlier work
    pg.evaluate("localStorage.setItem('ss_set3', JSON.stringify({asr: 'auto', asrHost: 'https://asr-proxy.old.workers.dev', host: 'https://hf-proxy.old.workers.dev'}))")
    pg.reload(); pg.wait_for_selector("#home", state="attached")
    pg.click("#btnSettings"); reveal_all(pg)
    check("saved automatic addresses of earlier versions are cleared", pg.input_value("#setAsrHost") == "" and pg.input_value("#setHost") == "", (pg.input_value("#setAsrHost"), pg.input_value("#setHost")))
    pg.fill("#setAsrHost", "https://my.example/api/asr"); pg.click("[data-close=mdSettings]")
    STATE["asrcalls"].clear()
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    check("an address typed in Settings wins over the found one", len(STATE["asrcalls"]) >= 1 and STATE["asrcalls"][0]["url"] == "https://my.example/api/asr", STATE["asrcalls"][:1])
    pg.context.close()
    # ---------------- 22. smart clipping: speech only in the candidates, borders on sentences, Gemini rating, words kept
    STATE["asr"] = "ok"; STATE["health"] = "ok"
    pg = new_page("#groq")
    pg.set_input_files("#fileIn", long_path)
    pg.click("#chFind")
    pg.wait_for_selector("#clipsView:not([hidden])", timeout=30000)
    pg.select_option("#cN", "5"); pg.select_option("#cLen", "30-75")
    pg.click("#btnFind"); wait_idle(pg, 90000)
    base = pg.evaluate("__ss.cands.map(c => [c.s, c.e])")
    STATE["asr"] = "sentences"; STATE["asrcalls"].clear(); STATE["gem"].clear(); STATE["gemrate"].clear()
    pg.click("#btnSmart")   # the question about replacing the list is accepted by the test
    wait_idle(pg, 180000)
    cands = pg.evaluate("__ss.cands")
    secs = sum(c["secs"] for c in STATE["asrcalls"])
    print("   smart: %d clips, %.0f s of audio recognized (video is 620 s), %d requests" % (len(cands), secs, len(STATE["asrcalls"])))
    check("smart: clips listed", 1 <= len(cands) <= 5, len(cands))
    check("smart: speech recognized only in the candidates, not in the whole video", 0 < secs < 0.8 * 620, secs)
    check("smart: borders stay near the audio finder's (within 9 s)", all(any(abs(c["s"] - b[0]) <= 9 and abs(c["e"] - b[1]) <= 9 for b in base) for c in cands), (base, [(c["s"], c["e"]) for c in cands]))
    check("smart: borders moved to sentence borders", sum(1 for c in cands if c.get("snapped")) >= 1, [(c["s"], c["e"], c.get("snapped")) for c in cands])
    check("smart: the card says so", "granice na rečenici" in pg.inner_text("#cands"), pg.inner_text("#cands")[:300])
    check("smart: text of the clip shown", "Rečenica" in pg.inner_text("#cands .ctext"), pg.inner_text("#cands")[:300])
    check("smart: words kept for the editor", all(len(c.get("words") or []) > 5 for c in cands), [len(c.get("words") or []) for c in cands])
    check("smart: no Gemini key, no Gemini request, no titles", not STATE["gemrate"] and not any(c.get("title") for c in cands) and [c["rank"] for c in cands] == list(range(1, len(cands) + 1)), (STATE["gemrate"], [c.get("title") for c in cands]))
    n_before = len(STATE["asrcalls"]); gem_before = len(STATE["gem"])
    pg.locator("#cands .cand").first.locator("[data-a=edit]").click()
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    segs = pg.evaluate("__ss.segs.map(g => [g.s, g.e, g.src])")
    check("smart: opening a clip does not recognize it again", len(STATE["asrcalls"]) == n_before, (len(STATE["asrcalls"]), n_before))
    check("smart: the clip has captions from the kept words, times inside the clip", len(segs) >= 2 and "Rečenica" in segs[0][2] and all(g[0] >= 0 and g[1] <= pg.evaluate("__ss.video.dur") + 0.5 for g in segs), segs[:3])
    check("smart: no page errors (no key)", not pg.errors, pg.errors)
    pg.context.close()
    # with a Gemini key: rating, titles, order
    STATE["asr"] = "sentences"; STATE["asrcalls"].clear(); STATE["gem"].clear(); STATE["gemrate"].clear()
    pg = new_page("#groq")
    set_ui(pg, setGKey="AIza_test")
    pg.set_input_files("#fileIn", long_path)
    pg.click("#chFind")
    pg.wait_for_selector("#clipsView:not([hidden])", timeout=30000)
    pg.select_option("#cN", "5"); pg.select_option("#cLen", "30-75")
    pg.click("#btnSmart"); wait_idle(pg, 180000)
    cands = pg.evaluate("__ss.cands")
    check("smart + Gemini: one rating request with every clip", len(STATE["gemrate"]) == 1 and STATE["gemrate"][0] == len(cands), (STATE["gemrate"], len(cands)))
    rate_prompt = [g["prompt"] for g in STATE["gem"] if '"number| score| title"' in g["prompt"]][0]
    check("smart + Gemini: the prompt carries the clip texts and the key goes in a header", "Rečenica" in rate_prompt and STATE["gem"][0]["key"] == "AIza_test", rate_prompt[:200])
    check("smart + Gemini: best score first", cands[0]["score"] == max(c["score"] for c in cands) and [c["rank"] for c in cands] == list(range(1, len(cands) + 1)) and cands[0]["score"] >= cands[-1]["score"], [(c["rank"], c.get("score")) for c in cands])
    titles = pg.locator("#cands .ctitle").all_inner_texts(); N = len(cands)
    check("smart + Gemini: the best title with its score first", titles[0] == "Naslov %d" % N and pg.locator("#cands .cscore").first.inner_text() == "%d/10" % N, (titles, pg.locator("#cands .cscore").all_inner_texts()))
    check("smart + Gemini: a title with markup is shown as plain text", titles[-1] == "iPrvi/i klip" and pg.locator("#cands i").count() == 0, titles)
    check("smart + Gemini: no page errors", not pg.errors, pg.errors)
    pg.context.close()
    # no speech anywhere
    STATE["asr"] = "silent"
    pg = new_page("#groq")
    pg.set_input_files("#fileIn", long_path)
    pg.click("#chFind")
    pg.wait_for_selector("#clipsView:not([hidden])", timeout=30000)
    pg.select_option("#cN", "5"); pg.select_option("#cLen", "30-75")
    pg.click("#btnSmart"); wait_idle(pg, 180000)
    check("smart: no speech anywhere, the list stays empty and the person is told", pg.locator("#cands .cand").count() == 0 and "nema govora" in pg.inner_text("#toast"), pg.inner_text("#toast"))
    check("smart: no page errors (no speech)", not pg.errors, pg.errors)
    pg.context.close()
    # ---------------- 23. version 16 layout: steps, compact captions with warnings, find and replace, timeline drag, quick styles, settings sections
    STATE["asr"] = "ok"; STATE["asrcalls"].clear()
    pg = new_page()
    check("v16: engine card on the home screen with four pills", pg.locator("#homeEng .pills .pill").count() == 4 and "prepoznavanje govora" in pg.inner_text("#homeEng h3").lower(), pg.inner_text("#homeEng"))
    check("v16: step 1 is current on the home screen", pg.get_attribute("#steps li[data-step='1']", "class") and "on" in pg.get_attribute("#steps li[data-step='1']", "class").split())
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    cls = lambda n: (pg.get_attribute("#steps li[data-step='%d']" % n, "class") or "").split()
    check("v17: after the automatic work the captions step is current and the two before it are done", "on" in cls(3) and all("done" in cls(n) for n in (1, 2)), [cls(n) for n in range(1, 5)])
    n = pg.evaluate("__ss.segs.length")
    check("v16: captions are one line each and none is open", pg.locator("#rows .row").count() == n and pg.locator("#rows .row.open").count() == 0 and not pg.is_visible("#rows .row .redit"))
    check("v16: a line shows time and text", ":" in pg.inner_text("#rows .row .rtime") and len(pg.inner_text("#rows .row .rtxt")) > 2, pg.inner_text("#rows .row"))
    pg.locator("#rows .row").nth(0).locator(".rsum").click()
    check("v16: a click on the line opens its editor", pg.locator("#rows .row.open").count() == 1 and pg.is_visible("#rows .row.open .redit"))
    pg.locator("#rows .row").nth(1).locator(".rsum").click()
    check("v16: only one editor is open at a time", pg.locator("#rows .row.open").count() == 1 and "open" in (pg.locator("#rows .row").nth(1).get_attribute("class") or ""))
    # reading speed warning
    long_txt = "Ovo je veoma dugačka rečenica koja se pojavljuje prekratko da bi se mogla pročitati do kraja " * 2
    row(pg, 0).locator("[data-f=tr]").fill(long_txt)
    time.sleep(0.3)
    check("v16: a caption that is too fast gets a warning chip", "u sekundi" in pg.inner_text("#rows .row >> nth=0 >> .rwarn"), pg.inner_text("#rows .row >> nth=0 >> .rwarn"))
    wn = pg.evaluate("document.querySelectorAll('#rows .row .wchip').length")
    check("v16: the warning filter shows its count", "(" in pg.inner_text("#fWarn") and int(re.search(r"\((\d+)\)", pg.inner_text("#fWarn")).group(1)) >= 1, pg.inner_text("#fWarn"))
    pg.click("#fWarn"); time.sleep(0.2)
    shown = pg.evaluate("[...document.querySelectorAll('#rows .row')].filter(r => !r.classList.contains('hid')).length")
    check("v16: filter 'warnings' hides the captions without warnings", 1 <= shown < n or n == 1, (shown, n))
    pg.click("#fAll"); time.sleep(0.2)
    check("v16: filter 'all' shows every caption again", pg.evaluate("document.querySelectorAll('#rows .row.hid').length") == 0)
    row(pg, 0).locator("[data-f=tr]").fill("EN: prvi red")
    time.sleep(0.3)
    # find and replace
    pg.fill("#fFind", "EN: "); time.sleep(0.2)
    hits = pg.evaluate("document.querySelectorAll('#rows .row.hit').length")
    check("v16: find marks the lines that contain the text and counts them", hits >= 1 and "pogod" in pg.inner_text("#fCount"), (hits, pg.inner_text("#fCount")))
    pg.fill("#fRepl", "ZZ: "); pg.click("#btnRepl"); time.sleep(0.3)
    check("v16: replace all changes every caption", pg.evaluate("__ss.segs.filter(g => g.tr.includes('EN: ')).length") == 0 and pg.evaluate("__ss.segs.filter(g => g.tr.includes('ZZ: ')).length") >= 1, pg.evaluate("__ss.segs.map(g => g.tr)"))
    pg.fill("#fFind", ""); pg.fill("#fRepl", "")
    pg.click("#btnUndo"); time.sleep(0.3)
    check("v16: undo brings the replaced text back", pg.evaluate("__ss.segs.filter(g => g.tr.includes('ZZ: ')).length") == 0, pg.evaluate("__ss.segs.map(g => g.tr)"))
    # waveform
    pg.wait_for_function("(() => { const c = document.querySelector('#wave'); if (!c || c.width < 100) return false; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n > 200; })()", timeout=15000)
    check("v16: the waveform is drawn in its own lane above the captions", pg.evaluate("document.querySelector('#wave').getBoundingClientRect().width") > 300)
    # drag a caption block on the timeline
    s_before = pg.evaluate("__ss.segs.map(g => [g.s, g.e])")
    bb = pg.locator("#tlBlocks .tlb.cap").nth(0).bounding_box()
    tlw = pg.locator("#tl").bounding_box()["width"]; dur = pg.evaluate("__ss.video.dur")
    x0, y0 = bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2
    pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move(x0 + 20, y0, steps=4); pg.mouse.move(x0 + 40, y0, steps=4); pg.mouse.up(); time.sleep(0.3)
    s_after = pg.evaluate("__ss.segs.map(g => [g.s, g.e])")
    moved = s_after[0][0] - s_before[0][0]
    check("v16: dragging a block moves the caption and keeps its length", moved > 0.05 and abs((s_after[0][1] - s_after[0][0]) - (s_before[0][1] - s_before[0][0])) < 0.01, (s_before[0], s_after[0], moved))
    bb = pg.locator("#tlBlocks .tlb.cap").nth(0).bounding_box()
    xr, yr = bb["x"] + bb["width"] - 2, bb["y"] + bb["height"] / 2
    e0 = pg.evaluate("__ss.segs[0].e")
    pg.mouse.move(xr, yr); pg.mouse.down(); pg.mouse.move(xr + 15, yr, steps=4); pg.mouse.move(xr + 30, yr, steps=4); pg.mouse.up(); time.sleep(0.3)
    check("v16: dragging the right edge changes the end only", pg.evaluate("__ss.segs[0].e") > e0 + 0.05 and abs(pg.evaluate("__ss.segs[0].s") - s_after[0][0]) < 0.01, (e0, pg.evaluate("__ss.segs[0]")))
    # a click on a block opens the caption
    bb2 = pg.locator("#tlBlocks .tlb.cap").nth(1).bounding_box()
    pg.mouse.click(bb2["x"] + bb2["width"] / 2, bb2["y"] + bb2["height"] / 2); time.sleep(0.3)
    check("v16: a click on a block opens that caption in the list", "open" in (pg.locator("#rows .row").nth(1).get_attribute("class") or ""))
    # Alt+arrow nudge
    g1 = pg.evaluate("__ss.segs[1].s")
    pg.keyboard.press("Alt+ArrowRight"); time.sleep(0.2)
    check("v16: Alt+arrow moves the open caption by 0.1 s", abs(pg.evaluate("__ss.segs[1].s") - g1 - 0.1) < 0.011, (g1, pg.evaluate("__ss.segs[1].s")))
    check("v16: the page tells when it saved", "Sačuvano" in pg.inner_text("#savedAt"), pg.inner_text("#savedAt"))
    # quick styles
    check("v16: quick style buttons are listed beside the picture", pg.locator("#quickBtns .qbtn").count() >= 4, pg.locator("#quickBtns .qbtn").count())
    st0 = pg.evaluate("JSON.stringify(__ss.style)"); changed_st = False
    for i in range(1, pg.locator("#quickBtns .qbtn").count()):
        pg.locator("#quickBtns .qbtn").nth(i).click(); time.sleep(0.1)
        if pg.evaluate("JSON.stringify(__ss.style)") != st0: changed_st = True; break
    check("v16: a quick style changes the caption style", changed_st)
    # export step
    pg.click("#btnExport"); time.sleep(0.2)
    check("v17: step 4 is current while the export dialog is open", "on" in cls(4), [cls(n) for n in range(1, 5)])
    pg.click("[data-close=mdExport]"); time.sleep(0.2)
    check("v17: closing the export dialog returns to the step of the view", "on" in cls(3))
    # settings sections
    pg.click("#btnSettings")
    vis = pg.evaluate("[...document.querySelectorAll('#mdSettings .setsec')].filter(x => !x.hidden).map(x => x.dataset.sec)")
    check("v16: settings open on the speech recognition section only", vis == ["asr"], vis)
    check("v16: the engine card with four pills is in the settings", pg.locator("#setEng .pills .pill").count() == 4)
    pg.select_option("#setAsr", "auto"); time.sleep(0.2)
    check("v16: automatic mode is named on the card", "automatski" in pg.inner_text("#setEng h3").lower() and "automatski" in pg.inner_text("#homeEng h3").lower(), pg.inner_text("#setEng h3"))
    pg.select_option("#setAsr", "cloudflare"); time.sleep(0.2)
    check("v16: a manual choice is named on the card", "ručni izbor" in pg.inner_text("#setEng h3").lower() and "Cloudflare" in pg.inner_text("#setEng h3"), pg.inner_text("#setEng h3"))
    pg.click("#setNav button[data-sec=tr]")
    check("v16: the translation section shows the Gemini key field", pg.is_visible("#setGKey") and not pg.is_visible("#setGroqKey"))
    pg.click("#setNav button[data-sec=more]")
    check("v16: the advanced section shows the language switch", pg.is_visible("#uiSw"))
    pg.click("[data-close=mdSettings]")
    pg.screenshot(path=OUT + "/shot_v16_editor.png")
    check("v16: no page errors", not pg.errors, pg.errors)
    pg.context.close()
    # clip strip for a long video
    pg = new_page("#groq")
    pg.set_input_files("#fileIn", long_path)
    pg.click("#chFind")
    pg.wait_for_selector("#clipsView:not([hidden])", timeout=30000)
    pg.select_option("#cN", "5"); pg.select_option("#cLen", "30-75")
    pg.click("#btnFind"); wait_idle(pg, 120000)
    nc = pg.evaluate("__ss.cands.length")
    check("v16: the strip shows one mark for every suggested clip", nc >= 1 and pg.locator("#cstrip i").count() == nc and pg.is_visible("#cstripWrap"), (nc, pg.locator("#cstrip i").count()))
    pg.screenshot(path=OUT + "/shot_v16_clips.png")
    check("v16: no page errors (clips)", not pg.errors, pg.errors)
    pg.context.close()

    # ================= 24. version 17: first run, chooser, frame (scene), trim, export without captions, security
    STATE.update(google="ok", mm="ok", asr="ok", groq="ok"); STATE["asrcalls"].clear()
    # ---- first run: the guide opens once, keys are tested, nothing is stored before "done"
    pg = new_page("#firstrun")
    pg.wait_for_selector("#mdSetup:not([hidden])", timeout=5000)
    check("v17: the setup guide opens on the first run", pg.is_visible("#mdSetup") and pg.locator("#mdSetup ol.setupsteps > li").count() == 3)
    check("v17: the guide links open safely (noopener, https)", pg.evaluate("[...document.querySelectorAll('#mdSetup a')].every(a => a.rel.includes('noopener') && a.href.startsWith('https://'))"))
    pg.click("#suGroqTest"); time.sleep(0.2)
    check("v17: testing an empty Groq key asks for the key", pg.inner_text("#suGroqRes").strip() != "" and "bad" in (pg.get_attribute("#suGroqRes", "class") or ""), pg.inner_text("#suGroqRes"))
    pg.fill("#suGroq", "gsk_bad"); pg.click("#suGroqTest"); time.sleep(0.6)
    bad_txt = pg.inner_text("#suGroqRes")
    pg.fill("#suGroq", "gsk_good"); pg.click("#suGroqTest"); time.sleep(0.6)
    check("v17: a wrong and a right Groq key give different answers", bad_txt != pg.inner_text("#suGroqRes") and "ok" in (pg.get_attribute("#suGroqRes", "class") or ""), (bad_txt, pg.inner_text("#suGroqRes")))
    pg.fill("#suGem", "AIza_bad"); pg.click("#suGemTest"); time.sleep(0.6)
    gbad = pg.inner_text("#suGemRes")
    pg.fill("#suGem", "AIza_good"); pg.click("#suGemTest"); time.sleep(0.6)
    check("v17: a wrong and a right Gemini key give different answers", gbad != pg.inner_text("#suGemRes") and "ok" in (pg.get_attribute("#suGemRes", "class") or ""), (gbad, pg.inner_text("#suGemRes")))
    check("v17: the Gemini key check sends the key in a header, never in the address", len(STATE["gemget"]) >= 2 and all("AIza" not in u for _, u in STATE["gemget"]) and any(k == "AIza_good" for k, _ in STATE["gemget"]), STATE["gemget"])
    pg.click("#suDone")
    check("v17: done closes the guide and stores both keys", not pg.is_visible("#mdSetup") and pg.evaluate("(() => { const j = JSON.parse(localStorage.getItem('ss_set3')); return j.groqKey === 'gsk_good' && j.gkey === 'AIza_good' && j.setupDone === true; })()"), pg.evaluate("localStorage.getItem('ss_set3')"))
    pg.context.close()
    pg = new_page("#firstrun")
    pg.wait_for_selector("#mdSetup:not([hidden])", timeout=5000)
    pg.click("#suSkip")
    check("v17: skipping closes the guide and it does not come back", not pg.is_visible("#mdSetup") and pg.evaluate("JSON.parse(localStorage.getItem('ss_set3')).setupDone") is True)
    pg.click("#btnSetup")
    check("v17: the guide can be opened again from the header", pg.is_visible("#mdSetup"))
    pg.click("#suSkip")
    # ---- keys kept only for this session, and address validation
    pg.click("#btnSettings"); pg.click("#setNav button[data-sec=more]"); pg.check("#setNoKeep")
    pg.click("#setNav button[data-sec=tr]"); pg.fill("#setGKey", "AIza_secret_session"); pg.dispatch_event("#setGKey", "change"); time.sleep(0.3)
    check("v17: with 'do not keep keys' the key is not in the permanent storage", "AIza_secret_session" not in pg.evaluate("JSON.stringify(Object.assign({}, localStorage))"), pg.evaluate("localStorage.getItem('ss_set3')"))
    check("v17: ... but it is kept for the session", "AIza_secret_session" in pg.evaluate("JSON.stringify(Object.assign({}, sessionStorage))"))
    pg.click("#setNav button[data-sec=asr]")
    reveal_all(pg)
    pg.fill("#setAsrHost", "http://evil.example.com"); pg.dispatch_event("#setAsrHost", "change"); time.sleep(0.3)
    check("v17: a plain http address that is not local is refused with a message", pg.inner_text("#toast").strip() != "" and not (pg.evaluate("JSON.parse(localStorage.getItem('ss_set3') || '{}').asrHost") or ""), pg.inner_text("#toast"))
    pg.context.close()

    # ---- chooser: automatic work off lands on the frame tab and sends nothing
    STATE["asrcalls"].clear()
    pg = new_page()
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.wait_for_selector("#chooseView:not([hidden])", timeout=15000)
    check("v17: after a file is chosen the chooser asks what to make", pg.is_visible("#chWhole") and pg.is_visible("#chFind") and pg.is_visible("#chRange"))
    pg.set_checked("#chAuto", False)
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); time.sleep(1.0)
    check("v17: automatic work off: no recognition was started", pg.evaluate("__ss.segs.length") == 0 and len(STATE["asrcalls"]) == 0, (pg.evaluate("__ss.segs.length"), len(STATE["asrcalls"])))
    check("v17: ... and the frame tab is open so the clip can be set up right away", pg.is_visible("#p-frame") and pg.evaluate("__ss.tab") == "frame")
    check("v17: the export button is available before any recognition", not pg.is_disabled("#btnExport") and pg.is_visible("#btnExport"))
    pg.context.close()
    # translation off: captions are made, not translated
    pg = new_page()
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.wait_for_selector("#chooseView:not([hidden])", timeout=15000)
    pg.set_checked("#chAuto", True); pg.set_checked("#chTr", False)
    gcalls0 = STATE["gcalls"]
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    sg = pg.evaluate("({n: __ss.segs.length, same: __ss.segs.every(g => g.tr === g.src), a: __ss.srcLang, b: __ss.tgtLang})")
    check("v17: translation off: captions keep the spoken text and the translator is not called", sg["n"] >= 2 and sg["same"] and sg["a"] == sg["b"] and STATE["gcalls"] == gcalls0, (sg, STATE["gcalls"] - gcalls0))
    pg.context.close()

    # ---- frame tab on a clip with captions
    def px(pg, fx, fy):
        return pg.evaluate("""([fx, fy]) => { const c = document.querySelector('#pvc'); const d = c.getContext('2d').getImageData(Math.min(c.width - 1, Math.floor(c.width * fx)), Math.min(c.height - 1, Math.floor(c.height * fy)), 1, 1).data; return [d[0], d[1], d[2]]; }""", [fx, fy])
    def acc(pg, name):
        d = pg.locator("#p-frame details[data-acc=%s]" % name)
        if d.get_attribute("open") is None: d.locator("summary").click()
        time.sleep(0.15)
    pg = new_page()
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    nseg = pg.evaluate("__ss.segs.length")
    pg.click("[data-tab=frame]"); time.sleep(0.3)
    check("v17: the identity scene is the start: format original, no texts, no cropping", pg.evaluate("(() => { const c = __ss.scene; return c.format === 'original' && c.texts.length === 0 && c.zoom === 1; })()"), pg.evaluate("JSON.stringify(__ss.scene)")[:200])
    acc(pg, "format")
    pg.click("#fmtSeg button[data-f='16:9']"); time.sleep(0.5)
    bb = pg.locator("#stage").bounding_box()
    check("v17: choosing 16:9 gives the picture area that shape", abs(bb["width"] / bb["height"] - 16 / 9) < 0.06, bb)
    check("v17: the video box handles are shown over the picture", pg.locator("#sceneUi .bx.video .hnd").count() == 8, pg.locator("#sceneUi .bx.video .hnd").count())
    acc(pg, "bg")
    pg.click("#bgSeg button[data-b=color]"); pg.fill("#bgCol", "#ff0000"); time.sleep(0.6)
    corner, centre = px(pg, 0.02, 0.5), px(pg, 0.5, 0.5)
    check("v17: the background colour fills the area beside the video (pixel check)", corner[0] > 200 and corner[1] < 60 and corner[2] < 60, corner)
    check("v17: the video itself is drawn in the middle, not the background colour", centre != corner and not (centre[0] > 200 and centre[1] < 60 and centre[2] < 60), centre)
    # background picture from a file, made here: 8x8 solid blue PNG
    import zlib, struct
    def png(rgb):
        raw = b"".join(b"\x00" + bytes(rgb) * 8 for _ in range(8))
        ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
        return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", 8, 8, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(raw)) + ch(b"IEND", b"")
    bg_png = OUT + "/bg_blue.png"; open(bg_png, "wb").write(png((0, 0, 255)))
    with pg.expect_file_chooser() as fc:
        pg.click("#bgSeg button[data-b=image]")   # no picture yet: choosing "image" opens the file chooser by itself
    fc.value.set_files(bg_png); time.sleep(0.8)
    corner = px(pg, 0.02, 0.5)
    check("v17: a background picture replaces the colour (pixel check)", pg.evaluate("__ss.scene.bg.type") == "image" and corner[2] > 120 and corner[0] < 60 and corner[1] < 60, (pg.evaluate("__ss.scene.bg.type"), corner))   # the picture is darkened by the default dim, so blue is below 255
    # drag the video box with the mouse
    bx = pg.locator("#sceneUi .bx.video").bounding_box(); x0 = pg.evaluate("__ss.scene.box.x")
    pg.mouse.move(bx["x"] + bx["width"] / 2, bx["y"] + bx["height"] / 2); pg.mouse.down(); pg.mouse.move(bx["x"] + bx["width"] / 2 + 70, bx["y"] + bx["height"] / 2, steps=6); pg.mouse.up(); time.sleep(0.3)
    x1 = pg.evaluate("__ss.scene.box.x")
    check("v17: dragging the video box moves it", x1 > x0 + 0.03, (x0, x1))
    pg.click("#btnUndo"); time.sleep(0.3)
    check("v17: undo puts the video box back", abs(pg.evaluate("__ss.scene.box.x") - x0) < 0.005, (x0, pg.evaluate("__ss.scene.box.x")))
    # resize with a side handle crops, a corner keeps the shape
    acc(pg, "box"); pg.click("#bxFill"); time.sleep(0.3)
    check("v17: 'fill' makes the video cover the whole picture", pg.evaluate("(() => { const b = __ss.scene.box; return b.w >= 0.99 && b.h >= 0.99; })()"), pg.evaluate("JSON.stringify(__ss.scene.box)"))
    pg.click("#bxFit"); time.sleep(0.3)
    check("v17: 'fit' shows the whole video inside the picture", pg.evaluate("(() => { const b = __ss.scene.box; return b.h <= 1.001 && b.w < 0.99; })()"), pg.evaluate("JSON.stringify(__ss.scene.box)"))
    # text layer
    acc(pg, "texts")
    pg.click("#txAdd"); time.sleep(0.3)
    check("v17: adding a text creates a layer and opens its properties", pg.evaluate("__ss.scene.texts.length") == 1 and pg.is_visible("#txProps"))
    payload = "<img src=x onerror=window.__xss=1>Naslov \"predavanja\" & <b>bold</b>"
    pg.fill("#txText", payload); pg.fill("#txColor", "#00ff00"); time.sleep(0.5)
    check("v17: the text is stored exactly as typed", pg.evaluate("__ss.scene.texts[0].text") == payload)
    check("v17: a text with HTML in it stays plain text (no element made, no script run)", pg.evaluate("window.__xss") is None and pg.evaluate("document.querySelector('#sceneUi img, #txList img, #stage img') === null") and "<img" in pg.inner_text("#txList") + pg.inner_text("#accTextsV") + pg.evaluate("document.querySelector('#txText').value"))
    r = pg.evaluate("""() => { const e = document.querySelector('#sceneUi .bx.text'), s = document.querySelector('#stage').getBoundingClientRect(), b = e.getBoundingClientRect(); return [(b.left - s.left) / s.width, (b.top - s.top) / s.height, (b.right - s.left) / s.width, (b.bottom - s.top) / s.height]; }""")
    green = pg.evaluate("""([a, b, c, d]) => { const cv = document.querySelector('#pvc'), x = cv.getContext('2d'); const W = cv.width, H = cv.height; const im = x.getImageData(Math.floor(W * a), Math.floor(H * b), Math.max(1, Math.floor(W * (c - a))), Math.max(1, Math.floor(H * (d - b)))).data; let n = 0; for (let i = 0; i < im.length; i += 4) if (im[i + 1] > 200 && im[i] < 90 && im[i + 2] < 90) n++; return n; }""", r)
    check("v17: the text is drawn on the picture in its colour (pixel check)", green > 20, (r, green))
    tb = pg.locator("#sceneUi .bx.text").bounding_box(); y0 = pg.evaluate("__ss.scene.texts[0].y")
    pg.mouse.move(tb["x"] + tb["width"] / 2, tb["y"] + tb["height"] / 2); pg.mouse.down(); pg.mouse.move(tb["x"] + tb["width"] / 2, tb["y"] + tb["height"] / 2 + 60, steps=6); pg.mouse.up(); time.sleep(0.3)
    check("v17: dragging the text moves it down", pg.evaluate("__ss.scene.texts[0].y") > y0 + 0.03, (y0, pg.evaluate("__ss.scene.texts[0].y")))
    pg.select_option("#txAnim", "pop"); time.sleep(0.2)
    check("v17: the animation choice is stored", pg.evaluate("__ss.scene.texts[0].anim") == "pop")
    pg.fill("#txText", "Naslov predavanja"); time.sleep(0.3)
    # scene template save and apply
    acc(pg, "tpl")
    pg.click("#scSave"); time.sleep(0.4)
    check("v17: saving the look adds a template chip", pg.locator("#scList .chip").count() >= 1, pg.inner_text("#scList"))
    pg.click("#txDel"); time.sleep(0.3)
    check("v17: deleting the text removes its layer", pg.evaluate("__ss.scene.texts.length") == 0)
    pg.locator("#scList .chip").first.click(); time.sleep(0.5)
    check("v17: applying the template brings the text and format back", pg.evaluate("__ss.scene.texts.length") == 1 and pg.evaluate("__ss.scene.format") == "16:9" and pg.evaluate("__ss.scene.texts[0].text") == "Naslov predavanja", pg.evaluate("JSON.stringify(__ss.scene)")[:300])

    # ---- trim, SRT cut by the trim, auto fix
    pg.click("[data-tab=lines]"); time.sleep(0.2)
    seg = pg.evaluate("__ss.segs.map(g => [g.s, g.e])")
    ta, tb_ = max(0.0, seg[0][0] - 0.05), seg[0][1] + 0.3
    pg.evaluate("document.querySelector('#vid').currentTime = %s" % ta); time.sleep(0.3); pg.click("#btnIn")
    pg.evaluate("document.querySelector('#vid').currentTime = %s" % tb_); time.sleep(0.3); pg.click("#btnOut"); time.sleep(0.3)
    trim = pg.evaluate("__ss.trim")
    check("v17: In and Out buttons set the trim to the playhead positions", trim and abs(trim["a"] - ta) < 0.15 and abs(trim["b"] - tb_) < 0.15, (trim, ta, tb_))
    check("v17: the trim length is shown", pg.inner_text("#trimInfo").strip() != "", pg.inner_text("#trimInfo"))
    with pg.expect_download() as dl:
        pg.click("#btnExport"); pg.click("#btnSrt")
    srt = open(dl.value.path(), encoding="utf-8").read()
    ts = re.findall(r"(\d+):(\d+):(\d+)[,.](\d+) --> (\d+):(\d+):(\d+)[,.](\d+)", srt)
    tosec = lambda h, m, s_, ms: int(h) * 3600 + int(m) * 60 + int(s_) + int(ms) / 1000
    ends = [tosec(*t[4:]) for t in ts]; starts = [tosec(*t[:4]) for t in ts]
    check("v17: the SRT holds only the captions inside the trim, starting from zero", len(ts) >= 1 and min(starts) >= 0 and max(ends) <= (trim["b"] - trim["a"]) + 0.05 and len(ts) <= nseg, (len(ts), starts[:3], ends[-3:], trim))
    pg.click("[data-close=mdExport]"); time.sleep(0.2)
    # export 9:16, without captions, trimmed; check the file with ffprobe
    pg.evaluate("document.querySelector('#exSize').value = '480'")
    pg.click("[data-tab=frame]"); acc(pg, "format"); pg.click("#fmtSeg button[data-f='9:16']"); time.sleep(0.4)
    pg.click("[data-tab=lines]"); time.sleep(0.2)
    pg.click("#btnExport"); time.sleep(0.2)
    pg.select_option("#exCaps", "without"); pg.evaluate("document.querySelector('#exSize').value = '480'")
    check("v17: the export dialog says what the picture will be", pg.inner_text("#exScene").strip() != "", pg.inner_text("#exScene"))
    pg.click("#doExport")
    pg.wait_for_selector("#exResult:not([hidden])", timeout=90000)
    name = pg.get_attribute("#exLink", "download")
    data = pg.evaluate("fetch(document.querySelector('#exLink').href).then(r=>r.arrayBuffer()).then(b=>Array.from(new Uint8Array(b)))")
    outp = OUT + "/v17_" + name; open(outp, "wb").write(bytes(data))
    pr = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,width,height,duration", "-of", "json", outp], capture_output=True, text=True)
    info = json.loads(pr.stdout or "{}").get("streams", [])
    vs = [x for x in info if x.get("codec_type") == "video"]
    check("v17: exported file is 9:16 at the chosen size (480 x 854)", vs and vs[0].get("width") == 480 and vs[0].get("height") == 854, info)
    dur = float(vs[0].get("duration") or 0) if vs else 0
    check("v17: exported file lasts as long as the trim (not the whole clip)", abs(dur - (trim["b"] - trim["a"])) < 0.6 and dur < 8, (dur, trim))
    check("v17: exported file has sound", any(x.get("codec_type") == "audio" for x in info), info)
    pg.click("#exResult [data-close=mdExport]")
    # auto fix of warnings
    pg.evaluate("__ss.segs[1].s = __ss.segs[0].e - 0.25"); row(pg, 1).locator("[data-f=tr]").fill("EN: drugi red, malo izmijenjen"); time.sleep(0.4)
    check("v17: an overlap is shown as a warning", pg.evaluate("document.querySelectorAll('#rows .row .wchip').length") >= 1)
    pg.click("#btnFix"); time.sleep(0.4)
    check("v17: the fix button removes the overlap", pg.evaluate("__ss.segs[0].e <= __ss.segs[1].s + 0.001"), pg.evaluate("[__ss.segs[0].e, __ss.segs[1].s]"))
    check("v17: the fix button tells what it did", pg.inner_text("#toast").strip() != "", pg.inner_text("#toast"))
    pg.click("#btnUndo"); time.sleep(0.3)
    check("v17: undo takes the fix back", pg.evaluate("__ss.segs[0].e > __ss.segs[1].s"), pg.evaluate("[__ss.segs[0].e, __ss.segs[1].s]"))
    check("v17: no page errors (frame, trim, export)", not pg.errors, pg.errors)
    # the scene is remembered for the next clip when asked
    pg.click("[data-tab=frame]"); acc(pg, "tpl"); pg.set_checked("#scKeep", True); time.sleep(0.3)
    # a second page of the same browser, with the saved project removed first (a reload would save the project again and restore it, which proves nothing)
    pg2 = pg.context.new_page(); pg2.errors = []
    pg2.on("pageerror", lambda e: pg2.errors.append(str(e))); pg2.on("dialog", lambda d: d.accept()); pg2.add_init_script(INIT)
    pg2.goto(URL)
    pg2.evaluate("Object.keys(localStorage).filter(k => k.startsWith('ss3:')).forEach(k => localStorage.removeItem(k))")
    pg2.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg2.wait_for_selector("#chooseView:not([hidden])", timeout=15000); pg2.set_checked("#chAuto", False); pg2.click("#chWhole")
    pg2.wait_for_selector("#editor:not([hidden])", timeout=20000); time.sleep(1.0)
    check("v17: the next clip starts with no captions (nothing was restored)", pg2.evaluate("__ss.segs.length") == 0)
    check("v17: the remembered look is applied to the next clip", pg2.evaluate("__ss.scene.format") == "9:16" and pg2.evaluate("__ss.scene.texts.length") == 1 and pg2.evaluate("__ss.scene.bg.type") == "image", pg2.evaluate("JSON.stringify(__ss.scene)")[:200])
    pg2.screenshot(path=OUT + "/shot_v17_frame.png")
    pg.context.close()

    # ---- the same flow under the real security policy (CSP from public/_headers): no violation may appear
    hdr = {}
    for ln in open(ROOT + "/public/_headers", encoding="utf-8"):
        if ln.startswith("  ") and ":" in ln:
            k, v = ln.strip().split(":", 1); hdr[k.strip()] = v.strip()
    check("v17: public/_headers carries a strict policy", "default-src 'self'" in hdr.get("Content-Security-Policy", "") and "object-src 'none'" in hdr["Content-Security-Policy"] and "frame-ancestors 'none'" in hdr["Content-Security-Policy"] and hdr.get("X-Content-Type-Options") == "nosniff", hdr)
    class H(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
        def end_headers(self):
            self.send_header("Cache-Control", "no-store")
            for k, v in hdr.items(): self.send_header(k, v)
            super().end_headers()
    srv2 = socketserver.TCPServer(("127.0.0.1", 0), functools.partial(H, directory=ROOT)); P2 = srv2.server_address[1]
    threading.Thread(target=srv2.serve_forever, daemon=True).start()
    ctx = br.new_context(accept_downloads=True, viewport={"width": 1280, "height": 900})
    pg = ctx.new_page(); pg.errors = []
    pg.on("pageerror", lambda e: pg.errors.append(str(e)))
    pg.on("console", lambda m: pg.errors.append("console:" + m.text) if m.type in ("error", "warning") else None)
    pg.on("dialog", lambda d: d.accept())
    pg.add_init_script(INIT)
    pg.route("https://translate.googleapis.com/**", google_route); pg.route("https://generativelanguage.googleapis.com/**", gem_route)
    pg.route("https://api.mymemory.translated.net/**", mm_route); pg.route("https://asr-proxy.testacct.workers.dev/**", asr_route)
    pg.route("**/api/health", health_route); pg.route("**/api/asr**", asr_route)
    pg.goto(f"http://127.0.0.1:{P2}/public/index.html")
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm")
    pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000)
    t_end = time.time() + 60
    while pg.evaluate("!document.querySelector('#mdBusy').hidden") and time.time() < t_end: time.sleep(0.3)   # a polling loop: wait_for_function would need eval, which the policy forbids
    pg.click("[data-tab=frame]"); acc(pg, "format"); pg.click("#fmtSeg button[data-f='9:16']"); time.sleep(0.4)
    acc(pg, "texts"); pg.click("#txAdd"); pg.fill("#txText", "CSP test"); time.sleep(0.3)
    pg.click("#btnExport"); pg.select_option("#exCaps", "without"); pg.evaluate("document.querySelector('#exSize').value = '480'")
    pg.click("#doExport"); pg.wait_for_selector("#exResult:not([hidden])", timeout=90000)
    csp = [e for e in pg.errors if "Content Security Policy" in e or "Content-Security-Policy" in e or "violat" in e.lower()]
    check("v17: under the strict policy the whole flow runs with no policy violation", not csp, csp)
    check("v17: under the strict policy there are no page errors", not [e for e in pg.errors if not e.startswith("console:")], pg.errors)
    ctx.close(); srv2.shutdown()
    STATE["asr"] = "ok"
    br.close()
print("\nFAILED:" if fails else "\nALL PASSED", fails)
sys.exit(1 if fails else 0)
