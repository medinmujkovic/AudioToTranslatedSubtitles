// the AI card in Captions: correct the recognised text, improve the translation, or copy everything for any AI chat
// This part of the editor was moved out of app.js; app.js gives it what it needs when the page starts.
export function init(deps) {
  const { $, S, SET, changed, confirmBox, fixTexts, openSetup, polishTr, renderRows, reportError, runJob, snap, srcCode, t, toast } = deps;
  /* ---------- the AI card in Captions: correct the recognised text, improve the translation, or copy everything for any AI chat ---------- */
  function renderAi() {
    const has = S.segs.some(g => (g.src || "").trim());
    $("#aiCard").hidden = !S.video || !has;
    $("#aiState").textContent = SET.gkey ? t("aiReady") : t("aiNoKey");
    $("#aiPolish").disabled = !S.segs.some(g => (g.tr || "").trim());
  }
  async function needKey() {
    if (SET.gkey) return true;
    if (await confirmBox(t("aiKeyQ"), { ok: t("setup"), ic: "wand" })) openSetup();
    return false;
  }
  $("#aiFix").onclick = async () => {
    if (!(await needKey())) return;
    const notes = [];
    try { await runJob(t("aiFixing"), upd => fixTexts(upd, 0.05, 0.95, notes)); renderRows(); changed(); snap(); toast(notes.join(" ") || t("aiDone"), 5000); } catch (e) { reportError(e); }
  };
  $("#aiPolish").onclick = async () => {
    if (!(await needKey())) return;
    const notes = [];
    try { await runJob(t("aiPolishing"), () => polishTr(S.segs, srcCode(), S.tgtLang || SET.tgt, notes)); renderRows(); changed(); snap(); toast(notes.join(" ") || t("aiDone"), 5000); } catch (e) { reportError(e); }
  };
  $("#aiChat").onclick = () => { const d = $("#aiManual"); d.open = true; d.scrollIntoView({ block: "start", behavior: "smooth" }); };
  return { needKey, renderAi };
}
