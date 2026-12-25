// crop: the edges of the recording cut away (Video panel)
// This part of the editor was moved out of app.js; app.js gives it what it needs when the page starts.
export function init(deps) {
  const { $, S, num, setScene, snap, t } = deps;
  /* ---------- crop: the edges of the recording cut away (Video panel) ---------- */
  const CROP_PRE = { none: { l: 0, t: 0, r: 0, b: 0 }, edge: { l: 0.04, t: 0.04, r: 0.04, b: 0.04 } };
  function cropPreset(id) {
    const w = S.video.w || 16, h = S.video.h || 9, ar = w / h;
    const centre = target => { if (ar > target) { const k = (1 - target / ar) / 2; return { l: k, r: k, t: 0, b: 0 }; } const k = (1 - ar / target) / 2; return { l: 0, r: 0, t: k, b: k }; };
    if (id === "sq") return centre(1); if (id === "43") return centre(4 / 3); if (id === "916") return centre(9 / 16);
    return CROP_PRE[id] || CROP_PRE.none;
  }
  function renderCropPanel() {
    if (!S.scene) return;
    const c = S.scene.crop || { l: 0, t: 0, r: 0, b: 0 };
    for (const [id, k] of [["cpL", "l"], ["cpR", "r"], ["cpT", "t"], ["cpB", "b"]]) { const el = $("#" + id); if (document.activeElement !== el) el.value = Math.round(c[k] * 100); $("#" + id + "V").textContent = Math.round(c[k] * 100) + "%"; }
    const any = c.l || c.t || c.r || c.b; $("#accCropV").textContent = any ? t("cpOn") : "";
  }
  const setCrop = (c, keep) => {
    // after a crop the box is fitted again to the new shape of the picture, so nothing is stretched or lost
    const next = { ...S.scene, crop: c }; setScene(next, false);
    renderCropPanel(); if (!keep) snap();
  };
  for (const [id, k] of [["cpL", "l"], ["cpR", "r"], ["cpT", "t"], ["cpB", "b"]]) {
    $("#" + id).oninput = e => setCrop({ ...(S.scene.crop || {}), [k]: num(e.target.value) / 100 }, true);
    $("#" + id).onchange = () => snap();
  }
  $("#cropPre").onclick = e => { const b = e.target.closest("[data-cp]"); if (b) setCrop(cropPreset(b.dataset.cp)); };
  return { CROP_PRE, cropPreset, renderCropPanel, setCrop };
}
