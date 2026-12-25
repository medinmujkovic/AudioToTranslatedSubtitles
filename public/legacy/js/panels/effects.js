// effects of the picture: in and out animations, vignette, grain, shake
// This part of the editor was moved out of app.js; app.js gives it what it needs when the page starts.
export function init(deps) {
  const { $, $$, S, Sc, num, previewFx, seek, setFx, snap, t, toast } = deps;
  /* ---------- effects of the picture: in and out animations, vignette, grain, shake ---------- */
  const VID_NAMES = { none: "vaNone", fade: "vaFade", zoom: "vaZoom", slide: "vaSlide", pop: "vaPop", blur: "vaBlur" };
  function renderVidFx() {
    const fx = (S.scene && S.scene.fx) || Sc.cleanFx(null);
    for (const [box, key] of [["#fxVin", "vin"], ["#fxVout", "vout"]]) {
      const el = $(box); el.innerHTML = "";
      for (const id of Sc.VID_ANIMS) {
        const b = document.createElement("button"); b.className = "tile" + (fx[key] === id ? " on" : ""); b.dataset.va = id; b.dataset.k = key;
        b.innerHTML = '<span class="sw vanv vanv-' + id + (key === "vout" ? " rev" : "") + '"><i></i></span><span></span>'; b.lastChild.textContent = t(VID_NAMES[id]);
        el.appendChild(b);
      }
    }
    const set = (id, v, txt) => { const el = $("#" + id); if (document.activeElement !== el) el.value = v; $("#" + id + "V").textContent = txt; };
    set("fxVdur", fx.vdur, fx.vdur.toFixed(1) + " s"); $("#fxVdur").disabled = fx.vin === "none" && fx.vout === "none";
    set("fxVig", fx.vignette, Math.round(fx.vignette * 100) + "%"); set("fxGrain", fx.grain, Math.round(fx.grain * 100) + "%"); set("fxShake", fx.shake, Math.round(fx.shake * 100) + "%");
    for (const [id, k] of [["fxGlitch", "glitch"], ["fxVhs", "vhs"], ["fxLeak", "leak"], ["fxPunch", "punch"]]) set(id, fx[k], Math.round(fx[k] * 100) + "%");
    $("#fxBars").checked = !!fx.bars; renderFxTiles();
  }
  for (const box of ["#fxVin", "#fxVout"]) $(box).onclick = e => { const b = e.target.closest("[data-va]"); if (!b) return; setFx(b.dataset.k, b.dataset.va); renderVidFx(); snap(); seek(b.dataset.k === "vin" ? S.trim.a : Math.max(S.trim.a, S.trim.b - 1.2)); };
  // the effects as moving tiles: each shows the effect on a sample picture; a click turns it on (or off), the slider below sets how strong
  const FX_TILES = [["punch", "fxPunch"], ["glitch", "fxGlitch"], ["vhs", "fxVhs"], ["leak", "fxLeak"], ["bars", "fxBars"], ["vignette", "fxVig"], ["grain", "fxGrain"], ["shake", "fxShake"]];
  let fxAnim = 0;
  function renderFxTiles() {
    const box = $("#fxTiles"); if (!box) return;
    const fx = (S.scene && S.scene.fx) || Sc.cleanFx(null);
    if (!box.children.length) for (const [k, name] of FX_TILES) {
      const b = document.createElement("button"); b.className = "tile fxt"; b.dataset.fx = k;
      const cv = document.createElement("canvas"); cv.width = 120; cv.height = 68; cv.className = "sw";
      const nm = document.createElement("span"); nm.textContent = t(name).split(" (")[0];
      b.append(cv, nm); box.appendChild(b);
    }
    $$("#fxTiles .fxt").forEach(b => { const v = fx[b.dataset.fx]; b.classList.toggle("on", b.dataset.fx === "bars" ? !!v : v > 0); });
    if (!fxAnim) fxAnim = requestAnimationFrame(tickFxTiles);
  }
  function tickFxTiles(now) {
    fxAnim = 0;
    if (S.tab !== "fx" || S.view !== "editor") return;
    for (const b of $$("#fxTiles .fxt")) {
      const k = b.dataset.fx, cv = b.querySelector("canvas"), one = Sc.cleanFx({ [k]: k === "bars" ? true : 0.9 });
      previewFx(cv.getContext("2d"), cv.width, cv.height, one, now / 1000 + k.length);
    }
    setTimeout(() => { if (!fxAnim) fxAnim = requestAnimationFrame(tickFxTiles); }, 66);   // about 15 pictures a second is enough for a tile
  }
  $("#fxTiles").onclick = e => {
    const b = e.target.closest("[data-fx]"); if (!b) return;
    const k = b.dataset.fx, fx = S.scene.fx || {}, on = k === "bars" ? !fx.bars : !(fx[k] > 0);
    setFx(k, k === "bars" ? on : (on ? 0.7 : 0)); renderVidFx(); renderFxTiles(); snap();
    toast(t(on ? "fxOn" : "fxOff", t(FX_TILES.find(x => x[0] === k)[1]).split(" (")[0]), 2500, "fx");
  };
  $("#fxBars").onchange = e => { setFx("bars", e.target.checked); renderVidFx(); snap(); };
  for (const [id, k] of [["fxVdur", "vdur"], ["fxVig", "vignette"], ["fxGrain", "grain"], ["fxShake", "shake"], ["fxGlitch", "glitch"], ["fxVhs", "vhs"], ["fxLeak", "leak"], ["fxPunch", "punch"]]) {
    $("#" + id).oninput = e => { setFx(k, num(e.target.value)); renderVidFx(); };
    $("#" + id).onchange = () => snap();
  }
  return { FX_TILES, VID_NAMES, fxAnim, renderFxTiles, renderVidFx, tickFxTiles };
}
