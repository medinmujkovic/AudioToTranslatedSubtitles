// titles: animation in and out as moving tiles
// This part of the editor was moved out of app.js; app.js gives it what it needs when the page starts.
export function init(deps) {
  const { $, S, changed, editText, seek, snap, t } = deps;
  /* ---------- titles: animation in and out as moving tiles ---------- */
  const TX_IN = [["none", "an2None"], ["fade", "an2Fade"], ["pop", "an2Pop"], ["bounce", "an2Bounce"], ["zoom", "an2Zoom"], ["slide", "an2Slide"], ["down", "anDown"], ["type", "an2Type"], ["slam", "an2Slam"], ["shake", "an2Shake"], ["rise", "an2Rise"]];
  const TX_OUT = [["none", "an2None"], ["fade", "an2Fade"], ["pop", "an2Pop"], ["zoom", "an2Zoom"], ["slide", "an2Slide"], ["down", "anDown"]];
  function renderTextAnimTiles() {
    const l = S.scene && S.scene.texts.find(x => x.id === S.selText);
    for (const [box, list, key] of [["#txAnimT", TX_IN, "anim"], ["#txOutT", TX_OUT, "out"]]) {
      const el = $(box); if (!el) continue; el.innerHTML = "";
      for (const [id, name] of list) {
        const b = document.createElement("button"); b.className = "tile sm" + (l && (l[key] || "none") === id ? " on" : ""); b.dataset.ta = id; b.dataset.k = key; b.disabled = !l;
        b.innerHTML = '<span class="sw anv anv-' + (id === "down" ? "slide" : id) + (key === "out" ? " rev" : "") + '"><span>Ab</span><span>cd</span></span><span></span>'; b.lastChild.textContent = t(name);
        el.appendChild(b);
      }
    }
  }
  for (const box of ["#txAnimT", "#txOutT"]) $(box).onclick = e => {
    const b = e.target.closest("[data-ta]"); if (!b || !S.selText) return;
    const k = b.dataset.k, v = b.dataset.ta;
    editText(S.selText, l => { l[k] = v; });
    changed(); snap(); renderTextAnimTiles();
    const l = S.scene.texts.find(x => x.id === S.selText);     // show it: jump to where it starts (or a moment before it ends)
    if (l) seek(k === "anim" ? (l.from || 0) : Math.max(l.from || 0, (l.to == null ? S.video.dur : l.to) - 0.6));
  };
  return { TX_IN, TX_OUT, renderTextAnimTiles };
}
