// the Sound panel: volume, fades, evening out, mute, and music under the voice (rules in features/audiofx.js)
// This part of the editor was moved out of app.js; app.js gives it what it needs when the page starts.
export function init(deps) {
  const { $, AF, S, changed, clamp, num, readSound, renderTimeline, snap, t, toast, vid } = deps;
  /* ---------- the Sound panel: volume, fades, evening out, mute, and music under the voice (rules in features/audiofx.js) ---------- */
  const music = { file: null, el: null, url: "" };
  const detached = { el: null, url: "" };
  function previewSound(tm) {
    if (!S.av || !S.trim) return;
    const g = AF.gainAt(tm, S.av, [S.trim.a, S.trim.b]), vol = clamp(g * (S.userVol == null ? 1 : S.userVol), 0, 1);
    const sh = S.av.shift || 0;
    if (sh) {
      if (!detached.el || detached.url !== S.url) { if (detached.el) detached.el.pause(); detached.el = new Audio(S.url); detached.url = S.url; detached.el.preload = "auto"; }
      const d = detached.el, want = S.video.off + tm - sh;
      vid.muted = true; d.volume = vol; d.playbackRate = vid.playbackRate;
      if (vid.paused || want < 0) { if (!d.paused) d.pause(); }
      else { if (Math.abs(d.currentTime - want) > 0.25) d.currentTime = want; if (d.paused) d.play().catch(() => {}); }
    } else {
      if (detached.el && !detached.el.paused) detached.el.pause();
      if (vid.muted && !S.mutedByUser) vid.muted = false;
      vid.volume = vol;                  // the preview cannot go over 100 %; the export can (up to 300 %)
    }
    const m = music.el; if (!m || !S.av.music) return;
    if (vid.paused) { if (!m.paused) m.pause(); return; }
    const want = Math.max(0, tm - S.trim.a) % Math.max(0.1, m.duration || 1e9);
    if (m.paused) { m.currentTime = want; m.play().catch(() => {}); }
    else if (Math.abs(m.currentTime - want) > 0.35) m.currentTime = want;
    const spans = S.segs.map(x => [num(x.s), num(x.e)]);
    m.volume = clamp(S.av.music.gain * AF.duckAt(tm, spans, S.av.music.duck), 0, 1);
  }
  function renderAudioPanel() {
    if (!S.av) return;
    const a = S.av, set = (id, v) => { const el = $("#" + id); if (el && document.activeElement !== el) el.value = v; };
    set("auGain", a.gain); $("#auGainV").textContent = Math.round(a.gain * 100) + "%";
    set("auFin", a.fin); $("#auFinV").textContent = a.fin.toFixed(1) + " s";
    set("auFout", a.fout); $("#auFoutV").textContent = a.fout.toFixed(1) + " s";
    $("#auNorm").checked = a.norm;
    $("#auMute").querySelector("span").textContent = t(a.gain === 0 ? "auUnmute" : "auMute");
    const hasM = !!(a.music && music.file);
    $("#auNoMusic").hidden = hasM; $("#auHasMusic").hidden = !hasM;
    if (hasM) { $("#auMusicName").textContent = a.music.name; set("auMusicGain", a.music.gain); $("#auMusicGainV").textContent = Math.round(a.music.gain * 100) + "%"; $("#auDuck").checked = a.music.duck; }
    renderTimeline();
  }
  const setAv = (k, v, keep) => { S.av = AF.cleanAv({ ...S.av, [k]: v }); renderAudioPanel(); changed(); if (!keep) snap(); };
  $("#auGain").oninput = e => setAv("gain", num(e.target.value), true); $("#auGain").onchange = () => snap();
  $("#auFin").oninput = e => setAv("fin", num(e.target.value), true); $("#auFin").onchange = () => snap();
  $("#auFout").oninput = e => setAv("fout", num(e.target.value), true); $("#auFout").onchange = () => snap();
  $("#auNorm").onchange = e => setAv("norm", e.target.checked);
  $("#auMute").onclick = () => setAv("gain", S.av.gain === 0 ? (S.av.lastGain || 1) : (S.av.lastGain = S.av.gain, 0));
  $("#auReset").onclick = () => { const m = S.av.music; S.av = AF.cleanAv({ music: m }); renderAudioPanel(); changed(); snap(); };
  $("#auAddMusic").onclick = () => $("#auMusicIn").click();
  $("#auMusicIn").onchange = e => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    if (music.url) URL.revokeObjectURL(music.url);
    music.file = f; music.url = URL.createObjectURL(f);
    if (!music.el) { music.el = new Audio(); music.el.loop = true; music.el.preload = "auto"; }
    music.el.src = music.url;
    S.av = AF.cleanAv({ ...S.av, music: { name: f.name, gain: (S.av.music && S.av.music.gain) || 0.25, duck: true } });
    renderAudioPanel(); changed(); snap(); toast(t("auMusicAdded"), 4000);
  };
  $("#auMusicDel").onclick = () => { if (music.el) music.el.pause(); music.file = null; S.av = AF.cleanAv({ ...S.av, music: null }); renderAudioPanel(); changed(); snap(); };
  $("#auMusicGain").oninput = e => { S.av = AF.cleanAv({ ...S.av, music: { ...S.av.music, gain: num(e.target.value) } }); renderAudioPanel(); changed(); };
  $("#auMusicGain").onchange = () => snap();
  $("#auDuck").onchange = e => { S.av = AF.cleanAv({ ...S.av, music: { ...S.av.music, duck: e.target.checked } }); renderAudioPanel(); changed(); snap(); };
  // the export: the clip's sound gets its settings and the music; timeOf maps an output sample to the window time (cut parts are left out)
  async function finishSound(snd, PIECES, sr, len) {
    const av = S.av; if (!av || (AF.isPlainAv(av) && !av.music)) return snd;
    const n = Math.round(len * sr);
    if (!snd) snd = { l: new Float32Array(n), r: new Float32Array(n), n, sr };
    const off = S.video.off, starts = []; { let o = 0; for (const [a, b] of PIECES) { starts.push(o); o += Math.round((b - a) * sr); } }
    let k = 0;
    const timeOf = i => { while (k < starts.length - 1 && i >= starts[k + 1]) k++; while (k > 0 && i < starts[k]) k--; return PIECES[k][0] + (i - starts[k]) / sr - off; };
    let mus = null;
    if (av.music && music.file) {
      try { const r = await readSound(music.file, { from: 0, to: len + 1, rate: sr }); if (r) mus = { l: r.chans[0], r: r.chans[1], n: r.n }; } catch (e) {}
    }
    AF.processSound(snd.l, snd.r, sr, timeOf, av, [S.trim.a, S.trim.b], mus, S.segs.map(x => [num(x.s), num(x.e)]));
    return snd;
  }
  return { detached, finishSound, music, previewSound, renderAudioPanel, setAv };
}
