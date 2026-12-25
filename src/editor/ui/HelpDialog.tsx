// Help: the keyboard shortcuts and a short guide through the editor.
import { Modal, useE } from "./controls";
import { I } from "./icons";

const KEYS: [string, string][] = [
  ["Space", "k_play"], ["S", "k_split"], ["Del", "k_delete"], ["Shift + Del", "k_ripple"], ["Ctrl + Z", "k_undo"], ["Ctrl + Y", "k_redo"],
  ["← →", "k_frame"], ["Shift + ← →", "k_second"], ["Home / End", "k_ends"], ["I / O", "k_mark"], ["T", "k_text"], ["Ctrl + D", "k_dup"],
  ["+ / −", "k_zoom"], ["Ctrl + wheel", "k_zoomWheel"], ["M", "k_snap"], ["Alt + drag", "k_range"], ["Esc", "k_esc"], ["Ctrl + E", "k_export"], ["?", "k_help"],
];
export default function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useE();
  return (
    <Modal open={open} onClose={onClose} title={t("help")} icon="help" wide>
      <div className="exp">
        <div className="exp-col">
          <h4>{t("shortcuts")}</h4>
          <div className="keys">{KEYS.map(([k, d]) => <div key={k} className="krow"><kbd>{k}</kbd><span>{t(d)}</span></div>)}</div>
        </div>
        <div className="exp-col">
          <h4>{t("guide")}</h4>
          <ol className="guide">{[1, 2, 3, 4, 5, 6].map(n => <li key={n}><b>{t("g" + n + "t")}</b><span className="mu small">{t("g" + n + "d")}</span></li>)}</ol>
          <p className="note"><I n="lock" s={14} />{t("privacyNote")}</p>
        </div>
      </div>
      <div className="dlg-a"><button className="btn pri" onClick={onClose}>{t("done")}</button></div>
    </Modal>
  );
}
