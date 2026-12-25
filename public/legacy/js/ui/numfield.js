// A number field instead of a slider: [−] value [+]. The value can also be dragged left and right with the mouse,
// changed with the wheel or the arrow keys, or typed after a double-click. The original <input type="range"> stays in the page
// (hidden) and keeps its id, value and events, so the rest of the app does not change.
const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");

export function enhanceRanges(root = document) {
  root.querySelectorAll('input[type="range"]:not([data-nf])').forEach(enhance);
}

function enhance(r) {
  r.dataset.nf = "1"; r.classList.add("nf-src");
  const box = document.createElement("div"); box.className = "nf"; box.dataset.for = r.id;
  const minus = document.createElement("button"); minus.type = "button"; minus.className = "nfb"; minus.textContent = "−"; minus.setAttribute("aria-label", "−");
  const plus = document.createElement("button"); plus.type = "button"; plus.className = "nfb"; plus.textContent = "+"; plus.setAttribute("aria-label", "+");
  const val = document.createElement("span"); val.className = "nfv"; val.tabIndex = 0; val.setAttribute("role", "spinbutton");
  const fill = document.createElement("i"); fill.className = "nff"; val.appendChild(fill);
  const txt = document.createElement("b"); val.appendChild(txt);
  box.append(minus, val, plus); r.after(box);
  const label = r.closest(".grp") && r.closest(".grp").querySelector("label"); if (label && label.id === "") { const id = r.id + "Lbl"; label.id = id; val.setAttribute("aria-labelledby", id); }
  const lo = () => +r.min || 0, hi = () => (r.max === "" ? 100 : +r.max), st = () => (r.step === "any" || !+r.step ? (hi() - lo()) / 100 : +r.step);
  // a click moves by about a twentieth of the range (rounded to the step), so few clicks are needed
  const inc = () => { const s = st(), want = (hi() - lo()) / 20; return Math.max(s, Math.round(want / s) * s); };
  const dec = n => { const s = String(st()); return s.includes(".") ? s.split(".")[1].length : 0; };
  const shown = () => { const v = document.getElementById(r.id + "V"); return v && v.textContent.trim() ? v.textContent.trim() : (+desc.get.call(r)).toFixed(dec()); };
  const paint = () => {
    const v = +desc.get.call(r), f = hi() > lo() ? (v - lo()) / (hi() - lo()) : 0;
    fill.style.width = Math.max(0, Math.min(1, f)) * 100 + "%"; txt.textContent = shown();
    val.setAttribute("aria-valuenow", String(v)); val.setAttribute("aria-valuemin", String(lo())); val.setAttribute("aria-valuemax", String(hi()));
    box.classList.toggle("off", r.disabled); minus.disabled = plus.disabled = r.disabled;
  };
  // the app sets .value directly in many places: the field follows
  Object.defineProperty(r, "value", { configurable: true, get() { return desc.get.call(r); }, set(v) { desc.set.call(r, v); requestAnimationFrame(paint); } });
  new MutationObserver(() => requestAnimationFrame(paint)).observe(r, { attributes: true, attributeFilter: ["disabled", "min", "max"] });
  const set = (v, ev = "input") => {
    if (r.disabled) return;
    const s = st(); v = Math.max(lo(), Math.min(hi(), Math.round((v - lo()) / s) * s + lo()));
    desc.set.call(r, String(+v.toFixed(6))); r.dispatchEvent(new Event(ev, { bubbles: true }));
    requestAnimationFrame(paint);
  };
  const cur = () => +desc.get.call(r);
  let rep = null;
  const hold = d => { set(cur() + d * inc()); let n = 0; rep = setInterval(() => { if (++n > 3) set(cur() + d * inc()); }, 90); };
  const stop = () => { if (rep) { clearInterval(rep); rep = null; r.dispatchEvent(new Event("change", { bubbles: true })); } };
  minus.addEventListener("pointerdown", e => { e.preventDefault(); hold(-1); }); plus.addEventListener("pointerdown", e => { e.preventDefault(); hold(1); });
  for (const b of [minus, plus]) { b.addEventListener("pointerup", stop); b.addEventListener("pointerleave", stop); }
  minus.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); set(cur() - inc(), "change"); } });
  plus.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); set(cur() + inc(), "change"); } });
  // drag the value sideways: the whole range across about 240 px
  val.addEventListener("pointerdown", e => {
    if (r.disabled || e.button !== 0) return;
    e.preventDefault(); val.setPointerCapture(e.pointerId); val.classList.add("drag");
    const x0 = e.clientX, v0 = cur(), k = (hi() - lo()) / 240;
    const mv = ev => set(v0 + (ev.clientX - x0) * k);
    const up = () => { val.removeEventListener("pointermove", mv); val.removeEventListener("pointerup", up); val.classList.remove("drag"); r.dispatchEvent(new Event("change", { bubbles: true })); };
    val.addEventListener("pointermove", mv); val.addEventListener("pointerup", up);
  });
  val.addEventListener("keydown", e => {
    if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); set(cur() + inc(), "change"); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); set(cur() - inc(), "change"); }
  });
  val.addEventListener("dblclick", () => {
    const inp = document.createElement("input"); inp.type = "number"; inp.className = "nfin"; inp.value = String(cur()); inp.step = "any";
    val.replaceWith(inp); inp.focus(); inp.select();
    const done = ok => { if (ok && inp.value !== "") set(+inp.value, "change"); inp.replaceWith(val); paint(); };
    inp.addEventListener("keydown", e => { if (e.key === "Enter") done(true); else if (e.key === "Escape") done(false); });
    inp.addEventListener("blur", () => done(true), { once: true });
  });
  // the wheel changes the value only after the field was clicked (has focus): scrolling the panel never changes a setting by accident
  box.addEventListener("wheel", e => { if (r.disabled || document.activeElement !== val) return; e.preventDefault(); set(cur() + (e.deltaY < 0 ? 1 : -1) * inc(), "change"); }, { passive: false });
  paint();
}
