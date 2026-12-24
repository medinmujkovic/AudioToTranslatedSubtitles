// The font choice: a button next to the font field opens a grid where every font is shown in its own letters.
// The fonts that come with the app work on every computer (and in the export); the computer's own fonts only where installed.
export const WEB_FONTS = ["Montserrat", "Poppins", "Inter", "Roboto", "Bebas Neue", "Anton", "Oswald", "Archivo Black", "Kanit", "Rubik",
  "Lexend", "Nunito", "Fredoka", "Righteous", "Bangers", "Playfair Display", "Lobster", "Pacifico", "Caveat"];
export const SYSTEM_FONTS = ["Arial", "Arial Black", "Impact", "Verdana", "Segoe UI", "Tahoma", "Trebuchet MS", "Georgia", "Times New Roman", "Courier New"];
// load a font before drawing it on a canvas (the export draws every frame at once and would not wait otherwise)
export async function ensureFont(fam) {
  if (!fam || !WEB_FONTS.includes(fam) || !document.fonts) return;
  try { await Promise.race([document.fonts.load('700 40px "' + fam + '"', "AaČćŠšŽžĐđ"), new Promise(r => setTimeout(r, 3000))]); } catch (e) { /* the fallback font is used */ }
}
export function fontPicker(inp, { t, onPick }) {
  if (!inp || inp.dataset.fp) return;
  inp.dataset.fp = "1";
  const btn = document.createElement("button"); btn.type = "button"; btn.className = "fpbtn"; btn.textContent = t("fontPick");
  inp.after(btn);
  btn.onclick = e => {
    e.stopPropagation();
    document.querySelectorAll(".fppop").forEach(x => x.remove());
    const pop = document.createElement("div"); pop.className = "fppop";
    const group = (title, list) => {
      const h = document.createElement("div"); h.className = "fph"; h.textContent = title; pop.appendChild(h);
      const g = document.createElement("div"); g.className = "fpg"; pop.appendChild(g);
      for (const f of list) {
        const b = document.createElement("button"); b.type = "button"; b.className = "fpi" + (inp.value === f ? " on" : "");
        const s = document.createElement("span"); s.className = "fps"; s.textContent = "Aa Čć Šž"; s.style.fontFamily = '"' + f + '", sans-serif';
        const n = document.createElement("span"); n.className = "fpn"; n.textContent = f;
        b.append(s, n); g.appendChild(b);
        b.onclick = () => {
          inp.value = f; inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true }));
          ensureFont(f).then(() => onPick && onPick(f)); pop.remove();
        };
      }
    };
    group(t("fontWeb"), WEB_FONTS); group(t("fontSys"), SYSTEM_FONTS);
    document.body.appendChild(pop);
    const r = btn.getBoundingClientRect(), w = Math.min(420, innerWidth - 16);
    pop.style.width = w + "px"; pop.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + "px";
    const below = innerHeight - r.bottom - 12; pop.style.maxHeight = Math.max(240, Math.max(below, r.top - 12)) + "px";
    if (below >= 240) pop.style.top = (r.bottom + 6) + "px"; else pop.style.bottom = (innerHeight - r.top + 6) + "px";
    const close = ev => { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener("pointerdown", close, true); } };
    setTimeout(() => document.addEventListener("pointerdown", close, true), 0);
  };
}
