/* Short guided tour: a spotlight on one part of the screen at a time, with a small bubble next to it.
   tour(steps, labels) -> Promise that resolves when the tour ends.
   A step is { el: "#selector" or a function returning an element, title, text, before?: () => void }.
   Steps whose element is missing or hidden are skipped, so one list fits every screen. */

const visible = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";

export function tour(steps, labels) {
  return new Promise(done => {
    const shade = document.createElement("div"); shade.className = "tour-shade";
    const hole = document.createElement("div"); hole.className = "tour-hole";
    const tip = document.createElement("div"); tip.className = "tour-tip"; tip.setAttribute("role", "dialog");
    document.body.append(shade, hole, tip);
    let i = -1, dir = 1;
    const end = () => { shade.remove(); hole.remove(); tip.remove(); removeEventListener("keydown", key, true); removeEventListener("resize", place); done(); };
    const key = e => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(); }
      else if (e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); go(1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); go(-1); }
    };
    addEventListener("keydown", key, true);
    function target(s) { try { s.before && s.before(); } catch { } const el = typeof s.el === "function" ? s.el() : document.querySelector(s.el); return visible(el) ? el : null; }
    function place() {
      const s = steps[i], el = s && target(s); if (!el) return;
      const r = el.getBoundingClientRect(), pad = 6;
      Object.assign(hole.style, { left: r.left - pad + "px", top: r.top - pad + "px", width: r.width + pad * 2 + "px", height: r.height + pad * 2 + "px" });
      const W = tip.offsetWidth, H = tip.offsetHeight, vw = innerWidth, vh = innerHeight;
      // put the bubble where there is most room: below, above, right, left
      let x, y;
      if (r.bottom + H + 16 < vh) { y = r.bottom + 14; x = r.left + r.width / 2 - W / 2; }
      else if (r.top - H - 16 > 0) { y = r.top - H - 14; x = r.left + r.width / 2 - W / 2; }
      else if (r.right + W + 16 < vw) { x = r.right + 14; y = r.top + r.height / 2 - H / 2; }
      else { x = r.left - W - 14; y = r.top + r.height / 2 - H / 2; }
      tip.style.left = Math.max(10, Math.min(vw - W - 10, x)) + "px";
      tip.style.top = Math.max(10, Math.min(vh - H - 10, y)) + "px";
    }
    addEventListener("resize", place);
    function go(d) {
      dir = d;
      for (let n = i + d; n >= 0 && n < steps.length; n += d) {
        if (!target(steps[n])) continue;
        i = n; draw(); return;
      }
      if (d > 0) end();
    }
    function draw() {
      const s = steps[i], count = steps.filter(x => target(x)).length;
      let pos = 0; for (let n = 0; n <= i; n++) if (target(steps[n])) pos++;
      tip.innerHTML = "";
      const h = document.createElement("b"); h.textContent = s.title;
      const p = document.createElement("p"); p.textContent = s.text;
      const row = document.createElement("div"); row.className = "tour-row";
      const dots = document.createElement("span"); dots.className = "tour-n"; dots.textContent = pos + " / " + count;
      const skip = document.createElement("button"); skip.className = "btn ghost sm"; skip.textContent = labels.skip; skip.onclick = end;
      const back = document.createElement("button"); back.className = "btn sm"; back.textContent = labels.back; back.disabled = pos <= 1; back.onclick = () => go(-1);
      const next = document.createElement("button"); next.className = "btn primary sm"; next.textContent = pos >= count ? labels.done : labels.next; next.onclick = () => go(1);
      row.append(dots, skip, back, next); tip.append(h, p, row);
      place(); next.focus();
    }
    go(1);
    if (i < 0) end();
  });
}
