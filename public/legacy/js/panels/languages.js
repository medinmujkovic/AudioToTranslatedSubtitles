// several languages: the captions on the video are in one of them, the others wait in g.x[lang]
// This part of the editor was moved out of app.js; app.js gives it what it needs when the page starts.
export function init(deps) {
  const { $, C, S, SET, changed, langName, renderRows, reportError, runJob, snap, srcCode, t, toast, translateAll } = deps;
  /* ---------- several languages: the captions on the video are in one of them, the others wait in g.x[lang] ----------
     A language chip shows its captions on the video; "+" translates all captions into one more language. The SRT export gives one file per language. */
  const capLangs = () => { const set = new Set([S.tgtLang || SET.tgt]); for (const g of S.segs) for (const k of Object.keys(g.x || {})) set.add(k); return [...set].filter(Boolean); };
  function renderLangBar() {
    const bar = $("#langBar"); if (!bar) return;
    const has = S.segs.some(g => (g.tr || "").trim()); bar.hidden = !S.video || !has;
    if (bar.hidden) return;
    const box = $("#langChips"); box.innerHTML = "";
    for (const L of capLangs()) {
      const b = document.createElement("button"); b.className = "chip lang" + (L === S.tgtLang ? " on" : ""); b.dataset.lang = L; b.textContent = langName(L);
      if (L !== S.tgtLang) { const x = document.createElement("i"); x.className = "lx"; x.dataset.drop = L; x.textContent = "\u00d7"; x.title = t("langDrop"); b.appendChild(x); }
      box.appendChild(b);
    }
    const sel = $("#langAdd"), have = new Set(capLangs());
    sel.innerHTML = "";
    const o0 = document.createElement("option"); o0.value = ""; o0.textContent = t("langAddPh"); sel.appendChild(o0);
    for (const [c] of C.LANGS) if (!have.has(c) && c !== srcCode()) { const o = document.createElement("option"); o.value = c; o.textContent = langName(c); sel.appendChild(o); }
  }
  function showLang(L) {
    if (!L || L === S.tgtLang) return;
    for (const g of S.segs) { g.x = g.x || {}; if (S.tgtLang) g.x[S.tgtLang] = g.tr || ""; g.tr = g.x[L] || ""; delete g.x[L]; if (!Object.keys(g.x).length) delete g.x; }
    S.tgtLang = L; renderRows(); changed(); snap(); renderLangBar();
  }
  $("#langChips").onclick = e => {
    const x = e.target.closest("[data-drop]");
    if (x) { e.stopPropagation(); const L = x.dataset.drop; S.segs.forEach(g => { if (g.x) { delete g.x[L]; if (!Object.keys(g.x).length) delete g.x; } }); changed(); snap(); renderLangBar(); return; }
    const b = e.target.closest("[data-lang]"); if (b) showLang(b.dataset.lang);
  };
  $("#langAdd").onchange = async e => {
    const L = e.target.value; e.target.value = ""; if (!L || !S.segs.length) return;
    const notes = [], copy = S.segs.map(g => ({ s: g.s, e: g.e, src: g.src, tr: "" }));
    try {
      await runJob(t("langAdding", langName(L)), upd => translateAll(upd, 0.02, 0.98, notes, copy, L));
      S.segs.forEach((g, i) => { g.x = g.x || {}; g.x[L] = copy[i].tr || ""; });
      changed(); snap(); renderLangBar(); toast(t("langAdded", langName(L)), 5000);
    } catch (err) { reportError(err); }
  };
  return { capLangs, renderLangBar, showLang };
}
