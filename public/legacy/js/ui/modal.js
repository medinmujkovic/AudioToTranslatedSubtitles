// The app's own question window (instead of the browser's confirm and prompt boxes): a title, a short text, an icon,
// one clear main button and Cancel. Returns a promise: true/false, or the typed text (null when cancelled).
import { icon } from "../icons.js";

let open = null;
export function ask({ title = "", text = "", ok = "OK", cancel = "", danger = false, input = null, ic = "help", value = "" } = {}) {
  // tests (and only tests) can answer at once: window.__autoDialog holds the text typed into input questions
  if (typeof window.__autoDialog !== "undefined") return Promise.resolve(input != null ? String(window.__autoDialog) : true);
  if (open) open(null);
  return new Promise(resolve => {
    const ov = document.createElement("div"); ov.className = "overlay askov"; ov.id = "askBox";
    const card = document.createElement("div"); card.className = "card ask" + (danger ? " danger" : ""); card.setAttribute("role", "dialog"); card.setAttribute("aria-modal", "true");
    const head = document.createElement("div"); head.className = "askhead";
    const ib = document.createElement("span"); ib.className = "askic"; ib.innerHTML = icon(ic, 22);
    const h = document.createElement("h2"); h.textContent = title; h.id = "askTitle"; card.setAttribute("aria-labelledby", "askTitle");
    head.append(ib, h); card.appendChild(head);
    if (text) { const p = document.createElement("p"); p.className = "asktext"; p.textContent = text; card.appendChild(p); }
    let field = null;
    if (input != null) {
      field = document.createElement("input"); field.type = "text"; field.className = "askin"; field.placeholder = input; field.value = value; field.maxLength = 60;
      card.appendChild(field);
    }
    const row = document.createElement("div"); row.className = "actions";
    const bc = document.createElement("button"); bc.className = "btn"; bc.textContent = cancel || "Odustani"; bc.dataset.ask = "cancel";
    const bo = document.createElement("button"); bo.className = "btn " + (danger ? "danger" : "primary"); bo.textContent = ok; bo.dataset.ask = "ok";
    row.append(bc, bo); card.appendChild(row); ov.appendChild(card); document.body.appendChild(ov);
    const done = v => { document.removeEventListener("keydown", key, true); ov.remove(); open = null; resolve(v); };
    const yes = () => done(field ? (field.value.trim() || null) : true), no = () => done(field ? null : false);
    const key = e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); no(); } else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); yes(); } };
    open = v => done(v);
    bo.onclick = yes; bc.onclick = no; ov.addEventListener("pointerdown", e => { if (e.target === ov) no(); });
    document.addEventListener("keydown", key, true);
    (field || bo).focus(); if (field) field.select();
  });
}
