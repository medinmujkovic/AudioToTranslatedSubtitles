// Colour fields: a small swatch (the browser's picker) with a row of ready colours next to it, instead of a wide coloured bar.
const READY = ["#ffffff", "#000000", "#facc15", "#ef4444", "#3b82f6", "#22c55e", "#ec4899", "#f97316"];
export function enhanceColors(root = document) {
  root.querySelectorAll('input[type="color"]:not([data-cf])').forEach(inp => {
    inp.dataset.cf = "1";
    const row = document.createElement("div"); row.className = "cfrow";
    inp.replaceWith(row); row.appendChild(inp);
    for (const c of READY) {
      const b = document.createElement("button"); b.type = "button"; b.className = "cfs"; b.style.background = c; b.dataset.c = c; b.title = c; b.setAttribute("aria-label", c);
      b.onclick = () => { inp.value = c; inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true })); mark(); };
      row.appendChild(b);
    }
    const mark = () => row.querySelectorAll(".cfs").forEach(b => b.classList.toggle("on", b.dataset.c === inp.value.toLowerCase()));
    inp.addEventListener("input", mark); inp.addEventListener("change", mark);
    // the value is often set from code: look again when the field is shown or changed
    new MutationObserver(mark).observe(inp, { attributes: true }); setInterval(() => { if (row.isConnected && row.offsetParent) mark(); }, 1500);
    mark();
  });
}
