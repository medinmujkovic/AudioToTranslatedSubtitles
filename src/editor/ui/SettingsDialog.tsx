// Settings of the speech and translation tools: which engine (automatic chooses the best one available at the moment),
// the person's own free keys, the model of the computer engine, names and terms that help the spelling, and whether the
// editor asks before choosing a tool. The keys stay in this browser and go only to their own service.
import { useEffect, useState } from "react";
import { I } from "./icons";
import { Choice, Modal, Toggle, useE } from "./controls";
import { getSet, setSet, type Settings } from "../speech";

export default function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useE(), [s, setS] = useState<Settings>(getSet);
  useEffect(() => { if (open) setS(getSet()); }, [open]);
  const u = (v: Partial<Settings>) => setS(setSet(v));
  return (
    <Modal open={open} onClose={onClose} title={t("settings")} icon="gear" wide>
      <div className="exp">
        <div className="exp-col">
          <h4><I n="mic" s={15} /> {t("setAsr")}</h4>
          <Choice label={t("engine")} value={s.asr} onChange={v => u({ asr: v })} options={[{ v: "auto", label: t("engAuto") }, { v: "groq", label: t("eng_groq") }, { v: "cloudflare", label: t("eng_cloudflare") }, { v: "local", label: t("eng_local") }]} />
          <p className="mu small">{t("engAutoD")}</p>
          <label className="ctl"><span className="ctl-l">{t("groqKey")}</span><input className="input" type="password" autoComplete="off" value={s.groqKey} onChange={e => u({ groqKey: e.target.value.trim() })} placeholder="gsk_…" onKeyDown={e => e.stopPropagation()} /></label>
          <p className="mu small">{t("groqKeyD")} <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer">console.groq.com</a></p>
          <Choice label={t("localModel")} value={s.model} onChange={v => u({ model: v })} options={[{ v: "tiny", label: t("m_tiny") }, { v: "base", label: t("m_base") }, { v: "small", label: t("m_small") }]} />
          <Choice label={t("device")} value={s.device} onChange={v => u({ device: v })} options={[{ v: "wasm", label: t("dev_wasm") }, { v: "webgpu", label: t("dev_gpu") }]} />
          <label className="ctl"><span className="ctl-l">{t("glossary")}</span><textarea className="ta" rows={2} value={s.glossary} onChange={e => u({ glossary: e.target.value.slice(0, 600) })} placeholder={t("glossaryP")} onKeyDown={e => e.stopPropagation()} /></label>
          <Toggle label={t("askEngine")} checked={s.askEngine} onChange={v => u({ askEngine: v })} hint={t("askEngineD")} />
        </div>
        <div className="exp-col">
          <h4><I n="globe" s={15} /> {t("setTr")}</h4>
          <Choice label={t("trEngine")} value={s.tr} onChange={v => u({ tr: v })} options={[{ v: "best", label: t("trBest") }, { v: "google", label: "Google" }, { v: "gemini", label: "Gemini" }, { v: "deepl", label: "DeepL" }, { v: "chrome", label: t("trChrome") }]} />
          <label className="ctl"><span className="ctl-l">{t("geminiKey")}</span><input className="input" type="password" autoComplete="off" value={s.gkey} onChange={e => u({ gkey: e.target.value.trim() })} placeholder="AIza…" onKeyDown={e => e.stopPropagation()} /></label>
          <p className="mu small">{t("geminiKeyD")} <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com</a></p>
          <label className="ctl"><span className="ctl-l">{t("deeplKey")}</span><input className="input" type="password" autoComplete="off" value={s.deeplKey} onChange={e => u({ deeplKey: e.target.value.trim() })} placeholder="…:fx" onKeyDown={e => e.stopPropagation()} /></label>
          <p className="mu small">{t("deeplKeyD")} <a href="https://www.deepl.com/pro-api" target="_blank" rel="noreferrer">deepl.com</a></p>
          <h4><I n="image" s={15} /> {t("setStock")}</h4>
          <label className="ctl"><span className="ctl-l">{t("pexelsKey")}</span><input className="input" type="password" autoComplete="off" value={s.pexelsKey} onChange={e => u({ pexelsKey: e.target.value.trim() })} placeholder="" onKeyDown={e => e.stopPropagation()} /></label>
          <p className="mu small">{t("pexelsKeyD")} <a href="https://www.pexels.com/api/" target="_blank" rel="noreferrer">pexels.com/api</a></p>
          <label className="ctl"><span className="ctl-l">{t("freesoundKey")}</span><input className="input" type="password" autoComplete="off" value={s.freesoundKey} onChange={e => u({ freesoundKey: e.target.value.trim() })} placeholder="" onKeyDown={e => e.stopPropagation()} /></label>
          <p className="mu small">{t("freesoundKeyD")} <a href="https://freesound.org/apiv2/apply/" target="_blank" rel="noreferrer">freesound.org</a></p>
          <h4><I n="wand" s={15} /> {t("setAi")}</h4>
          <Toggle label={t("aiServer")} checked={s.aiServer} onChange={v => u({ aiServer: v })} hint={t("aiServerD")} />
          <p className="mu small">{t("aiServerD")}</p>
          <p className="note"><I n="lock" s={14} />{t("keysLocal")}</p>
        </div>
      </div>
      <div className="dlg-a"><button className="btn pri" onClick={onClose}>{t("done")}</button></div>
    </Modal>
  );
}
