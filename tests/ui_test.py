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
URL = f"http://127.0.0.1:{PORT}/public/legacy/index.html"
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
if (!location.hash.includes('askreal')) { window.__autoDialog = 'Moj sablon'; }   // the app's question windows answer at once in tests (one test checks the real window)
{ const og = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { const v = og.call(this, k); if (k === 'ss_set3') { try { const j = JSON.parse(v || '{}'); if (!location.hash.includes('groq')) j.asr = 'browser'; if (!location.hash.includes('firstrun')) j.setupDone = true; return JSON.stringify(j); } catch (e) {} } return v; }; }
"""
CORS = {"access-control-allow-origin": "*"}
STATE = {"google": "ok", "mm": "ok", "gcalls": 0, "mcalls": 0, "gem": [], "asr": "ok", "asrcalls": [], "asr429": 0, "groq": "ok", "groqcalls": [], "gemfix": "same", "health": "ok", "gemrate": [], "gemget": []}
def google_route(route, request):
    STATE["gcalls"] += 1
    if STATE["google"] == "flaky" and STATE.get("gfail", 0) > 0:
        STATE["gfail"] -= 1; route.fulfill(status=500, headers=CORS, body="x"); return
    if STATE["google"] not in ("ok", "flaky"):
        route.fulfill(status=500, headers=CORS, body="x"); return
    if request.method == "POST":
        q = urllib.parse.parse_qs(request.post_data or "").get("q", [""])[0]
    else:
        q = urllib.parse.parse_qs(urllib.parse.urlparse(request.url).query).get("q", [""])[0]
    # like Google: one chunk per line, the line break kept at the end of each chunk but the last
    lines = q.split("\n")
    chunks = [["EN: " + l + ("\n" if i < len(lines) - 1 else ""), l, None, None, 1] for i, l in enumerate(lines)]
    route.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps([chunks, None, "bs"]))
def mm_route(route, request):
    STATE["mcalls"] += 1
    if STATE["mm"] != "ok":
        route.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps({"responseStatus": 403, "responseData": {"translatedText": "MYMEMORY WARNING"}})); return
    q = urllib.parse.parse_qs(urllib.parse.urlparse(request.url).query).get("q", [""])[0]
    route.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps({"responseStatus": 200, "responseData": {"translatedText": "MM: " + q}}))
ASR_WORDS = [{"word": w, "start": round(0.3 + 0.35 * i, 2), "end": round(0.6 + 0.35 * i, 2)} for i, w in enumerate("Dobar dan svima ovo je test".split())]
def cf_answer(ws, lang="bosnian"):
    """The answer in the shape Cloudflare Whisper really has: the word times are inside the segments, there is no `words` at the top
    (an earlier version of this mock had them at the top, which hid a bug: the page then spread the words evenly over the piece)."""
    segs = []
    for k in range(0, len(ws), 5):
        part = ws[k:k + 5]
        segs.append({"start": part[0]["start"], "end": part[-1]["end"], "text": " " + " ".join(w["word"] for w in part), "words": part, "word_count": len(part)})
    return {"transcription_info": {"language": lang, "language_probability": 0.97, "duration": 8.0}, "text": " " + " ".join(w["word"] for w in ws), "word_count": len(ws), "vtt": "WEBVTT", "segments": segs}
ASR_JSON = cf_answer(ASR_WORDS)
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
        j = cf_answer(ws)
        route.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps(j)); return
    if STATE["asr"] == "shifted":
        # three sentences that are really spoken at 1-3 s, 5-8 s and 9-11 s (see the test file), reported 0.6 s too late
        ws = []
        for k, (a, b) in enumerate([(1.0, 3.0), (5.0, 8.0), (9.0, 11.0)]):
            for i in range(4):
                st = a + 0.6 + (b - a) * i / 4
                ws.append({"word": "Rečenica%d%s" % (k, "." if i == 3 else ""), "start": round(st, 2), "end": round(st + (b - a) / 4 - 0.1, 2)})
        j = cf_answer(ws)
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


def open_row(pg, i):
    """the row actions are always shown in an open row (there is no More menu since v29)"""
    row(pg, i)


def reveal_all(pg):
    """the settings are in sections now; the older checks need all fields reachable"""
    pg.evaluate("document.querySelectorAll('#mdSettings .setsec, #mdSettings .engsub').forEach(x => { x.hidden = false; })")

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
    check("each caption carries the translation of its own words, not a share of the sentence", all(tr == "EN: " + src for tr, src in zip(S["tr"], S["src"])), list(zip(S["src"], S["tr"])))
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
    open_row(pg, 0)
    pg.evaluate(f"document.querySelector('#vid').currentTime = {S['t'][0][0] + 0.8}")
    time.sleep(0.4)
    row(pg, 0).locator("[data-a=split]").click()
    check("split adds a caption", pg.evaluate("__ss.segs.length") == n0 + 1, pg.evaluate("__ss.segs.length"))
    open_row(pg, 0)
    row(pg, 0).locator("[data-a=merge]").click()
    check("merge removes it again", pg.evaluate("__ss.segs.length") == n0)
    pg.click("#btnAdd")
    check("add caption", pg.evaluate("__ss.segs.length") == n0 + 1)
    open_row(pg, 0)
    idx_new = pg.evaluate("__ss.segs.findIndex(g=>!g.src && !g.tr)")
    open_row(pg, idx_new)
    row(pg, idx_new).locator("[data-a=del]").click()
    check("delete caption", pg.evaluate("__ss.segs.length") == n0)
    # ---------------- 5. manual translate this line and Claude paste
    row(pg, 1).locator("[data-f=tr]").fill("")
    open_row(pg, 1)
    row(pg, 1).locator("[data-a=tr]").click()
    pg.wait_for_function("__ss.segs[1].tr.length > 0", timeout=10000)
    check("translate this line works", True)
    pg.evaluate("document.querySelector('#pasteBox').closest('details').open = true")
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
    # v25: the range is shown as a [-] value [+] field; the hidden range underneath still carries the value
    pg.evaluate("(()=>{const e=document.querySelector('#lkChars'); e.value='18'; e.dispatchEvent(new Event('input',{bubbles:true}))})()")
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
    check("failure note visible with manual hint", pg.is_visible("#trNote") and "AI chat" in pg.inner_text("#trNote"), pg.inner_text("#trNote"))
    check("ghost captions still shown (source text)", pg.evaluate("__ss.cues.length") >= 1 and pg.evaluate("__ss.cues.every(c=>c.ghost)"))
    check("v17: export is allowed without captions (picture only)", not pg.is_disabled("#btnExport"))
    pg.evaluate("document.querySelector('#pasteBox').closest('details').open = true")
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
    mv = pg.evaluate("({t0: __ss.video.t0, dur: __ss.video.dur, cs: __ss.video.clipS, ce: __ss.video.clipE, a: __ss.trim.a, b: __ss.trim.b})")
    check("manual range opens (60 to 100 s) inside the whole recording, so its edges can go anywhere", abs(mv["cs"] - 60) < 0.01 and abs(mv["ce"] - 100) < 0.01 and abs(mv["t0"]) < 0.01 and abs(mv["dur"] - 620) < 1, mv)
    time.sleep(0.5)
    zz = pg.evaluate("({z: document.querySelector('#tl').getBoundingClientRect().width / document.querySelector('#tlScroll').clientWidth, h: document.querySelector('#hIn').getBoundingClientRect().left, b: document.querySelector('#tlScroll').getBoundingClientRect()})")
    check("the timeline opens zoomed in on the clip, its start in view", zz["z"] > 5 and zz["b"]["left"] <= zz["h"] <= zz["b"]["right"], zz)
    check("the marked part is exactly the chosen range", abs(mv["t0"] + mv["a"] - 60) < 0.01 and abs(mv["t0"] + mv["b"] - 100) < 0.01, mv)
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
            if k == "asr": pg.click("#engPick [data-v=%s]" % v); reveal_all(pg)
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
    pg.uncheck("#cSort"); time.sleep(0.2)          # v27: the list is in time order by default; the best-first order is one click away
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
    check("v21: after the automatic work the Edit step is current and Open is done", "on" in cls(2) and "done" in cls(1) and "on" not in cls(3), [cls(n) for n in range(1, 4)])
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
    check("v21: the Export step is current while the export dialog is open", "on" in cls(3), [cls(n) for n in range(1, 4)])
    pg.click("[data-close=mdExport]"); time.sleep(0.2)
    check("v17: closing the export dialog returns to the step of the view", "on" in cls(2))
    # settings sections
    pg.click("#btnSettings")
    vis = pg.evaluate("[...document.querySelectorAll('#mdSettings .setsec')].filter(x => !x.hidden).map(x => x.dataset.sec)")
    check("v16: settings open on the speech recognition section only", vis == ["asr"], vis)
    check("v16: the engine card with four pills is in the settings", pg.locator("#setEng .pills .pill").count() == 4)
    pg.click("#engPick [data-v=auto]"); time.sleep(0.2)
    check("v16: automatic mode is named on the card", "automatski" in pg.inner_text("#setEng h3").lower() and "automatski" in pg.inner_text("#homeEng h3").lower(), pg.inner_text("#setEng h3"))
    pg.click("#engPick [data-v=cloudflare]"); time.sleep(0.2)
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
    check("v17: after a file is chosen the chooser asks what to make", pg.is_visible("#chWhole") and pg.is_visible("#chFind") and pg.locator("#chRange").count() == 0)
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
        # v21: the sections live in the panels of the icon rail (Video, Text, Background); the right one is opened first
        d = pg.locator("details[data-acc=%s]" % name)
        pid = d.evaluate("e => e.closest('.panel').id.slice(2)")
        if not pg.is_visible("#p-" + pid): pg.click(".tabs button[data-tab=%s]" % pid); time.sleep(0.25)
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
    pg.click("#txAnimT [data-ta=pop]"); time.sleep(0.2)
    check("v17: the animation choice is stored", pg.evaluate("__ss.scene.texts[0].anim") == "pop")
    pg.fill("#txText", "Naslov predavanja"); time.sleep(0.3)
    # scene template save and apply
    acc(pg, "tpl")
    pg.click("#scSave"); time.sleep(0.4)
    check("v17: saving the look adds a template chip", pg.locator("#scList .chip").count() >= 1, pg.inner_text("#scList"))
    pg.click(".tabs button[data-tab=text]"); time.sleep(0.2)   # v21: the texts have their own panel
    pg.click("#txDel"); time.sleep(0.3)
    check("v17: deleting the text removes its layer", pg.evaluate("__ss.scene.texts.length") == 0)
    pg.click(".tabs button[data-tab=frame]"); time.sleep(0.2)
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
    pg.click("#exWhat [data-v=without]"); pg.evaluate("document.querySelector('#exSize').value = '480'")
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
    pg.click("#btnExport"); pg.click("#exWhat [data-v=without]"); pg.evaluate("document.querySelector('#exSize').value = '480'")
    pg.click("#doExport"); pg.wait_for_selector("#exResult:not([hidden])", timeout=90000)
    csp = [e for e in pg.errors if "Content Security Policy" in e or "Content-Security-Policy" in e or "violat" in e.lower()]
    check("v17: under the strict policy the whole flow runs with no policy violation", not csp, csp)
    check("v17: under the strict policy there are no page errors", not [e for e in pg.errors if not e.startswith("console:")], pg.errors)
    ctx.close(); srv2.shutdown()

    # ================= 25. version 18: undo and redo, trim drawing, format bar and app zones, translation retries, sync with the sound
    STATE.update(google="ok", mm="ok", asr="ok", groq="ok")
    pg = run_clip("#nochrome")
    H = lambda: pg.evaluate("({n: __hist.stack.length, i: __hist.idx})")
    toast_txt = lambda: pg.evaluate("document.querySelector('#toast').textContent")
    check("v18: after the first recognition Undo has nothing to take back (the result is the starting point)", H()["n"] == 1 and H()["i"] == 0 and pg.is_disabled("#btnUndo") and pg.is_disabled("#btnRedo"), H())
    n0 = pg.evaluate("__ss.segs.length")
    tr_of = lambda: pg.evaluate("__ss.segs[0].tr")
    base_tr = tr_of()
    row(pg, 0).locator("textarea").first.fill("Prva izmjena"); time.sleep(0.8)
    row(pg, 0).locator("textarea").first.fill("Druga izmjena"); time.sleep(0.8)
    check("v18: Undo is available after edits", not pg.is_disabled("#btnUndo") and pg.is_disabled("#btnRedo"), H())
    pg.click("#btnUndo"); time.sleep(0.3)
    check("v18: one Undo takes back one edit, not all captions", pg.evaluate("__ss.segs.length") == n0 and tr_of() == "Prva izmjena", (n0, tr_of()))
    check("v18: the message says what was undone", "titlovi" in toast_txt().lower(), toast_txt())
    time.sleep(1.0)                      # the delayed save must not take the Redo step away
    check("v18: Redo stays available after the delayed save", not pg.is_disabled("#btnRedo"), H())
    pg.click("#btnRedo"); time.sleep(0.3)
    check("v18: Redo brings the edit back", tr_of() == "Druga izmjena", tr_of())
    pg.click("#btnUndo"); time.sleep(0.3); pg.click("#btnUndo"); time.sleep(0.3)
    check("v18: Undo to the start keeps every caption and its first text", pg.evaluate("__ss.segs.length") == n0 and tr_of() == base_tr and pg.is_disabled("#btnUndo"), (tr_of(), base_tr, H()))
    pg.click("#btnRedo"); time.sleep(0.3); pg.click("#btnRedo"); time.sleep(0.3)
    check("v18: Redo twice returns to the last edit", tr_of() == "Druga izmjena" and pg.is_disabled("#btnRedo"), (tr_of(), H()))
    # the keyboard: a caption field keeps the keys until a click elsewhere; the timeline never takes focus
    ta = row(pg, 0).locator("textarea").first; ta.click(); ta.type("x"); time.sleep(0.8)
    starts0 = pg.evaluate("__ss.segs.map(g => g.s)")
    bb = pg.locator("#tlBlocks .tlb.cap").nth(2).bounding_box()
    pg.mouse.move(bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2); pg.mouse.down(); pg.mouse.move(bb["x"] + bb["width"] / 2 + 30, bb["y"] + 10, steps=5); pg.mouse.up(); time.sleep(0.8)
    starts1 = pg.evaluate("__ss.segs.map(g => g.s)")
    check("v18: dragging a block moves it and takes the keyboard away from the caption field", starts1 != starts0 and pg.evaluate("document.activeElement.tagName") not in ("TEXTAREA", "INPUT"), (starts0, starts1, pg.evaluate("document.activeElement.tagName")))
    pg.keyboard.press("Control+z"); time.sleep(0.4)
    check("v18: Ctrl+Z then undoes the move", pg.evaluate("__ss.segs.map(g => g.s)") == starts0, (starts0, pg.evaluate("__ss.segs.map(g => g.s)")))
    ta = row(pg, 0).locator("textarea").first; ta.click(); before_z = ta.input_value()
    pg.keyboard.press("Control+z"); time.sleep(0.4)
    check("v18: Ctrl+Z in a field with nothing of its own to undo goes to the editor", tr_of() != before_z and pg.evaluate("document.activeElement.tagName") != "TEXTAREA", (tr_of(), before_z))
    # format bar: above the picture, with the zones of the apps
    check("v18: the format bar shows five formats and no zones for the original format", pg.locator("#fmtBarSeg button").count() == 5 and not pg.is_visible("#safeCtl") and not pg.is_visible("#safeUi"))
    pg.click("#fmtBarSeg button[data-f='9:16']"); time.sleep(0.6)
    ar = pg.evaluate("(() => { const s = document.querySelector('#stage'); return s.clientWidth / s.clientHeight; })()")
    check("v18: one click on 9:16 makes the picture 9:16", pg.evaluate("__ss.scene.format") == "9:16" and abs(ar - 9 / 16) < 0.02, ar)
    check("v18: the zone controls and the zones appear for 9:16", pg.is_visible("#safeCtl") and pg.is_visible("#safeUi") and not pg.is_visible("#fbNo"))
    zb = pg.evaluate("({t: parseFloat(document.querySelector('#safeUi .sbt').style.height), b: parseFloat(document.querySelector('#safeUi .sbb').style.height), r: parseFloat(document.querySelector('#safeUi .sbr').style.width)})")
    check("v18: the zones are Meta's 14% top and 35% bottom (the strictest of TikTok and Instagram)", abs(zb["t"] - 14) < 0.1 and abs(zb["b"] - 35) < 0.1 and zb["r"] > 5, zb)
    pg.evaluate("document.querySelector('#vid').currentTime = 3"); time.sleep(0.8)
    cap = lambda: pg.evaluate("""(() => { const s = document.querySelector('#stage').getBoundingClientRect(), c = document.querySelector('#sub').getBoundingClientRect(); return { l: (c.left - s.left) / s.width, r: (c.right - s.left) / s.width, b: (s.bottom - c.bottom) / s.height, vis: getComputedStyle(document.querySelector('#subWrap')).display !== 'none' && c.width > 0 }; })()""")
    c1 = cap()
    check("v18: the caption stays inside the zones (clear of the bottom 35% and the side buttons)", c1["vis"] and c1["b"] >= 0.35 - 0.012 and c1["l"] >= 0.06 - 0.012 and c1["r"] <= 0.87 + 0.012, c1)
    pg.select_option("#safeSel", "none"); time.sleep(0.6)
    c2 = cap()
    check("v18: with 'no zones' the overlay goes and the caption may sit lower", not pg.is_visible("#safeUi") and c2["b"] < c1["b"] - 0.05, (c1, c2))
    check("v18: the zone choice is remembered", pg.evaluate("JSON.parse(localStorage.getItem('ss_set3')).safe") == "none")
    pg.select_option("#safeSel", "tikreels"); time.sleep(0.4)
    pg.click("#btnUndo"); time.sleep(0.4)
    check("v18: Undo takes the zone choice back", pg.evaluate("__ss.safe") == "none", pg.evaluate("__ss.safe"))
    pg.click("#btnRedo"); time.sleep(0.4)
    pg.click("#fmtBarSeg button[data-f='original']"); time.sleep(0.4)
    pg.click("#btnUndo"); time.sleep(0.4)
    check("v18: Undo takes the format back (9:16), Redo returns to the original", pg.evaluate("__ss.scene.format") == "9:16", pg.evaluate("__ss.scene.format"))
    pg.click("#btnRedo"); time.sleep(0.4)
    check("v18: Redo returns to the original format", pg.evaluate("__ss.scene.format") == "original")
    # trim: drawn from the state, nothing drawn for the whole clip
    def trim_vis():
        return pg.evaluate("""(() => { const D = __ss.video.dur, T = __ss.trim, q = s => document.querySelector(s), vis = e => !e.hidden && e.getBoundingClientRect().width > 0;
          return { a: T.a / D * 100, b: T.b / D * 100, L: vis(q('#trimL')) ? parseFloat(q('#trimL').style.width) : 0, R: vis(q('#trimR')) ? parseFloat(q('#trimR').style.width) : 0,
                   F: !q('#trimFrame').hidden, hi: parseFloat(q('#hIn').style.left), ho: parseFloat(q('#hOut').style.left), info: q('#trimInfo').textContent, reset: q('#btnTrimReset').disabled }; })()""")
    def trim_ok():
        v = trim_vis()
        return abs(v["L"] - v["a"]) < 0.3 and abs(v["R"] - (100 - v["b"])) < 0.3 and abs(v["hi"] - v["a"]) < 0.3 and abs(v["ho"] - v["b"]) < 0.3
    v = trim_vis()
    check("v18: whole clip: no shade, no frame, nothing to reset, the text says the whole clip", v["L"] == 0 and v["R"] == 0 and not v["F"] and v["reset"] and "cijeli" in v["info"].lower(), v)
    pg.evaluate("document.querySelector('#vid').currentTime = 7"); time.sleep(0.3); pg.click("#btnOut")
    pg.evaluate("document.querySelector('#vid').currentTime = 2"); time.sleep(0.3); pg.click("#btnIn"); time.sleep(0.3)
    v = trim_vis()
    check("v18: after In and Out the shade, frame, handles and text all show the same range", trim_ok() and v["F"] and v["L"] > 10 and v["R"] > 30 and not v["reset"] and "Izvoz: 0:" in v["info"], v)
    pg.click("#btnUndo"); time.sleep(0.3)
    check("v18: the drawing follows Undo", trim_ok(), trim_vis())
    pg.click("#btnRedo"); time.sleep(0.3)
    check("v18: the drawing follows Redo", trim_ok() and trim_vis()["F"], trim_vis())
    # dragging a handle, and no handle that keeps following the mouse afterwards
    tlb = pg.locator("#tl").bounding_box(); ho = pg.locator("#hOut").bounding_box()
    pg.mouse.move(ho["x"] + ho["width"] / 2, ho["y"] + ho["height"] / 2); pg.mouse.down(); pg.mouse.move(tlb["x"] + tlb["width"] * 0.75, ho["y"] + 5, steps=8)
    check("v18: the time is shown while a handle is dragged", pg.is_visible("#tlTip"))
    pg.mouse.up(); time.sleep(0.2)
    b_after = pg.evaluate("__ss.trim.b"); D = pg.evaluate("__ss.video.dur")
    check("v18: dragging the end handle sets the end (75%)", abs(b_after / D - 0.75) < 0.03 and trim_ok(), (b_after, D))
    pg.mouse.move(tlb["x"] + tlb["width"] * 0.4, ho["y"] + 5, steps=5); time.sleep(0.2)
    check("v18: after the button is let go the handle no longer follows the mouse", abs(pg.evaluate("__ss.trim.b") - b_after) < 1e-6 and not pg.is_visible("#tlTip"), pg.evaluate("__ss.trim"))
    hi = pg.locator("#hIn").bounding_box()
    pg.mouse.move(hi["x"] + hi["width"] / 2, hi["y"] + hi["height"] / 2); pg.mouse.down(); pg.mouse.move(tlb["x"] + tlb["width"] * 0.3, hi["y"] + 5, steps=6)
    a_mid = pg.evaluate("__ss.trim.a")
    pg.evaluate("window.dispatchEvent(new PointerEvent('pointercancel'))")
    pg.mouse.move(tlb["x"] + tlb["width"] * 0.5, hi["y"] + 5, steps=6); time.sleep(0.2)
    check("v18: a cancelled drag (pointercancel) ends at once", abs(pg.evaluate("__ss.trim.a") - a_mid) < 1e-6, (a_mid, pg.evaluate("__ss.trim.a")))
    pg.mouse.up(); time.sleep(0.4)
    # a damaged range does not break the drawing
    pg.evaluate("__ss.trim = { a: NaN, b: 'x' }"); pg.evaluate("document.querySelector('#vid').currentTime = 5"); time.sleep(0.3); pg.click("#btnOut"); time.sleep(0.3)
    tv = pg.evaluate("__ss.trim")
    check("v18: a damaged trim is repaired to a valid range and drawn correctly", all(isinstance(tv[k], (int, float)) and tv[k] == tv[k] for k in "ab") and tv["b"] > tv["a"] and trim_ok(), tv)
    pg.evaluate("document.querySelector('#vid').currentTime = 4"); time.sleep(0.3); pg.click("#btnOut"); time.sleep(0.3)
    pg.click("#btnTrimReset"); time.sleep(0.3)
    v = trim_vis()
    check("v18: Whole clip clears the drawing again", v["L"] == 0 and v["R"] == 0 and not v["F"] and v["reset"], v)
    pg.evaluate("document.querySelector('#vid').currentTime = 6"); time.sleep(0.3); pg.click("#btnOut"); time.sleep(0.9)
    pg2 = new_page("", pg.context)
    pg2.set_input_files("#fileIn", ROOT + "/tests/test.webm"); pg2.click("#chWhole")
    pg2.wait_for_selector("#editor:not([hidden])", timeout=20000); time.sleep(1.0)
    tv2 = pg2.evaluate("""(() => { const D = __ss.video.dur, T = __ss.trim; return { b: T.b, W: parseFloat(document.querySelector('#trimR').style.width), D }; })()""")
    check("v18: a restored project draws the restored trim", abs(tv2["b"] - 6) < 0.1 and abs(tv2["W"] - (100 - tv2["b"] / tv2["D"] * 100)) < 0.3, tv2)
    check("v18: ruler with times is drawn", pg2.locator("#ruler .tk").count() >= 3)
    check("v18: no page errors (history, trim, format bar)", not [e for e in pg.errors + pg2.errors if not e.startswith("console:")], pg.errors + pg2.errors)
    pg2.close()
    # sync: nudging all captions
    s_old = pg.evaluate("__ss.segs.map(g => g.s)")
    pg.click("#btnNudgeP"); time.sleep(0.3)
    s_new = pg.evaluate("__ss.segs.map(g => g.s)")
    check("v18: 'all later' moves every caption by 0.1 s", all(abs(b - a - 0.1) < 0.02 for a, b in zip(s_old, s_new)), (s_old, s_new))
    pg.click("#btnUndo"); time.sleep(0.3)
    check("v18: Undo takes the nudge back", pg.evaluate("__ss.segs.map(g => g.s)") == s_old)
    for _ in range(6): pg.click("#btnNudgeM"); time.sleep(0.05)
    sg = pg.evaluate("({m: Math.min(...__ss.segs.map(g => g.s)), ok: __ss.segs.every(g => g.e > g.s)})")
    check("v18: 'all earlier' never goes below zero and keeps every caption valid", sg["m"] >= 0 and sg["ok"], sg)
    pg.click("#btnSync"); time.sleep(2.0)
    check("v18: the align button answers and breaks nothing", any(x in toast_txt() for x in ("Poravnanje preskočeno", "poravnati sa zvukom", "već poklapaju")) and pg.evaluate("__ss.segs.every((g, i, a) => g.e > g.s && (i === 0 || g.s >= a[i - 1].e - 1e-6))"), toast_txt())
    pg.context.close()

    # ---- translation: a service that fails at first is asked again; the backup is marked and named
    gc0, mc0 = STATE["gcalls"], STATE["mcalls"]
    STATE["google"] = "flaky"; STATE["gfail"] = 3
    pg = run_clip("#nochrome")
    sg = pg.evaluate("({all: __ss.segs.every(g => (g.tr || '').trim()), weak: __ss.segs.filter(g => g.eng).length, n: __ss.segs.length})")
    check("v18: Google fails at first and answers later: every caption is translated without the backup", sg["all"] and sg["weak"] == 0 and STATE["mcalls"] == mc0 and STATE["gcalls"] - gc0 > 3, (sg, STATE["gcalls"] - gc0, STATE["mcalls"] - mc0))
    pg.context.close()
    STATE["google"] = "down"; mc0 = STATE["mcalls"]
    pg = run_clip("#nochrome")
    sg = pg.evaluate("({all: __ss.segs.every(g => (g.tr || '').trim()), weak: __ss.segs.filter(g => g.eng === 'MyMemory').length, blocks: document.querySelectorAll('#tlBlocks .tlb.cap.weak').length, note: document.querySelector('#trNote').textContent})")
    check("v18: with Google down the backup translates, and those captions are marked and the person is told", sg["all"] and sg["weak"] > 0 and sg["blocks"] == sg["weak"] and "MyMemory" in sg["note"] and STATE["mcalls"] > mc0, sg)
    pg.context.close()
    STATE["google"] = "ok"

    # ---- sync in the pipeline: a clip with speech at 1-3, 5-8 and 9-11 s; the recognizer reports the words 0.6 s late
    sync_path = "/tmp/sync_test.mp4"
    if not os.path.exists(sync_path):
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=5", "-f", "lavfi", "-i", "sine=frequency=220:sample_rate=16000", "-af", "volume='if(between(t,1,3)+between(t,5,8)+between(t,9,11),1,0.01)':eval=frame", "-t", "12", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", sync_path], check=True)
    STATE["asr"] = "shifted"
    pg = new_page("#nochrome-groq")
    pg.set_input_files("#fileIn", sync_path); pg.click("#chWhole")
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    st = pg.evaluate("__ss.segs.map(g => [g.s, g.e])")
    truth = [(1, 3), (5, 8), (9, 11)]
    check("v18: the captions start where the speech starts (0.6 s late words were pulled back)", len(st) >= 3 and all(abs(st[i][0] - truth[i][0]) < 0.2 for i in range(3)), st)
    check("v18: ... and the start is not later than the speech", all(st[i][0] <= truth[i][0] + 0.05 for i in range(3)), st)
    check("v18: the message tells about the alignment", "poravnati" in toast_txt(), toast_txt())
    check("v18: no page errors (sync, translation retries)", not [e for e in pg.errors if not e.startswith("console:")], pg.errors)
    pg.context.close()
    STATE["asr"] = "ok"
    # ================= 26. version 18: drag and drop everywhere (captions on the picture, cover-ups, blocks on the timeline)
    STATE.update(google="ok", mm="ok", asr="ok", groq="ok")
    pg = run_clip("#nochrome")
    pg.evaluate("document.querySelector('#vid').currentTime = 1"); time.sleep(0.7)
    sb = lambda: pg.locator("#sub").bounding_box()
    ctr = lambda b: (b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    st_of = lambda: pg.evaluate("({x: __ss.style.x, b: __ss.style.bottom, s: __ss.style.size, hasx: 'x' in __ss.style})")
    b0 = sb(); st0 = st_of()
    check("dd: a caption shows at 1 s", bool(b0) and b0["width"] > 10, b0)
    cx, cy = ctr(b0)
    pg.mouse.move(cx, cy)
    check("dd: pointing at the caption shows a frame with four corner and two side handles", pg.evaluate("getComputedStyle(document.querySelector('#subFx')).display") == "block" and pg.locator("#subFx i").count() == 6)
    pg.mouse.down(); pg.mouse.move(cx - 80, cy - 60, steps=6); pg.mouse.up(); time.sleep(0.7)
    st1 = st_of(); b1 = sb()
    check("dd: dragging the caption moves it sideways and up", st1["x"] is not None and st1["x"] < 0.5 and st1["b"] > st0["b"] + 5 and ctr(b1)[0] < cx - 40 and b1["y"] < b0["y"] - 30, (st0, st1, b0, b1))
    cx1, cy1 = ctr(b1)
    pg.mouse.move(cx1, cy1); pg.mouse.down(); pg.mouse.move(cx1 + 80, cy1 + 60, steps=6)
    guide_on = pg.evaluate("!document.querySelector('#subGuide').hidden")
    pg.mouse.up(); time.sleep(0.7)
    st2 = st_of()
    check("dd: back at the middle the caption snaps (a guide shows) and forgets the sideways position", guide_on and not st2["hasx"] and st2["b"] == st0["b"], (guide_on, st2, st0))
    check("dd: the guide goes away after the drag", pg.evaluate("document.querySelector('#subGuide').hidden"))
    pg.click("#btnUndo"); time.sleep(0.4)
    check("dd: Undo puts the caption where it was before the move back", st_of()["x"] is not None and st_of()["x"] < 0.5, st_of())
    pg.click("#btnRedo"); time.sleep(0.4)
    # the corners change the size of the letters
    b2 = sb(); cx2, cy2 = ctr(b2); pg.mouse.move(cx2, cy2); size0 = st_of()["s"]
    h = pg.locator("#subFx i[data-c=se]").bounding_box(); hx, hy = ctr(h)
    pg.mouse.move(hx, hy); pg.mouse.down(); pg.mouse.move(hx + 60, hy + 30, steps=6); pg.mouse.up(); time.sleep(0.7)
    size1 = st_of()["s"]
    check("dd: dragging a corner outwards makes the letters larger", size1 > size0 + 0.3 and 2 <= size1 <= 7, (size0, size1))
    check("dd: the size slider shows the new size", abs(float(pg.input_value("#lkSize")) - size1) < 0.05, (pg.input_value("#lkSize"), size1))
    b3 = sb(); cx3, cy3 = ctr(b3); pg.mouse.move(cx3, cy3)
    h = pg.locator("#subFx i[data-c=nw]").bounding_box(); hx, hy = ctr(h)
    pg.mouse.move(hx, hy); pg.mouse.down(); pg.mouse.move(hx + 60, hy + 30, steps=6); pg.mouse.up(); time.sleep(0.7)
    size2 = st_of()["s"]
    check("dd: dragging a corner inwards makes them smaller, never below the smallest size", size2 < size1 - 0.3 and size2 >= 1.2, (size1, size2))
    pg.click("#btnUndo"); time.sleep(0.4)
    check("dd: Undo takes the resize back", abs(st_of()["s"] - size1) < 0.05, (st_of(), size1))
    pg.dblclick("#sub"); time.sleep(0.7)
    st3 = st_of()
    check("dd: a double click puts the captions back in the middle", not st3["hasx"] and st3["b"] == st0["b"], st3)
    pg.mouse.move(*ctr(sb())); pg.mouse.down(); pg.mouse.move(ctr(sb())[0] - 60, ctr(sb())[1], steps=4); pg.mouse.up(); time.sleep(0.6)
    check("dd: moved again", st_of()["hasx"], st_of())
    pg.click("#rail [data-tab=lines]"); pg.click("#capSeg [data-tab=look]"); time.sleep(0.3)
    pg.click("#btnCapCenter"); time.sleep(0.5)
    check("dd: the button in the style tab does the same", not st_of()["hasx"] and st_of()["b"] == st0["b"], st_of())
    # a cover-up: four corners, and the blocks on the timeline
    pg.click(".tabs button[data-tab=hide]")
    box = pg.locator("#stage").bounding_box()
    pg.mouse.move(box["x"] + box["width"] * 0.2, box["y"] + box["height"] * 0.2)
    pg.mouse.down(); pg.mouse.move(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.4, steps=5); pg.mouse.up(); time.sleep(0.4)
    check("dd: the selected cover-up has four corner handles", pg.locator("#covers .cv.sel .hd").count() == 4, pg.locator("#covers .cv.sel .hd").count())
    c0 = pg.evaluate("({...__ss.covers[0]})")
    h = pg.locator("#covers .cv.sel .hd[data-c=nw]").bounding_box(); hx, hy = ctr(h)
    pg.mouse.move(hx, hy); pg.mouse.down(); pg.mouse.move(hx + 25, hy + 12, steps=5); pg.mouse.up(); time.sleep(0.4)
    c1 = pg.evaluate("({...__ss.covers[0]})")
    check("dd: the top left corner moves the top left, the opposite corner stays", c1["x"] > c0["x"] + 0.01 and c1["y"] > c0["y"] + 0.005 and abs(c1["x"] + c1["w"] - c0["x"] - c0["w"]) < 1e-6 and abs(c1["y"] + c1["h"] - c0["y"] - c0["h"]) < 1e-6, (c0, c1))
    h = pg.locator("#covers .cv.sel .hd[data-c=ne]").bounding_box(); hx, hy = ctr(h)
    pg.mouse.move(hx, hy); pg.mouse.down(); pg.mouse.move(hx + 25, hy - 4, steps=5); pg.mouse.up(); time.sleep(0.4)
    c2 = pg.evaluate("({...__ss.covers[0]})")
    check("dd: the top right corner moves the top right, the bottom left stays", c2["w"] > c1["w"] + 0.01 and abs(c2["x"] - c1["x"]) < 1e-6 and abs(c2["y"] + c2["h"] - c1["y"] - c1["h"]) < 1e-6, (c1, c2))
    pg.uncheck("#cpWhole"); pg.fill("#cpFrom", "1"); pg.fill("#cpTo", "7"); time.sleep(0.4)
    tlb = lambda sel: pg.locator("#tlBlocks " + sel).first.bounding_box()
    cov = lambda: pg.evaluate("({w: __ss.covers[0].whole, f: __ss.covers[0].from, t: __ss.covers[0].to})")
    k0 = cov(); bb = tlb(".tlb.cov"); x, y = ctr(bb)
    pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + 100, y, steps=8); pg.mouse.up(); time.sleep(0.6)
    k1 = cov()
    check("dd: dragging the cover-up block on the timeline moves it in time, the length stays", k1["f"] > k0["f"] + 0.5 and abs((k1["t"] - k1["f"]) - (k0["t"] - k0["f"])) < 0.15 and not k1["w"], (k0, k1))
    hl = tlb(".tlb.cov i.hl"); x, y = ctr(hl)
    pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + 50, y, steps=6); pg.mouse.up(); time.sleep(0.6)
    k2 = cov()
    check("dd: the left edge changes only the start", k2["f"] > k1["f"] + 0.2 and abs(k2["t"] - k1["t"]) < 1e-6, (k1, k2))
    hr = tlb(".tlb.cov i.hr"); x, y = ctr(hr)
    pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x - 40, y, steps=6); pg.mouse.up(); time.sleep(0.6)
    k3 = cov()
    check("dd: the right edge changes only the end, and the cover-up never gets shorter than 0.3 s", k3["t"] < k2["t"] - 0.2 and abs(k3["f"] - k2["f"]) < 1e-6 and k3["t"] - k3["f"] >= 0.3 - 1e-6, (k2, k3))
    pg.mouse.move(*ctr(tlb(".tlb.cov i.hr"))); pg.mouse.down(); pg.mouse.move(ctr(tlb(".tlb.cov i.hl"))[0] - 400, ctr(tlb(".tlb.cov"))[1], steps=8); pg.mouse.up(); time.sleep(0.6)
    k4 = cov()
    check("dd: pulling the right edge far to the left stops at the minimum length", abs((k4["t"] - k4["f"]) - 0.3) < 0.11, k4)
    pg.keyboard.press("Control+z"); time.sleep(0.4)
    check("dd: Ctrl+Z takes the last move of the block back", abs(cov()["t"] - k3["t"]) < 1e-6, (cov(), k3))
    # a title
    pg.click("[data-tab=frame]"); acc(pg, "texts"); pg.click("#txAdd"); time.sleep(0.4)
    pg.uncheck("#txWhole"); pg.fill("#txFrom", "1"); pg.fill("#txTo", "7"); pg.locator("#txTo").dispatch_event("change"); time.sleep(0.4)
    tx = lambda: pg.evaluate("({f: __ss.scene.texts[0].from, t: __ss.scene.texts[0].to})")
    t0 = tx(); check("dd: the title has a time range to work with", t0["f"] == 1 and t0["t"] == 7, t0)
    bb = tlb(".tlb.txt"); x, y = ctr(bb)
    pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + 100, y, steps=8); pg.mouse.up(); time.sleep(0.6)
    t1 = tx()
    check("dd: dragging the title block moves it in time, the length stays", t1["f"] > t0["f"] + 0.5 and abs((t1["t"] - t1["f"]) - 6) < 0.15, (t0, t1))
    hr = tlb(".tlb.txt i.hr"); x, y = ctr(hr)
    pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x - 50, y, steps=6); pg.mouse.up(); time.sleep(0.6)
    t2 = tx()
    check("dd: the right edge of a title changes only its end", t2["t"] < t1["t"] - 0.2 and abs(t2["f"] - t1["f"]) < 1e-6, (t1, t2))
    # ---- a caption stretched over its neighbours (like a clip in a video editor), and a caption moved between them
    pg2 = run_clip("#nochrome")
    S2 = lambda: pg2.evaluate("__ss.segs.map(g => [g.s, g.e, g.src, g.tr])")
    tb = pg2.locator("#tl").bounding_box(); D2 = pg2.evaluate("__ss.video.dur")
    dx = lambda t0, t1: (t1 - t0) / D2 * tb["width"]
    n0 = S2(); texts0 = [g[2] for g in n0]
    check("dd: four captions to start with", len(n0) == 4, n0)
    def edge_drag(i, which, to_time, release=True):
        h = pg2.locator("#tlBlocks .tlb.cap").nth(i).locator("i." + which).bounding_box(); x, y = ctr(h)
        cur = n0[i][1] if which == "hr" else n0[i][0]
        pg2.mouse.move(x, y); pg2.mouse.down(); pg2.mouse.move(x + dx(cur, to_time), y, steps=10)
        if release: pg2.mouse.up(); time.sleep(0.7)
    edge_drag(0, "hr", 3.5)
    n1 = S2()
    check("dd: stretching the end of a caption into the next one cuts the next one back, nothing is lost", len(n1) == 4 and abs(n1[0][1] - 3.5) < 0.12 and abs(n1[1][0] - n1[0][1]) < 0.02 and abs(n1[1][1] - n0[1][1]) < 1e-6 and [g[2] for g in n1] == texts0, n1)
    pg2.click("#btnUndo"); time.sleep(0.5)
    check("dd: Undo gives the neighbour its time back", S2() == n0, S2())
    edge_drag(0, "hr", 6.5, release=False)
    check("dd: while it is dragged over a whole caption, that one is marked as joining", pg2.locator("#tlBlocks .tlb.cap.merge").count() == 1, pg2.locator("#tlBlocks .tlb.cap.merge").count())
    pg2.mouse.up(); time.sleep(0.8)
    n2 = S2()
    check("dd: covering a caption completely joins its text to the stretched one", len(n2) == 3 and texts0[0] in n2[0][2] and texts0[1] in n2[0][2] and n2[0][2].index(texts0[0]) < n2[0][2].index(texts0[1]) and abs(n2[0][1] - 6.5) < 0.12, n2)
    check("dd: the translation of the covered caption is kept too", n0[1][3] in n2[0][3], n2)
    check("dd: the caption after it is cut back to the new end", n2[1][0] >= n2[0][1] - 0.02 and n2[1][0] <= n0[2][0] + 6.5 - 5.66 + 1e-6 + 1, n2)
    check("dd: a toast tells what happened", "Spojeno" in pg2.inner_text("#toast") or "Merged" in pg2.inner_text("#toast"), pg2.inner_text("#toast"))
    pg2.click("#btnUndo"); time.sleep(0.5)
    check("dd: Undo brings the covered caption back, with its text", S2() == n0, S2())
    # Escape takes a drag back
    edge_drag(0, "hr", 6.5, release=False)
    pg2.keyboard.press("Escape"); time.sleep(0.6); pg2.mouse.up(); time.sleep(0.4)
    check("dd: Escape during the drag takes it back", S2() == n0, S2())
    check("dd: and nothing stays marked", pg2.locator("#tlBlocks .tlb.cap.merge").count() == 0)
    # the start edge pulled partly over the caption before it only cuts that one back
    edge_drag(1, "hl", 0.6)
    n3 = S2()
    check("dd: the start edge pulled partly over the caption before it cuts that one back", len(n3) == 4 and abs(n3[1][0] - 0.6) < 0.12 and abs(n3[0][1] - n3[1][0]) < 0.02 and [g[2] for g in n3] == texts0, n3)
    pg2.click("#btnUndo"); time.sleep(0.5)
    check("dd: Undo restores it", S2() == n0, S2())
    # the start edge pulled over the whole caption before it covers it, its text goes in front
    edge_drag(1, "hl", 0.05)
    n3 = S2()
    check("dd: the start edge pulled over the whole caption before it joins them, its text goes in front", len(n3) == 3 and n3[0][2].startswith(texts0[0]) and texts0[1] in n3[0][2] and n3[0][2].index(texts0[0]) < n3[0][2].index(texts0[1]) and n3[0][1] >= n0[1][1] - 0.03, n3)
    pg2.click("#btnUndo"); time.sleep(0.5)
    # v26: a whole caption pushes its neighbours (they keep their length and order) instead of stopping at them
    b = pg2.locator("#tlBlocks .tlb.cap").nth(2).bounding_box(); x, y = ctr(b)
    pg2.mouse.move(x, y); pg2.mouse.down(); pg2.mouse.move(x - dx(0, 6), y, steps=10); pg2.mouse.up(); time.sleep(0.7)
    n4 = S2()
    L = lambda g: g[1] - g[0]
    check("v26: moving a caption to the left pushes the one before it, no overlap, lengths kept", len(n4) == 4 and n4[2][0] < n0[2][0] - 0.2 and all(n4[i][1] <= n4[i + 1][0] + 0.011 for i in range(3)) and all(abs(L(n4[i]) - L(n0[i])) < 0.02 for i in range(4)), n4)
    pg2.mouse.move(*ctr(pg2.locator("#tlBlocks .tlb.cap").nth(2).bounding_box())); 
    b = pg2.locator("#tlBlocks .tlb.cap").nth(2).bounding_box(); x, y = ctr(b)
    pg2.mouse.down(); pg2.mouse.move(x + dx(0, 6), y, steps=10); pg2.mouse.up(); time.sleep(0.7)
    n5 = S2()
    check("v26: moving it to the right pushes the next one, no overlap", len(n5) == 4 and n5[2][0] > n4[2][0] + 0.2 and all(n5[i][1] <= n5[i + 1][0] + 0.011 for i in range(3)) and all(abs(L(n5[i]) - L(n0[i])) < 0.02 for i in range(4)), n5)
    check("dd: no page errors while stretching", not [e for e in pg2.errors if not e.startswith("console:")], pg2.errors)
    pg2.context.close()
    check("dd: no page errors while dragging", not [e for e in pg.errors if not e.startswith("console:")], pg.errors)
    pg.context.close()
    # ---------------- 28. v21: the whole way (long recording, smart clipping, longer clip, translation, effects, export) and the new editor
    STATE["asr"] = "sentences"; STATE["asrcalls"].clear(); STATE["gem"].clear(); STATE["gemrate"].clear()
    pg = new_page("#groq")
    pg.set_input_files("#fileIn", long_path)
    pg.click("#chFind"); pg.wait_for_selector("#clipsView:not([hidden])", timeout=30000)
    pg.select_option("#cN", "5"); pg.select_option("#cLen", "30-75")
    pg.click("#btnSmart"); wait_idle(pg, 180000)
    pg.locator("#cands .cand").first.locator("[data-a=edit]").click()
    pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    E = lambda: pg.evaluate("({segs: __ss.segs.map(g => [g.s, g.e, g.src, g.tr]), trim: __ss.trim, rec: __ss.rec, v: {t0: __ss.video.t0, dur: __ss.video.dur, cs: __ss.video.clipS, ce: __ss.video.clipE}})")
    e0 = E()
    check("e2e: the clip opens inside the whole recording with its own part marked", e0["v"]["cs"] is not None and abs(e0["v"]["t0"] + e0["trim"]["a"] - e0["v"]["cs"]) < 0.02 and abs(e0["v"]["t0"] + e0["trim"]["b"] - e0["v"]["ce"]) < 0.02 and e0["v"]["dur"] > e0["trim"]["b"] - e0["trim"]["a"] + 5, e0["v"])
    check("e2e: captions only inside the marked part", len(e0["segs"]) >= 2 and all(e0["trim"]["a"] - 0.05 <= g[0] and g[1] <= e0["trim"]["b"] + 0.6 for g in e0["segs"]), (e0["trim"], e0["segs"][:2], e0["segs"][-1:]))
    check("e2e: every caption is translated, each with its own words", all(g[3] == "EN: " + g[2] for g in e0["segs"]), [(g[2], g[3]) for g in e0["segs"]][:4])
    # the clip is made 10 s longer by dragging its end: only the new part is recognized and translated
    n_calls = len(STATE["asrcalls"]); last0 = max(g[1] for g in e0["segs"])
    tb = pg.locator("#tl").bounding_box(); D = e0["v"]["dur"]
    hx = tb["x"] + e0["trim"]["b"] / D * tb["width"]; hy = tb["y"] + 40     # v26: the clip handles cover the ruler and the recording row
    pg.mouse.move(hx, hy); pg.mouse.down(); pg.mouse.move(hx + 6 / D * tb["width"], hy, steps=12); pg.mouse.up()
    time.sleep(0.8); wait_idle(pg, 90000); time.sleep(0.5)
    e1 = E()
    new = [g for g in e1["segs"] if g[0] >= last0 - 0.01]
    sent = sum(c["secs"] for c in STATE["asrcalls"][n_calls:])
    check("e2e: dragging the end past the clip makes it longer", e1["trim"]["b"] > e0["trim"]["b"] + 4, (e0["trim"], e1["trim"]))
    check("e2e: the added part gets captions, after the old ones", len(new) >= 1 and len(e1["segs"]) > len(e0["segs"]), (len(e0["segs"]), len(e1["segs"]), new[:2]))
    check("e2e: only the added part is sent to recognition (a few seconds, not the whole clip)", 0 < sent < 14, sent)
    check("e2e: the added captions are translated too", all(g[3] == "EN: " + g[2] for g in new), new[:3])
    check("e2e: the old captions are kept as they were", e1["segs"][:len(e0["segs"])] == e0["segs"], (e0["segs"][:2], e1["segs"][:2]))
    # the end can be dragged far into the recording: the timeline scrolls by itself at its edge
    bx = pg.locator("#tlScroll").bounding_box(); hb = pg.locator("#hOut").bounding_box(); b_before = pg.evaluate("__ss.trim.b")
    pg.mouse.move(hb["x"] + hb["width"] / 2, hb["y"] + hb["height"] / 2); pg.mouse.down()
    pg.mouse.move(bx["x"] + bx["width"] - 5, hb["y"] + hb["height"] / 2, steps=5)
    for _ in range(25): pg.mouse.move(bx["x"] + bx["width"] - 4 + (_ % 2), hb["y"] + hb["height"] / 2); time.sleep(0.03)
    b_far = pg.evaluate("__ss.trim.b"); pg.keyboard.press("Escape"); pg.mouse.up(); time.sleep(0.3); wait_idle(pg, 90000)
    check("e2e: dragging at the edge scrolls the timeline, so the clip can grow past the visible part", b_far > b_before + 20, (b_before, b_far))
    check("e2e: Escape takes that drag back, nothing is recognized", abs(pg.evaluate("__ss.trim.b") - b_before) < 0.01, (b_before, pg.evaluate("__ss.trim.b")))
    check("e2e: what was heard is remembered", e1["rec"] and abs(e1["rec"]["b"] - e1["trim"]["b"]) < 0.01, e1["rec"])
    pg.keyboard.press("Control+z"); time.sleep(0.4)
    check("e2e: Undo takes the longer clip back", abs(pg.evaluate("__ss.trim.b") - e0["trim"]["b"]) < 0.3 or pg.evaluate("__ss.segs.length") == len(e0["segs"]), pg.evaluate("__ss.trim"))
    pg.keyboard.press("Control+y"); time.sleep(0.4)
    # effects and a caption animation, then the export
    pg.click(".tabs button[data-tab=frame]"); acc(pg, "format"); pg.click("#fmtSeg button[data-f='9:16']"); time.sleep(0.4)
    pg.click(".tabs button[data-tab=fx]"); time.sleep(0.3)
    check("v26: the effects panel shows 14 filters and 6 picture animations each for in and out", pg.locator("#fxFilters .tile").count() == 14 and pg.locator("#fxVin .tile").count() == 6 and pg.locator("#fxVout .tile").count() == 6)
    pg.click("#fxFilters [data-flt=warm]"); pg.click("#fxKb button[data-kb=in]")
    # v25: caption animations are in Captions > Look and animation, as 10 moving tiles
    pg.click("#rail [data-tab=lines]"); pg.click("#capSeg [data-tab=look]"); time.sleep(0.3)
    check("v27: Look and animation shows 13 caption animations", pg.locator("#fxAnims .tile").count() == 13, pg.locator("#fxAnims .tile").count())
    pg.click("#fxAnims [data-anim=type]"); time.sleep(0.3)
    sc = pg.evaluate("__ss.scene.fx"); st_anim = pg.evaluate("__ss.style.anim")
    check("e2e: filter, camera move and typing animation are set", {k: sc[k] for k in ("filter", "amt", "kb")} == {"filter": "warm", "amt": 1, "kb": "in"} and st_anim == "type", (sc, st_anim))
    pg.click("#btnExport"); time.sleep(0.2)
    pg.evaluate("document.querySelector('#exSize').value = '480'")
    pg.click("#doExport")
    pg.wait_for_selector("#exResult:not([hidden])", timeout=180000)
    name = pg.get_attribute("#exLink", "download")
    data = pg.evaluate("fetch(document.querySelector('#exLink').href).then(r=>r.arrayBuffer()).then(b=>Array.from(new Uint8Array(b)))")
    outp = OUT + "/e2e_" + name; open(outp, "wb").write(bytes(data))
    pr = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,width,height,duration", "-of", "json", outp], capture_output=True, text=True)
    info = json.loads(pr.stdout or "{}").get("streams", [])
    vs = [x for x in info if x.get("codec_type") == "video"]
    tr2 = pg.evaluate("__ss.trim"); dur = float(vs[0].get("duration") or 0) if vs else 0
    check("e2e: the export is 9:16, as long as the longer clip, with sound", vs and vs[0].get("height") == 854 and abs(dur - (tr2["b"] - tr2["a"])) < 0.8 and any(x.get("codec_type") == "audio" for x in info), (info, tr2))
    pg.click("#exResult [data-close=mdExport]")
    check("e2e: no page errors on the whole way", not [e for e in pg.errors if not e.startswith("console:")], pg.errors)
    pg.context.close()

    # ---- the editor: icon rail, toolbar, shortcuts, right-click menus, captions lower than the app zone, background picture
    STATE["asr"] = "ok"
    pg = run_clip("#nochrome")
    check("v27: the icon rail has eight panels (Elements is new) and only one is open", pg.locator("#rail button").count() == 8 and pg.locator(".right .panel:not([hidden])").count() == 1)
    for tab in ("lines", "look", "text", "elements", "frame", "fx", "audio", "bg", "hide"):
        pg.click(".tabs button[data-tab=%s]" % tab); time.sleep(0.15)
        if not pg.is_visible("#p-" + tab): check("v21: rail opens " + tab, False)
    check("v21: every rail button opens its panel", True)
    check("v21: icon buttons have a description for the mouse and screen readers", all(pg.get_attribute(s_, "aria-label") for s_ in ("#btnSplit", "#btnDelSel", "#btnDup", "#btnSnap", "#play", "#btnOpen", "#btnSettings")))
    pg.click(".tabs button[data-tab=lines]")
    n0 = pg.evaluate("__ss.segs.length"); g1 = pg.evaluate("__ss.segs[1]")
    pg.evaluate("v => { document.querySelector('#vid').currentTime = v; }", (g1["s"] + g1["e"]) / 2); time.sleep(0.4)
    pg.keyboard.press("s"); time.sleep(0.3)
    check("v21: S splits the caption under the playhead", pg.evaluate("__ss.segs.length") == n0 + 1)
    pg.keyboard.press("Control+z"); time.sleep(0.3)
    pg.click("#btnSplit"); time.sleep(0.3)
    check("v21: the scissors button does the same", pg.evaluate("__ss.segs.length") == n0 + 1)
    pg.keyboard.press("Control+z"); time.sleep(0.3)
    pg.click("#btnDup"); time.sleep(0.3)
    check("v21: duplicate adds a copy with the same text", pg.evaluate("__ss.segs.length") == n0 + 1 and pg.evaluate("__ss.segs.filter(g => g.src === %s).length" % json.dumps(g1["src"])) == 2)
    pg.keyboard.press("Control+z"); time.sleep(0.3)
    # right-click on a caption block on the timeline
    blk = pg.locator("#tlBlocks .tlb.cap").nth(1).bounding_box()
    pg.mouse.click(blk["x"] + blk["width"] / 2, blk["y"] + blk["height"] / 2, button="right"); time.sleep(0.3)
    check("v21: right-click on a caption opens its menu", pg.is_visible("#ctxMenu") and "Obriši" in pg.inner_text("#ctxMenu") and "Podijeli" in pg.inner_text("#ctxMenu"), pg.inner_text("#ctxMenu") if pg.is_visible("#ctxMenu") else "")
    pg.keyboard.press("Escape"); time.sleep(0.2)
    check("v21: Escape closes the menu", not pg.is_visible("#ctxMenu"))
    pg.mouse.click(blk["x"] + blk["width"] / 2, blk["y"] + blk["height"] / 2, button="right"); time.sleep(0.3)
    pg.locator("#ctxMenu button.bad").click(); time.sleep(0.3)
    check("v21: Delete in the menu removes that caption", pg.evaluate("__ss.segs.length") == n0 - 1 and pg.evaluate("__ss.segs.every(g => g.src !== %s)" % json.dumps(g1["src"])))
    pg.keyboard.press("Control+z"); time.sleep(0.3)
    check("v21: and Undo brings it back", pg.evaluate("__ss.segs.length") == n0)
    # timeline zoom
    w1 = pg.evaluate("document.querySelector('#tl').getBoundingClientRect().width")
    pg.click("#tlZoomIn"); pg.click("#tlZoomIn"); time.sleep(0.2)
    w2 = pg.evaluate("document.querySelector('#tl').getBoundingClientRect().width")
    check("v21: zooming in makes the timeline wider (it scrolls)", w2 > w1 * 2, (w1, w2))
    pg.evaluate("[1,2,3].forEach(() => { const b = document.querySelector('#tlZoomOut'); if (!b.disabled) b.click(); })"); time.sleep(0.2)
    # captions may go into the app zone, which only warns
    pg.click(".tabs button[data-tab=frame]"); acc(pg, "format"); pg.click("#fmtSeg button[data-f='9:16']"); time.sleep(0.4)
    pg.evaluate("v => { document.querySelector('#vid').currentTime = v; }", (g1["s"] + g1["e"]) / 2); time.sleep(0.4)
    sb = pg.locator("#sub").bounding_box(); stb = pg.locator("#stage").bounding_box()
    pg.mouse.move(sb["x"] + sb["width"] / 2, sb["y"] + sb["height"] / 2); pg.mouse.down()
    pg.mouse.move(sb["x"] + sb["width"] / 2, stb["y"] + stb["height"] * 0.92, steps=8); pg.mouse.up(); time.sleep(0.4)
    sb2 = pg.locator("#sub").bounding_box()
    check("v21: the caption can be dragged down into the app zone", sb2["y"] + sb2["height"] / 2 > stb["y"] + stb["height"] * 0.8 and pg.evaluate("__ss.style.yFree === true"), (sb2, stb))
    check("v21: the zone warns in yellow instead of blocking", "warn" in (pg.get_attribute("#safeUi .sbb", "class") or ""))
    pg.dblclick("#sub"); time.sleep(0.3)
    check("v21: double-click puts it back above the zone, the warning goes", "warn" not in (pg.get_attribute("#safeUi .sbb", "class") or "") and not pg.evaluate("!!__ss.style.yFree"))
    # right-click on the picture: background menu; a picture file dropped on the background panel becomes the background
    stb = pg.locator("#stage").bounding_box()
    pg.mouse.click(stb["x"] + stb["width"] / 2, stb["y"] + 20, button="right"); time.sleep(0.3)
    check("v21: right-click on the picture offers the background actions", pg.is_visible("#ctxMenu") and "Zamijeni" in pg.inner_text("#ctxMenu") and "Zamućeni" in pg.inner_text("#ctxMenu"), pg.inner_text("#ctxMenu") if pg.is_visible("#ctxMenu") else "")
    pg.locator("#ctxMenu button", has_text="Zamućeni").click(); time.sleep(0.3)
    check("v21: the blurred video is the background", pg.evaluate("__ss.scene.bg.type") == "video")
    png = OUT + "/bg.png"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=0x22aa66:s=120x200", "-frames:v", "1", png], check=True)
    pg.click(".tabs button[data-tab=bg]"); time.sleep(0.2)
    pg.set_input_files("#bgFileIn", png); time.sleep(1.0)
    check("v21: a picture chosen in the background panel becomes the background", pg.evaluate("__ss.scene.bg.type") == "image" and pg.evaluate("!!__ss.scene.bg.img"))
    vpath = OUT + "/bgclip.webm"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=160x284:rate=10", "-t", "3", "-c:v", "libvpx", "-b:v", "200k", vpath], check=True)
    pg.set_input_files("#bgFileIn", vpath); time.sleep(1.5)
    check("v21: a video chosen there becomes a looping background without sound", pg.evaluate("__ss.scene.bg.type") == "clip" and "bgclip.webm" in pg.inner_text("#bgClipW"), pg.inner_text("#bgClipW"))
    pg.keyboard.press("Control+z"); time.sleep(0.3)
    check("v21: Undo gives the earlier background back", pg.evaluate("__ss.scene.bg.type") == "image")
    # v23: the corners of a video that fills the picture can be grabbed; a text gets larger by its corner; the caption snaps to the middle both ways
    acc(pg, "box"); pg.click("#bxFill"); time.sleep(0.4)
    bx0 = pg.evaluate("__ss.scene.box")
    hb = pg.locator("#sceneUi .bx.video .hnd[data-h=se]").bounding_box(); hx, hy = ctr(hb)
    top_el = pg.evaluate("([x, y]) => { const e = document.elementFromPoint(x, y); return e.className + ' ' + (e.dataset.h || ''); }", [hx, hy])
    pg.mouse.move(hx, hy); pg.mouse.down(); pg.mouse.move(hx - 50, hy - 50, steps=6); pg.mouse.up(); time.sleep(0.4)
    bx1 = pg.evaluate("__ss.scene.box")
    check("v23: the corner of a video that fills the picture is under the mouse and makes it smaller", "hnd se" in top_el and bx1["w"] < bx0["w"] - 0.05, (top_el, bx0, bx1))
    pg.click(".tabs button[data-tab=text]"); time.sleep(0.2); pg.click("#txAdd"); time.sleep(0.4)
    sz0 = pg.evaluate("__ss.scene.texts[__ss.scene.texts.length - 1].size")
    tb2 = pg.locator("#sceneUi .bx.text.sel").bounding_box()
    th = pg.locator("#sceneUi .bx.text.sel .hnd[data-h=se]").bounding_box(); hx, hy = ctr(th)
    pg.mouse.move(hx, hy); pg.mouse.down(); pg.mouse.move(hx + 40, hy + 20, steps=6); pg.mouse.up(); time.sleep(0.4)
    sz1 = pg.evaluate("__ss.scene.texts[__ss.scene.texts.length - 1].size")
    check("v23: dragging a corner of a text makes its letters larger (no slider needed)", sz1 > sz0 + 0.5, (sz0, sz1))
    pg.keyboard.press("Control+z"); time.sleep(0.3)
    check("v23: Undo takes the text size back", abs(pg.evaluate("__ss.scene.texts[__ss.scene.texts.length - 1].size") - sz0) < 0.05)
    pg.click(".tabs button[data-tab=lines]"); time.sleep(0.2)
    pg.evaluate("v => { document.querySelector('#vid').currentTime = v; }", (g1["s"] + g1["e"]) / 2); time.sleep(0.4)
    sb0 = pg.locator("#sub").bounding_box(); stg = pg.locator("#stage").bounding_box(); cx0, cy0 = ctr(sb0)
    pg.mouse.move(cx0, cy0); pg.mouse.down()
    pg.mouse.move(stg["x"] + stg["width"] / 2 + 3, stg["y"] + stg["height"] / 2 + 2, steps=10)
    gv = pg.evaluate("!document.querySelector('#subGuide').hidden"); gh = pg.evaluate("!document.querySelector('#subGuideH').hidden")
    gl = pg.evaluate("parseFloat(document.querySelector('#subGuide').style.left)")
    pg.mouse.up(); time.sleep(0.4)
    sb1 = pg.locator("#sub").bounding_box()
    check("v23: in the middle of the picture both pink lines show, the vertical one exactly at the middle", gv and gh and abs(gl - stg["width"] / 2) < 1.5, (gv, gh, gl, stg["width"]))
    check("v23: the caption sits exactly in the middle of the picture", abs(ctr(sb1)[0] - (stg["x"] + stg["width"] / 2)) < 3 and abs(ctr(sb1)[1] - (stg["y"] + stg["height"] / 2)) < 4, (ctr(sb1), stg))
    pg.dblclick("#sub"); time.sleep(0.3)
    pg.click(".tabs button[data-tab=bg]"); time.sleep(0.2)
    # the video hidden, only its sound kept: the picture is the background, the export still has sound
    pg.click("#bgSeg button[data-b=color]"); pg.fill("#bgCol", "#ff0000"); time.sleep(0.4)
    pg.click(".tabs button[data-tab=frame]"); time.sleep(0.2)
    pg.click("#hideCard"); time.sleep(0.6)
    cpx = pg.evaluate("(() => { const c = document.querySelector('#pvc'), d = c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data; return [d[0], d[1], d[2]]; })()")
    check("v22: with the video hidden the picture is the background (red in the middle)", pg.evaluate("__ss.scene.hideVideo") is True and cpx[0] > 200 and cpx[1] < 60 and cpx[2] < 60, cpx)
    check("v22: no handles for a hidden video", pg.locator("#sceneUi .bx.video").count() == 0)
    pg.click("#btnExport"); time.sleep(0.2)
    pg.click("#exWhat [data-v=without]"); pg.evaluate("document.querySelector('#exSize').value = '480'")
    pg.click("#doExport"); pg.wait_for_selector("#exResult:not([hidden])", timeout=120000)
    data = pg.evaluate("fetch(document.querySelector('#exLink').href).then(r=>r.arrayBuffer()).then(b=>Array.from(new Uint8Array(b)))")
    outh = OUT + "/hidden_video.mp4"; open(outh, "wb").write(bytes(data))
    pr = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type", "-of", "json", outh], capture_output=True, text=True)
    kinds = [x.get("codec_type") for x in json.loads(pr.stdout or "{}").get("streams", [])]
    fr = subprocess.run(["ffmpeg", "-v", "error", "-ss", "3", "-i", outh, "-frames:v", "1", "-vf", "crop=2:2:iw/2:ih/2", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
    check("v22: the export of a hidden video has sound, and its picture is the background", "audio" in kinds and "video" in kinds and len(fr) >= 3 and fr[0] > 180 and fr[1] < 80, (kinds, list(fr[:3])))
    pg.click("#exResult [data-close=mdExport]")
    pg.click("#hideCard"); time.sleep(0.4)
    check("v22: unchecking shows the video again", pg.evaluate("__ss.scene.hideVideo") is False and pg.locator("#sceneUi .bx.video").count() == 1)
    check("v21: no page errors in the new editor", not [e for e in pg.errors if not e.startswith("console:")], pg.errors)
    pg.context.close()

    # ---- v25: help cards and tour, limits, several languages, cutting a part out, sound export, saved projects, app questions, batch export
    STATE["asr"] = "ok"
    pg = new_page()
    check("v25: the home screen states the limits (recording, clip, Cloudflare)", pg.locator("#homeLimits .lim").count() == 3, pg.inner_text("#homeLimits"))
    pg.click("#btnHelp"); time.sleep(0.3)
    check("v25: help shows eight picture cards instead of a text wall", pg.locator("#helpGrid .hcard").count() == 8 and pg.locator("#helpText").count() == 0)
    pg.click("#btnTour"); time.sleep(0.5)
    check("v25: the tour points at the drop zone first", pg.locator(".tour-tip").count() == 1 and "Otvori" in pg.inner_text(".tour-tip"), pg.inner_text(".tour-tip") if pg.locator(".tour-tip").count() else "")
    pg.keyboard.press("Escape"); time.sleep(0.2)
    check("v25: Escape ends the tour", pg.locator(".tour-tip, .tour-hole").count() == 0)
    pg.context.close()
    pg = run_clip("")
    check("v25: the language bar shows the language on the video", pg.is_visible("#langBar") and pg.locator("#langChips [data-lang]").count() == 1)
    pg.select_option("#langAdd", "de"); wait_idle(pg); time.sleep(0.3)
    check("v25: a second language is added without replacing the first", pg.locator("#langChips [data-lang]").count() == 2 and all((g.get("x") or {}).get("de") for g in pg.evaluate("__ss.segs")), pg.evaluate("__ss.segs.map(g=>g.x)"))
    first = pg.evaluate("__ss.tgtLang")
    pg.click("#langChips [data-lang=de]"); time.sleep(0.3)
    check("v25: a click on a language puts it on the video, the other is kept", pg.evaluate("__ss.tgtLang") == "de" and all((g.get("x") or {}).get(first) for g in pg.evaluate("__ss.segs")))
    dls = []; pg.on("download", lambda d: dls.append(d.suggested_filename))
    pg.click("#btnExport"); time.sleep(0.2); pg.click("#exWhat [data-v=srt]"); pg.click("#doExport"); time.sleep(1.5)
    pg.click("#mdExport [data-close=mdExport]")
    check("v25: SRT gives one file per language", len(dls) == 2 and any(n.endswith(".de.srt") for n in dls), dls)
    check("v25: after the SRT the language on the video is the same", pg.evaluate("__ss.tgtLang") == "de")
    # cut 3 s out of the middle by dragging over the sound wave (v28: with the scissors on)
    pg.click("#rail [data-tab=lines]"); pg.click("#tlCut")
    wb = pg.locator("#wave").bounding_box(); dur = pg.evaluate("__ss.video.dur"); x = lambda tt: wb["x"] + wb["width"] * tt / dur
    pg.mouse.move(x(4), wb["y"] + wb["height"] / 2); pg.mouse.down(); pg.mouse.move(x(5.5), wb["y"] + wb["height"] / 2, steps=4); pg.mouse.move(x(7), wb["y"] + wb["height"] / 2, steps=4); pg.mouse.up(); time.sleep(0.3)
    check("v25: dragging over the wave selects a part and shows the Cut button", pg.is_visible("#cutGo"), pg.evaluate("__ss.cutSel"))
    pg.click("#cutGo"); time.sleep(0.3)
    cuts = pg.evaluate("__ss.cuts")
    check("v25: the part is cut out (about 3 s)", len(cuts) == 1 and abs((cuts[0][1] - cuts[0][0]) if isinstance(cuts[0], list) else (cuts[0]["b"] - cuts[0]["a"]) - 3) < 0.4, cuts)
    pg.click("#btnExport"); time.sleep(0.2)
    pg.click("#exWhat [data-v=without]"); pg.evaluate("document.querySelector('#exSize').value = '480'")
    pg.click("#doExport"); pg.wait_for_selector("#exResult:not([hidden])", timeout=120000)
    data = pg.evaluate("fetch(document.querySelector('#exLink').href).then(r=>r.arrayBuffer()).then(b=>Array.from(new Uint8Array(b)))")
    outc = OUT + "/cut.mp4"; open(outc, "wb").write(bytes(data))
    pr = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", outc], capture_output=True, text=True)
    tr5 = pg.evaluate("__ss.trim"); want = tr5["b"] - tr5["a"] - 3
    check("v25: the export leaves the cut part out", abs(float(pr.stdout.strip() or 0) - want) < 0.6, (pr.stdout, want))
    pg.click("#exResult [data-close=mdExport]")
    pg.click("#btnExport"); time.sleep(0.2); pg.click("#exWhat [data-v=audio]")
    pg.click("#doExport"); pg.wait_for_selector("#exResult:not([hidden])", timeout=120000)
    nm = pg.get_attribute("#exLink", "download")
    size = pg.evaluate("fetch(document.querySelector('#exLink').href).then(r=>r.blob()).then(b=>b.size)")
    check("v25: sound export gives a sound file", (nm.endswith(".m4a") or nm.endswith(".wav")) and size > 10000, (nm, size))
    pg.click("#exResult [data-close=mdExport]")
    pg.evaluate("location.hash = '#v25home'"); pg.reload(); time.sleep(1.2)
    check("v25: the home screen lists the saved project with a picture", pg.locator("#projGrid .pcard, #projGrid [data-key]").count() >= 1, pg.inner_html("#projGrid")[:300])
    check("v25: no page errors", not [e for e in pg.errors if not e.startswith("console:")], pg.errors)
    pg.context.close()
    # the app's own question window (the tests normally answer it at once)
    pg = new_page("#askreal")
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm"); pg.click("#chWhole"); pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    pg.click("#btnListen"); time.sleep(0.4)
    check("v25: questions open in the app's own window, not the browser's", pg.locator("#askBox .ask").count() == 1)
    pg.keyboard.press("Escape"); time.sleep(0.2)
    check("v25: Escape closes the question as Cancel", pg.locator("#askBox").count() == 0 and pg.is_hidden("#mdBusy"))
    pg.context.close()
    # batch export of two marked suggestions
    pg = new_page()
    pg.evaluate("localStorage.setItem('ss3_cands:test.webm:12', JSON.stringify([{s:0.5,e:5.5,rank:1},{s:5,e:11,rank:2}]))")
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm"); pg.wait_for_selector("#chooseView:not([hidden])")
    pg.set_checked("#chAuto", True); pg.click("#chFind"); pg.wait_for_selector("#clipsView:not([hidden])")
    pg.click("#batchAll")
    check("v25: Mark all marks both suggestions", "2" in pg.inner_text("#batchN") and pg.is_enabled("#batchGo"))
    pg.click("#batchGo"); pg.wait_for_selector("#mdBatch:not([hidden])", timeout=300000)
    names = pg.eval_on_selector_all("#batchList a", "e => e.map(a => a.download)")
    check("v25: batch export makes one video per clip, named by its start", len(names) == 2 and len(set(names)) == 2, names)
    check("v25: no page errors in the batch", not [e for e in pg.errors if not e.startswith("console:")], pg.errors)
    pg.context.close()
    # ---- v26: Back and Home, renaming, clip filters, AI card, engine cards, usage meter, sound rows and panel, crop, caption handles, title animations
    STATE["asr"] = "ok"
    pg = run_clip("")
    pg.go_back(); time.sleep(0.5)
    check("v26: the browser's Back goes to the previous screen, not out of the app", pg.evaluate("__ss.view") == "choose" and "127.0.0.1" in pg.url, pg.evaluate("__ss.view"))
    pg.go_forward(); time.sleep(0.8)
    check("v26: Forward opens the same clip again", pg.evaluate("__ss.view") == "editor" and pg.evaluate("__ss.segs.length") > 0)
    pg.click("#fileName .fn-t"); pg.fill(".fn-in", "Moje predavanje"); pg.keyboard.press("Enter"); time.sleep(0.2)
    check("v26: a click on the file name renames it", "Moje predavanje" in pg.inner_text("#fileName"))
    check("v26: the AI card is visible in Captions", pg.is_visible("#aiCard") and pg.is_visible("#aiFix") and pg.is_visible("#aiChat"))
    check("v26: the usage meter is in the header", pg.is_visible("#usePill"))
    pg.click("#btnSettings"); time.sleep(0.2)
    check("v26: the speech engine is chosen with four cards", pg.locator("#engPick button").count() == 4)
    pg.click("#engPick [data-v=browser]"); time.sleep(0.2)
    pg.click('#setNav [data-sec="asr2"]'); time.sleep(0.2)
    check("v28: the second tab holds the models and keys; the unused engine is dimmed", pg.is_visible("#setModel") and pg.is_visible("#setGroqKey") and "idle" in (pg.get_attribute('.engsub[data-for="groq"]', "class") or ""))
    pg.click("[data-close=mdSettings]")
    pg.click("#rail [data-tab=audio]"); time.sleep(0.2)
    pg.evaluate("(()=>{const e=document.querySelector('#auGain'); e.value='1.5'; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}))})()")
    pg.set_input_files("#auMusicIn", ROOT + "/tests/test.webm"); time.sleep(0.4)
    b = pg.locator(".tlb.aud .hl").bounding_box(); tlb = pg.locator("#tl").bounding_box()
    pg.mouse.move(b["x"] + 2, b["y"] + 5); pg.mouse.down(); pg.mouse.move(b["x"] + tlb["width"] * 0.25, b["y"] + 5, steps=5); pg.mouse.up(); time.sleep(0.3)
    av = pg.evaluate("__ss.av")
    check("v26: the Sound row has its own edges (the sound starts later), the volume and the music are set", av["aud"] and av["aud"][0] > 2 and av["gain"] == 1.5 and av["music"] and pg.evaluate("__ss.trim.a") < 0.1, av)
    pg.click("#rail [data-tab=frame]"); pg.evaluate("document.querySelector('[data-acc=crop]').open = true"); pg.click("#cropPre [data-cp=sq]"); time.sleep(0.2)
    check("v26: the square crop cuts the long side of the picture", pg.evaluate("__ss.scene.crop.t") > 0.1 and pg.evaluate("__ss.scene.crop.l") == 0, pg.evaluate("__ss.scene.crop"))
    pg.click("#rail [data-tab=fx]"); pg.click("#fxVin [data-va=zoom]"); pg.evaluate("(()=>{const e=document.querySelector('#fxGrain'); e.value='0.6'; e.dispatchEvent(new Event('input',{bubbles:true}))})()")
    check("v26: picture in animation and grain are set", pg.evaluate("__ss.scene.fx.vin") == "zoom" and pg.evaluate("__ss.scene.fx.grain") == 0.6)
    pg.click("#btnExport"); time.sleep(0.2); pg.click("#exWhat [data-v=without]"); pg.evaluate("document.querySelector('#exSize').value = '480'")
    pg.click("#doExport"); pg.wait_for_selector("#exResult:not([hidden])", timeout=120000)
    data = pg.evaluate("fetch(document.querySelector('#exLink').href).then(r=>r.arrayBuffer()).then(b=>Array.from(new Uint8Array(b)))")
    out6 = OUT + "/v26.mp4"; open(out6, "wb").write(bytes(data))
    vol = lambda ss: float(re.search(r"mean_volume: (-?[\d.]+)", subprocess.run(["ffmpeg", "-hide_banner", "-ss", ss, "-t", "1", "-i", out6, "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr).group(1))
    v0, v1 = vol("0.5"), vol("6")
    check("v26: before the Sound range only the quiet music is heard, after it the voice is loud", v0 < v1 - 10, (v0, v1))
    pg.click("#exResult [data-close=mdExport]")
    # the caption: a click keeps its frame, a corner makes the letters larger and the middle stays, a side changes the line width
    pg.click("#rail [data-tab=lines]"); pg.click(".tlb.cap >> nth=0"); time.sleep(0.3)
    sb = pg.locator("#sub").bounding_box(); pg.mouse.click(sb["x"] + sb["width"] / 2, sb["y"] + sb["height"] / 2); time.sleep(0.2)
    check("v26: a click on the caption keeps its frame and handles visible", pg.is_visible("#subFx i[data-c=se]"))
    se = pg.locator("#subFx i[data-c=se]").bounding_box(); s0 = pg.evaluate("__ss.style.size")
    pg.mouse.move(se["x"] + 7, se["y"] + 7); pg.mouse.down(); pg.mouse.move(se["x"] + 60, se["y"] + 40, steps=6); pg.mouse.up(); time.sleep(0.3)
    sb2 = pg.locator("#sub").bounding_box()
    check("v26: a corner makes the caption larger and its middle stays", pg.evaluate("__ss.style.size") > s0 + 1 and abs((sb["y"] + sb["height"] / 2) - (sb2["y"] + sb2["height"] / 2)) < 3, (s0, pg.evaluate("__ss.style.size"), sb, sb2))
    # a title with an exit animation
    pg.click("#rail [data-tab=text]"); pg.click("#txAdd") if pg.locator("#txAdd").count() else None; time.sleep(0.3)
    if pg.locator("#txOutT .tile").count():
        pg.click("#txOutT [data-ta=fade]"); time.sleep(0.2)
        check("v26: a title gets an exit animation from the moving tiles", pg.evaluate("__ss.scene.texts.length") >= 1 and pg.evaluate("__ss.scene.texts[0].out") == "fade", pg.evaluate("__ss.scene.texts"))
    check("v26: no page errors", not [e for e in pg.errors if not e.startswith("console:")], pg.errors)
    pg.context.close()
    # the clip suggestions can be filtered
    pg = new_page()
    pg.evaluate("localStorage.setItem('ss3_cands:test.webm:12', JSON.stringify([{s:0.5,e:5.5,rank:1},{s:1,e:11,rank:2}]))")
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm"); pg.wait_for_selector("#chooseView:not([hidden])")
    check("v26: the choice has two clear cards (whole recording, make clips)", pg.locator("#chooseView .chcard").count() == 2)
    pg.set_checked("#chAuto", True); pg.click("#chFind"); pg.wait_for_selector("#clipsView:not([hidden])")
    pg.click("#cfLen [data-l=m]"); time.sleep(0.2)
    check("v26: the length filter (30 to 60 s) hides both short suggestions and says so", pg.locator("#cands .cand").count() == 0 and pg.is_visible("#candEmpty"))
    pg.click("#cfLen [data-l=all]"); time.sleep(0.2)
    check("v26: All lengths shows both again", pg.locator("#cands .cand").count() == 2)
    pg.context.close()
    # ---- v27: no stray Cancel button, one settings size, the same Cloudflare numbers, Back logic, clip place, fades on the timeline, elements, effects, clip choice
    STATE["asr"] = "ok"
    pg = new_page()
    pg.mouse.wheel(0, 3000); time.sleep(0.3)
    check("v27: no Cancel button shows outside the working window", pg.locator("#btnCancel").count() == 1 and not pg.is_visible("#btnCancel"))
    pg.click("#btnSettings"); time.sleep(0.2); h1 = pg.locator("#mdSettings .card").bounding_box()["height"]
    pg.click("#setNav button >> nth=1"); time.sleep(0.2); h2 = pg.locator("#mdSettings .card").bounding_box()["height"]
    check("v27: the settings window keeps its size between sections", abs(h1 - h2) < 2, (h1, h2))
    pg.click("[data-close=mdSettings]")
    pg.evaluate("localStorage.setItem('ss3_cands:test.webm:12', JSON.stringify([{s:5,e:11,rank:1},{s:0.5,e:4.5,rank:2}]))")
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm"); pg.wait_for_selector("#chooseView:not([hidden])")
    pg.set_checked("#chAuto", True); pg.click("#chFind"); pg.wait_for_selector("#clipsView:not([hidden])")
    check("v27: the clips screen explains its three steps", pg.locator("#cvSteps li").count() == 3)
    starts = pg.evaluate("[...document.querySelectorAll('#cands .cand')].map(d => __ss.cands[+d.dataset.i].s)")
    check("v27: suggestions are in time order by default", starts == sorted(starts), starts)
    sb = pg.locator("#cstrip").bounding_box(); full = pg.evaluate("__ss.full.full")
    pg.mouse.click(sb["x"] + sb["width"] * 8 / full, sb["y"] + sb["height"] / 2); time.sleep(0.4)
    check("v27: a click on the strip picks the suggestion at that time", pg.evaluate("__ss.candSel") == 0 and pg.locator("#cands .cand.sel").count() == 1, pg.evaluate("__ss.candSel"))
    pg.click("#cands .cand.sel [data-a=edit]"); pg.wait_for_selector("#editor:not([hidden])", timeout=30000); time.sleep(1)
    check("v27: the clip's place is labelled on the timeline", "Klip" in pg.inner_text("#tfLab"))
    pg.click("#btnBack"); time.sleep(0.6)
    check("v27: the app's Back returns to the clips", pg.evaluate("__ss.view") == "clips")
    pg.go_back(); time.sleep(0.6)
    check("v27: then the browser's Back goes to the choice, not into the editor again", pg.evaluate("__ss.view") == "choose", pg.evaluate("__ss.view"))
    pg.context.close()
    pg = run_clip("")
    tb = pg.inner_text("#usePillT"); hb = pg.inner_text("#homeEng") if pg.locator("#homeEng").count() else ""
    pg.click("#rail [data-tab=lines]"); pg.click("#rows .row >> nth=1"); time.sleep(0.3)
    check("v27: the opened caption is marked on the timeline", pg.locator(".tlb.cap.sel").count() == 1 and pg.locator(".tlb.cap.sel").get_attribute("data-i") == "1")
    pg.click("#rail [data-tab=audio]"); pg.evaluate("(()=>{const e=document.querySelector('#auFin'); e.value='1'; e.dispatchEvent(new Event('input',{bubbles:true}))})()"); time.sleep(0.2)
    fh = pg.locator(".tlb.aud .fh.fin").bounding_box()
    pg.mouse.move(fh["x"] + 6, fh["y"] + 6); pg.mouse.down(); pg.mouse.move(fh["x"] + 50, fh["y"] + 6, steps=4); pg.mouse.up(); time.sleep(0.2)
    check("v27: the fade-in handle on the Sound row makes the fade longer", pg.evaluate("__ss.av.fin") > 1.3, pg.evaluate("__ss.av.fin"))
    check("v27: dragging a handle gives one message, not a pile", pg.locator("#toast .t").count() <= 3)
    pg.click("#tlEye"); time.sleep(0.3)
    check("v27: the eye on the Picture row hides the video, with a badge on the picture", pg.evaluate("__ss.scene.hideVideo") and pg.is_visible("#hiddenBadge"))
    pg.click("#tlEye"); time.sleep(0.2)
    pg.click("#rail [data-tab=elements]"); time.sleep(0.3)
    check("v27: Elements shows ten animated stickers", pg.locator("#elGrid .eltile").count() == 10)
    pg.click("#elGrid [data-st=sub]"); time.sleep(0.3)
    L = pg.evaluate("__ss.scene.texts")
    check("v27: a sticker is added as an element with its own time", len(L) == 1 and L[0]["kind"] == "sticker" and L[0]["st"] == "sub" and L[0]["to"] > L[0]["from"], L)
    pg.click("#rail [data-tab=fx]"); time.sleep(0.2)
    pg.evaluate("(()=>{for (const [id,v] of [['fxGlitch','1'],['fxPunch','1']]){const e=document.querySelector('#'+id); e.value=v; e.dispatchEvent(new Event('input',{bubbles:true}))}})()"); pg.click("#fxBars"); time.sleep(0.2)
    fx = pg.evaluate("__ss.scene.fx")
    check("v27: glitch, sentence zoom and cinema bars are set", fx["glitch"] == 1 and fx["punch"] == 1 and fx["bars"] is True, fx)
    pg.click("#btnExport"); time.sleep(0.2); pg.click("#exWhat [data-v=without]"); pg.evaluate("document.querySelector('#exSize').value = '480'")
    pg.click("#doExport"); pg.wait_for_selector("#exResult:not([hidden])", timeout=120000)
    data = pg.evaluate("fetch(document.querySelector('#exLink').href).then(r=>r.arrayBuffer()).then(b=>Array.from(new Uint8Array(b)))")
    o7 = OUT + "/v27.mp4"; open(o7, "wb").write(bytes(data))
    at = max(0.1, L[0]["from"] - pg.evaluate("__ss.trim.a") + 0.9)      # a moment after the sticker appears, before its click
    png = OUT + "/v27.png"; subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "%.2f" % at, "-i", o7, "-frames:v", "1", png], check=True)
    from PIL import Image
    im = Image.open(png).convert("RGB"); w, h = im.size
    top = [im.getpixel((x, 3)) for x in range(0, w, max(1, w // 20))]
    check("v27: the export has the black cinema bar at the top", all(sum(px) < 40 for px in top), top[:4])
    # the button's red (#ff3b30) is not the pure red of the test picture's colour bars
    reds = sum(1 for x in range(int(w * 0.2), int(w * 0.8)) for y in range(int(h * 0.66), int(h * 0.78)) if (lambda p: p[0] > 215 and 30 < p[1] < 95 and 20 < p[2] < 85)(im.getpixel((x, y))))
    check("v27: the export draws the red subscribe button", reds > 30, reds)
    check("v27: no page errors", not [e for e in pg.errors if not e.startswith("console:")], pg.errors)
    pg.context.close()
    # ---- v28: steps, settings tabs, server projects, Delete, scissors, media in the frame, moved sound, caption exit, effect tiles, app preview, player
    STATE["asr"] = "ok"
    pg = new_page()
    check("v28: Edit and Export are off while nothing is open", pg.is_disabled("#stepEdit") and pg.is_disabled("#stepExport"))
    check("v28: the home screen has the new mark and name", pg.locator(".hero svg").count() == 1 and "Studio" in pg.inner_text(".hero-t"))
    cloud = {}
    def sync_route(route):
        rq = route.request; q = rq.url.split("?p=")[1] if "?p=" in rq.url else None
        if rq.method == "PUT": cloud[q] = rq.post_data; return route.fulfill(status=200, content_type="application/json", body='{"ok":true}')
        if rq.method == "GET" and q: return route.fulfill(status=200, content_type="application/json", body=cloud[q])
        return route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "projects": [{"pid": k, "name": "p", "size": len(v), "updated": 0} for k, v in cloud.items()]}))
    pg.route("**/api/sync**", sync_route)
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm"); pg.wait_for_selector("#chooseView:not([hidden])"); pg.click("#chWhole"); pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg)
    check("v28: Edit and Export can be used once a video is open", pg.is_enabled("#stepEdit"))
    pg.click("#brandHome"); time.sleep(0.5)
    pg.click("#projCloud"); time.sleep(0.5)
    pg.evaluate("document.querySelector('.cloudkeys').open = true")  # v29: the key is under "the same projects on another computer"
    key = pg.inner_text("#cloudKey")
    check("v28: the server window shows a personal key in groups of four", len(key.replace("-", "")) == 32 and key.count("-") == 7, key)
    pg.click("#cloudUpAll")
    try: pg.wait_for_selector("#cloudList .brow", timeout=5000)
    except Exception: pass
    check("v28: all projects go to the server", len(cloud) >= 1 and pg.locator("#cloudList .brow").count() >= 1, (list(cloud)[:2], pg.inner_text("#cloudState")))
    pg.click("[data-close=mdCloud]")
    pg.context.close()
    pg = new_page()
    pg.click("#btnSettings"); time.sleep(0.2)
    check("v28: speech recognition has two tabs in Settings", pg.locator('#setNav [data-sec="asr2"]').count() == 1)
    pg.click("[data-close=mdSettings]"); pg.context.close()
    pg = run_clip("")
    # Delete removes what was picked last
    pg.click("#rail [data-tab=lines]"); n0 = pg.evaluate("__ss.segs.length"); pg.click("#rows .row >> nth=1"); time.sleep(0.2)
    pg.mouse.click(5, 300); pg.keyboard.press("Delete"); time.sleep(0.3)
    check("v28: Delete removes the picked caption", pg.evaluate("__ss.segs.length") == n0 - 1, (n0, pg.evaluate("__ss.segs.length")))
    pg.keyboard.press("Control+z"); time.sleep(0.3)
    # without the scissors a drag on the recording row only moves the playhead
    wb = pg.locator("#wave").bounding_box()
    pg.mouse.move(wb["x"] + wb["width"] * 0.3, wb["y"] + 20); pg.mouse.down(); pg.mouse.move(wb["x"] + wb["width"] * 0.6, wb["y"] + 20, steps=5); pg.mouse.up(); time.sleep(0.2)
    check("v28: a drag on the recording row does not mark a part to remove", not pg.evaluate("__ss.cutSel") and not pg.is_visible("#cutGo"))
    pg.click("#tlCut")
    pg.mouse.move(wb["x"] + wb["width"] * 0.3, wb["y"] + 20); pg.mouse.down(); pg.mouse.move(wb["x"] + wb["width"] * 0.6, wb["y"] + 20, steps=5); pg.mouse.up(); time.sleep(0.2)
    check("v28: with the scissors on, the drag marks a part to remove", pg.is_visible("#cutGo"))
    pg.click("#tlCut"); time.sleep(0.2)
    # a picture in the frame instead of the recording
    from PIL import Image as _I
    imgp = OUT + "/main.png"; _I.new("RGB", (300, 300), (0, 200, 0)).save(imgp)
    pg.click("#rail [data-tab=frame]"); pg.set_input_files("#mainFileIn", imgp); time.sleep(1.0)
    cpx = pg.evaluate("(() => { const c = document.querySelector('#pvc'), d = c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data; return [d[0], d[1], d[2]]; })()")
    check("v28: a picture can take the recording's place in the frame", pg.evaluate("__ss.scene.main.type") == "image" and cpx[1] > 150 and cpx[0] < 80, cpx)
    pg.click('#mainPick [data-main=video]'); time.sleep(0.3)
    check("v28: the recording comes back in the frame", pg.evaluate("__ss.scene.main.type") == "video")
    # the sound moved in time against the picture
    ab = pg.locator(".tlb.aud").bounding_box()
    pg.mouse.move(ab["x"] + ab["width"] / 2, ab["y"] + 12); pg.mouse.down(); pg.mouse.move(ab["x"] + ab["width"] / 2 + 60, ab["y"] + 12, steps=5); pg.mouse.up(); time.sleep(0.3)
    check("v28: dragging the middle of the Sound row moves the sound in time", pg.evaluate("__ss.av.shift") > 0.3, pg.evaluate("__ss.av"))
    pg.dblclick(".tlb.aud"); time.sleep(0.2)
    check("v28: a double click puts the sound back", pg.evaluate("__ss.av.shift") == 0)
    # caption exit, effect tiles, app preview, player
    pg.click("#rail [data-tab=lines]"); pg.click("#capSeg [data-tab=look]"); time.sleep(0.3)
    pg.click("#capOutT [data-co=fade]"); time.sleep(0.2)
    check("v28: captions get an exit animation", pg.evaluate("__ss.style.out") == "fade")
    pg.click("#rail [data-tab=fx]"); time.sleep(0.3)
    check("v28: eight effect tiles with moving previews", pg.locator("#fxTiles .fxt").count() == 8)
    pg.click("#fxTiles [data-fx=vhs]"); time.sleep(0.2)
    check("v28: a click on a tile turns the effect on", pg.evaluate("__ss.scene.fx.vhs") > 0)
    pg.click("#fmtBarSeg button[data-f='9:16']"); time.sleep(0.3)
    pg.check("#safeProtoOn"); time.sleep(0.3)
    check("v28: the app preview shows the usual buttons over the picture", pg.is_visible("#safeProto") and pg.locator("#safeProto text").count() >= 6)
    pg.click("#pFull"); time.sleep(0.6)
    check("v28: full screen works and Esc leaves it", pg.evaluate("!!document.fullscreenElement"))
    pg.evaluate("document.exitFullscreen()"); time.sleep(0.4)
    pg.click("#btnExport"); time.sleep(0.2); pg.click("#exWhat [data-v=without]"); pg.evaluate("document.querySelector('#exSize').value = '480'")
    pg.click("#doExport"); pg.wait_for_selector("#exResult:not([hidden])", timeout=120000); time.sleep(0.5)
    pg.evaluate("document.querySelector('#exPlay').play()"); time.sleep(0.3)
    pg.click("#exResult [data-close=mdExport]"); time.sleep(0.3)
    check("v28: closing the export window stops its video", pg.evaluate("document.querySelector('#exPlay').paused"))
    check("v28: no page errors", not [e for e in pg.errors if not e.startswith("console:")], pg.errors)
    pg.context.close()
    # ---- v29: effects row and lanes on the timeline, Delete on the video, row menus, font picker, one caption's look, chooser, server, player, keys
    pg = new_page()
    pg.set_input_files("#fileIn", ROOT + "/tests/test.webm"); pg.wait_for_selector("#chooseView:not([hidden])")
    check("v29: the chooser says how the captions will be translated", "Google" in pg.inner_text("#chEng") and pg.is_visible("#chTgt"))
    pg.check("#chQuiet"); time.sleep(0.2)
    check("v29: 'do not ask again' folds the questions into one line", pg.is_hidden("#chOpts") and pg.is_visible("#chSum"))
    pg.click("#chSumEdit"); time.sleep(0.2)
    check("v29: Change opens them again", pg.is_visible("#chOpts"))
    pg.click("#chWhole"); pg.wait_for_selector("#editor:not([hidden])", timeout=20000); wait_idle(pg); time.sleep(0.5)
    check("v29: the timeline has rows for captions, titles and effects", all(pg.locator(".tllabels .dl." + c).count() == 1 for c in ["lc", "lt", "lf"]))
    check("v29: the zoom says how much time is shown, not a percent", "%" not in pg.inner_text("#tlZoomV") and " s" in pg.inner_text("#tlZoomV"), pg.inner_text("#tlZoomV"))
    check("v29: the keys are shown as key caps", pg.locator("#keyBar kbd").count() >= 6)
    pg.click("#rail [data-tab=text]"); time.sleep(0.2)
    pg.click("#txAdd"); time.sleep(0.2); pg.click("#txAdd"); time.sleep(0.3)
    tops = pg.evaluate("[...document.querySelectorAll('.tlb.txt')].map(b => b.style.top)")
    check("v29: two titles at the same time go one under the other, both clickable", len(tops) == 2 and tops[0] != tops[1], tops)
    pg.locator(".tlb.txt").nth(1).click(); time.sleep(0.2)
    check("v29: a click on a title in the timeline picks it", pg.evaluate("__ss.lastPick") == "text" and "Naslov" in pg.inner_text("#selChip"))
    pg.click("#rail [data-tab=fx]"); time.sleep(0.3)
    pg.hover("#fxTiles [data-fx=glitch]"); time.sleep(0.3)
    check("v29: hovering an effect shows it for a moment", pg.evaluate("__ss.scene.fx.glitch") > 0)
    pg.mouse.move(5, 5); time.sleep(0.3)
    check("v29: leaving the tile puts it back", pg.evaluate("__ss.scene.fx.glitch") == 0)
    pg.click("#fxTiles [data-fx=shake]"); time.sleep(0.3)
    check("v29: a turned-on effect is a block in the Effects row", pg.locator(".tlb.fx[data-fx=shake]").count() == 1)
    fb = pg.locator(".tlb.fx[data-fx=shake]").bounding_box()
    pg.mouse.move(fb["x"] + fb["width"] - 3, fb["y"] + 10); pg.mouse.down(); pg.mouse.move(fb["x"] + fb["width"] * 0.5, fb["y"] + 10, steps=6); pg.mouse.up(); time.sleep(0.3)
    rng = pg.evaluate("__ss.scene.fx.rng && __ss.scene.fx.rng.shake")
    check("v29: dragging the end of an effect makes it work only for a part", bool(rng) and rng[1] < pg.evaluate("__ss.video.dur") - 1, rng)
    pg.locator(".tlb.fx[data-fx=shake]").click(); time.sleep(0.2); pg.keyboard.press("Delete"); time.sleep(0.3)
    check("v29: Delete removes the picked effect", pg.evaluate("__ss.scene.fx.shake") == 0 and pg.locator(".tlb.fx[data-fx=shake]").count() == 0)
    pg.locator(".tlb.pic").click(button="right"); time.sleep(0.2)
    check("v29: the Video row has its own right-click menu", pg.locator("#ctxMenu button").count() >= 3)
    pg.keyboard.press("Escape")
    pg.click("#rail [data-tab=frame]"); time.sleep(0.3)
    check("v29: the choice of what the frame shows is visible", pg.evaluate("getComputedStyle(document.querySelector('#mainPick .mpc')).color") != pg.evaluate("getComputedStyle(document.querySelector('#mainPick .mpc')).backgroundColor"))
    vb = pg.locator("#sceneUi .bx.video").bounding_box()
    pg.mouse.click(vb["x"] + vb["width"] / 2, vb["y"] + vb["height"] * 0.6); time.sleep(0.2); pg.keyboard.press("Delete"); time.sleep(0.4)
    check("v29: Delete on the video takes it out of the frame and points to what can go instead", pg.evaluate("__ss.scene.hideVideo") is True and pg.evaluate("__ss.tab") == "frame")
    pg.keyboard.press("Control+z"); time.sleep(0.3)
    check("v29: Ctrl+Z brings the video back", pg.evaluate("__ss.scene.hideVideo") is False)
    pg.click("#rail [data-tab=text]"); time.sleep(0.2)
    pg.click("#txAdd"); time.sleep(0.3)
    pg.click("#p-text .fpbtn"); time.sleep(0.3)
    check("v29: the font picker shows the app's fonts in their own letters", pg.locator(".fppop .fpi").count() >= 25)
    pg.locator(".fppop .fpi", has_text="Bebas Neue").click(); time.sleep(0.4)
    check("v29: picking a font sets it", pg.input_value("#txFont") == "Bebas Neue" and pg.evaluate("document.fonts.check('40px \"Bebas Neue\"')"))
    pg.click("#rail [data-tab=lines]"); time.sleep(0.2)
    r0 = row(pg, 0)
    check("v29: a caption says when it appears, when it goes and how long it stays", r0.locator(".rdur").is_visible() and r0.locator("[data-a=split]").is_visible())
    r0.locator(".rown summary").click(); time.sleep(0.2)
    r0.locator("[data-o=textColor]").evaluate("el => { el.value = '#ff0000'; el.dispatchEvent(new Event('change', { bubbles: true })); }"); time.sleep(0.3)
    check("v29: one caption can have its own colour", pg.evaluate("__ss.segs[0].own && __ss.segs[0].own.textColor") == "#ff0000")
    check("v29: the others keep theirs", not pg.evaluate("__ss.segs[1].own"))
    pg.click("#hdrLang [data-ui=en]"); time.sleep(0.3)
    check("v29: the interface language can be changed from the header", pg.inner_text("#rail [data-tab=lines]").strip().lower().startswith("capt"))
    pg.click("#hdrLang [data-ui=bs]"); time.sleep(0.3)
    pg.click("#btnExport"); time.sleep(0.4)
    check("v29: the export window shows which part goes into the file", pg.is_visible("#erBar .er-part") and pg.inner_text("#erText").strip() != "")
    pg.click("#mdExport [data-close=mdExport]"); time.sleep(0.2)
    check("v29: no page errors", not [e for e in pg.errors if not e.startswith("console:")], pg.errors)
    pg.context.close()
    STATE["asr"] = "ok"
    br.close()
print("\nFAILED:" if fails else "\nALL PASSED", fails)
sys.exit(1 if fails else 0)
