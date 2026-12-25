// The app's own small player for the other videos of the page (clip preview, finished export, test clip): the same look as the
// editor's player instead of the browser's plain controls. With a range set, the time and the bar count inside the clip only.
export function makePlayer(video, { icon, fmt, t }) {
  if (!video || video.dataset.mp) return null;
  video.dataset.mp = "1"; video.controls = false;
  const wrap = document.createElement("div"); wrap.className = "mplayer";
  video.parentNode.insertBefore(wrap, video); wrap.appendChild(video);
  const bar = document.createElement("div"); bar.className = "mp-bar";
  bar.innerHTML = '<button class="mp-b mp-play"></button><span class="mp-time"></span><div class="mp-scrub"><i class="mp-fill"></i><i class="mp-knob"></i></div>' +
    '<button class="mp-b mp-mute"></button><input class="mp-vol" type="range" min="0" max="1" step="0.05" data-nf="0"><button class="mp-b mp-full"></button>';
  wrap.appendChild(bar);
  const $ = s => bar.querySelector(s), play = $(".mp-play"), mute = $(".mp-mute"), vol = $(".mp-vol"), full = $(".mp-full"), scrub = $(".mp-scrub");
  play.title = t("pPlay"); mute.title = t("pMute"); full.title = t("pFull"); vol.setAttribute("aria-label", t("pVol"));
  let range = null;
  const span = () => range ? range : [0, isFinite(video.duration) ? video.duration : 0];
  function paint() {
    const [a, b] = span(), cur = Math.min(Math.max(video.currentTime - a, 0), Math.max(0, b - a)), f = b > a ? cur / (b - a) : 0;
    $(".mp-time").textContent = fmt(cur) + " / " + fmt(Math.max(0, b - a));
    $(".mp-fill").style.width = (f * 100) + "%"; $(".mp-knob").style.left = (f * 100) + "%";
    play.innerHTML = icon(video.paused ? "play" : "pause", 16);
    mute.innerHTML = icon(video.muted || video.volume === 0 ? "eyeoff" : "music", 15);
    vol.value = video.muted ? 0 : video.volume;
    wrap.classList.toggle("paused", video.paused);
  }
  const toggle = () => { if (video.paused) { const [a, b] = span(); if (range && (video.currentTime < a || video.currentTime >= b - 0.05)) video.currentTime = a; video.play().catch(() => {}); } else video.pause(); };
  play.onclick = toggle; video.addEventListener("click", toggle);
  mute.onclick = () => { video.muted = !video.muted; paint(); };
  vol.oninput = () => { video.volume = +vol.value; video.muted = +vol.value === 0; paint(); };
  full.onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else (wrap.requestFullscreen ? wrap.requestFullscreen() : Promise.reject()).catch(() => {}); };
  const at = ev => { const r = scrub.getBoundingClientRect(), [a, b] = span(); return a + Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * (b - a); };
  scrub.addEventListener("pointerdown", e => {
    video.currentTime = at(e); paint();
    const mv = ev => { video.currentTime = at(ev); paint(); }, up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  });
  for (const ev of ["timeupdate", "play", "pause", "loadedmetadata", "volumechange", "seeked"]) video.addEventListener(ev, paint);
  // the range ends the playing at its end, like the clip will
  video.addEventListener("timeupdate", () => { if (range && !video.paused && video.currentTime >= range[1]) { video.pause(); video.currentTime = range[1]; } });
  // the player hides and shows with its video
  new MutationObserver(() => { wrap.hidden = video.hidden; }).observe(video, { attributes: true, attributeFilter: ["hidden"] });
  wrap.hidden = video.hidden;
  paint();
  return { setRange(a, b) { range = a == null ? null : [a, b]; paint(); }, paint, wrap };
}
