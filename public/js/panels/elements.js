// Elements: animated stickers and your own picture (stickers.js draws them)
// This part of the editor was moved out of app.js; app.js gives it what it needs when the page starts.
export function init(deps) {
  const { $, S, SET, STICKERS, STICKER_TEXT, Sc, clamp, ct, drawElement, imageFor, seek, setScene, snap, switchTab, t, toast } = deps;
  /* ---------- Elements: animated stickers and your own picture (stickers.js draws them) ---------- */
  // the colour an element starts with (each sticker has its own; the person can change it in the Titles panel)
  const stickerColor = st => ({ circle: "#facc15", arrow: "#facc15", new: "#facc15", like: "#2563eb", follow: "#ec4899", comment: "#111827", link: "#16a34a" })[st] || "#ff3b30";
  function renderElements() {
    const g = $("#elGrid"); if (!g || g.dataset.done === SET.ui) return;
    g.dataset.done = SET.ui; g.innerHTML = "";
    for (const st of STICKERS) {
      const b = document.createElement("button"); b.className = "eltile"; b.dataset.st = st;
      const cv = document.createElement("canvas"); cv.width = 168; cv.height = 96; b.appendChild(cv);
      const nm = document.createElement("span"); nm.textContent = t("el_" + st); b.appendChild(nm);
      g.appendChild(b);
      const l = Sc.cleanText({ kind: "sticker", st, size: st === "progress" ? 9 : 14, text: (STICKER_TEXT[SET.ui] || STICKER_TEXT.bs)[st] || "", lang: SET.ui, color: stickerColor(st) });
      const x = cv.getContext("2d"); x.translate(84, 48); try { drawElement(x, l, 168, 96, st === "sub" ? 0.2 : 1.2, Infinity, 0.6, SET.ui); } catch (e) {}
    }
  }
  function addElement(kind, st, img) {
    if (!S.scene || S.scene.texts.length >= Sc.MAX_TEXTS) { toast(t("elFull"), 4000); return; }
    const now = clamp(ct(), 0, S.video.dur), wide = st === "progress";
    const l = Sc.newText({
      kind, st, img, lang: SET.ui, text: kind === "sticker" ? ((STICKER_TEXT[SET.ui] || STICKER_TEXT.bs)[st] || "") : "",
      x: 0.5, y: wide ? 0.97 : st === "sub" || st === "like" || st === "follow" ? 0.72 : 0.4,
      size: wide ? 1.2 : kind === "image" ? 5 : 3.2, color: stickerColor(st),
      anim: st === "progress" ? "fade" : "pop", out: "fade",
      from: wide ? null : +now.toFixed(2), to: wide ? null : +Math.min(S.video.dur, now + (st === "sub" ? 3.5 : 3)).toFixed(2),
    });
    S.selText = l.id; setScene({ ...S.scene, texts: [...S.scene.texts, l] }); snap();
    switchTab("text"); seek(l.from || ct()); toast(t("elAdded"), 4000);
  }
  $("#elGrid").onclick = e => { const b = e.target.closest("[data-st]"); if (b) addElement("sticker", b.dataset.st); };
  $("#elImgBtn").onclick = () => $("#elImgIn").click();
  $("#elImgIn").onchange = async e => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    try {
      // the picture is made smaller (at most 640 px) and kept in the project as PNG, so transparency stays
      const bmp = await createImageBitmap(f), k = Math.min(1, 640 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      let url = c.toDataURL("image/png"); if (url.length > 880000) url = c.toDataURL("image/webp", 0.85);
      if (url.length > 880000) { toast(t("elTooBig"), 5000); return; }
      imageFor(url); await new Promise(r => setTimeout(r, 30));
      addElement("image", "", url);
    } catch (err) { toast(t("elBad"), 5000); }
  };
  return { addElement, renderElements, stickerColor };
}
