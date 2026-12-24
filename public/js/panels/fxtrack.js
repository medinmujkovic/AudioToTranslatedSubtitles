// The Effects row of the timeline: every effect that is on is a block. Drag it or its edges to choose when it works,
// click it to open its settings, right-click for more. The in and out animations and the slow camera move are shown
// as blocks too, but their length is set in the Effects panel.
export function init(deps) {
  const { $, S, Sc, t, num, clamp, setScene, snap, seek, switchTab, renderTimeline, trackPointer, FLT_NAMES, effects } = deps;
  const range = () => [S.trim ? S.trim.a : 0, S.trim ? S.trim.b : S.video.dur];
  // the blocks of the row, in the order the panel shows the effects
  function spans() {
    if (!S.video || !S.scene) return [];
    const fx = S.scene.fx || Sc.cleanFx(null), [a, b] = range(), D = S.video.dur, out = [];
    if (fx.vin && fx.vin !== "none") out.push({ k: "vin", s: a, e: Math.min(b, a + fx.vdur), fixed: true });
    if (fx.vout && fx.vout !== "none") out.push({ k: "vout", s: Math.max(a, b - fx.vdur), e: b, fixed: true });
    if (fx.kb && fx.kb !== "none") out.push({ k: "kb", s: a, e: b, fixed: true });
    for (const k of Sc.activeFx(fx)) {
      const r = fx.rng && fx.rng[k];
      out.push({ k, s: r ? Math.min(r[0], D) : a, e: r ? Math.min(r[1], D) : b, own: !!r });
    }
    return out;
  }
  function name(k) {
    const fx = S.scene.fx || {};
    if (k === "vin") return t("fxInL", t(effects.VID_NAMES[fx.vin] || "vaNone"));
    if (k === "vout") return t("fxOutL", t(effects.VID_NAMES[fx.vout] || "vaNone"));
    if (k === "kb") return t("fxKbL");
    if (k === "filter") return t("fxFilterL", t(FLT_NAMES[fx.filter] || "fltNone"));
    const tile = effects.FX_TILES.find(x => x[0] === k);
    return tile ? t(tile[1]).split(" (")[0] : k;
  }
  // set the effect's time range; null gives it the whole clip again
  function setRange(k, r) {
    const fx = S.scene.fx || {}, rng = { ...(fx.rng || {}) };
    if (r) rng[k] = r; else delete rng[k];
    setScene({ ...S.scene, fx: { ...fx, rng } }, false); renderTimeline();
  }
  function remove(k) {
    const fx = { ...(S.scene.fx || {}) }, rng = { ...(fx.rng || {}) };
    if (k === "vin" || k === "vout" || k === "kb" || k === "filter") fx[k] = "none";
    else if (k === "bars") fx.bars = false; else fx[k] = 0;
    delete rng[k]; fx.rng = rng;
    if (S.selFx === k) S.selFx = null;
    setScene({ ...S.scene, fx }, false); effects.renderVidFx(); renderTimeline(); snap();
    deps.toast(t("fxRemoved", name(k) || k), 3000, "fx");
  }
  // open the Effects panel at the settings of this effect
  function open(k) {
    S.selFx = k; switchTab("fx");
    const id = { vin: "fxVin", vout: "fxVout", kb: "fxKb", filter: "fxFilters" }[k] || "fxTiles";
    const el = $("#" + id); if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); }
    renderTimeline();
  }
  function drag(e, blk) {
    const k = blk.dataset.fx; if (!k || !S.scene) return false;
    S.selFx = k;
    const sp = spans().find(x => x.k === k); if (!sp) return false;
    const D = S.video.dur, h = e.target.dataset && e.target.dataset.h, r0 = $("#tl").getBoundingClientRect(), x0 = e.clientX, s0 = sp.s, e0 = sp.e;
    let moved = false;
    const move = ev => {
      if (sp.fixed) return;
      if (!moved && Math.abs(ev.clientX - x0) < 4) return;
      moved = true;
      const dt = (ev.clientX - x0) / r0.width * D, MIN = 0.3;
      let a = s0, b = e0;
      if (h === "s") a = clamp(s0 + dt, 0, e0 - MIN);
      else if (h === "e") b = clamp(e0 + dt, s0 + MIN, D);
      else { const len = e0 - s0; a = clamp(s0 + dt, 0, D - len); b = a + len; }
      a = Math.round(a * 10) / 10; b = Math.round(b * 10) / 10;
      setRange(k, [a, b]); seek(h === "e" ? b : a);
    };
    trackPointer(move, () => { if (moved) snap(); else open(k); });
    return true;
  }
  const items = k => [
    { ic: "edit", label: "cmFxEdit", run: () => open(k) },
    ...(["vin", "vout", "kb"].includes(k) ? [] : [
      { ic: "film", label: "cmFxHere", run: () => { const D = S.video.dur, a = clamp(num(deps.ct()), 0, D - 0.3); setRange(k, [Math.round(a * 10) / 10, Math.round(Math.min(D, a + 3) * 10) / 10]); snap(); } },
      { ic: "expand", label: "cmFxWhole", run: () => { setRange(k, null); snap(); } },
    ]),
    "-",
    { ic: "trash", label: "cmDel", k: "Del", bad: true, run: () => remove(k) },
  ];
  return { spans, name, setRange, remove, open, drag, items };
}
