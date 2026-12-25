// Editing by text: the speech of the video as a document. A click on a word jumps there; marking words and pressing
// Delete (or "Cut") removes that part of the video from every track; "Make a clip" saves it for export. Pauses and
// filler words are shown in the text and removed with one click. Double click on a word corrects its spelling.
import { useEffect, useMemo, useRef, useState } from "react";
import * as Mo from "../model";
import * as S from "../store";
import * as PB from "../playback";
import { I } from "./icons";
import { useE, tc } from "./controls";
import { MakeCaptions } from "./CaptionsPanel";
import { useToast } from "../../components/ui";

const PAUSE = 0.8, KEEP = 0.25, PAD = 0.04;
type Sel = { a: number; b: number } | null;   // indexes into the word list

export default function TextEdit() {
  const t = useE(), toast = useToast(), p = S.useEd(v => v.p), now = S.useClock(c => c.t);
  const words = useMemo(() => Mo.wordsOf(p), [p]);
  const box = useRef<HTMLDivElement>(null), [sel, setSel] = useState<Sel>(null), [edit, setEdit] = useState<number | null>(null), [val, setVal] = useState("");
  const cur = useMemo(() => { let lo = 0, hi = words.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (words[m].s <= now) { k = m; lo = m + 1; } else hi = m - 1; } return k; }, [words, now]);
  useEffect(() => { if (!S.clock.get().playing) return; const el = box.current?.querySelector(".tw.now"); el && el.scrollIntoView({ block: "nearest" }); }, [cur]);
  // the native text selection becomes a range of words
  useEffect(() => {
    const on = () => {
      const s = getSelection(); if (!s || s.isCollapsed || !box.current) { return; }
      const idx = (n: Node | null) => { let el = n && (n.nodeType === 3 ? n.parentElement : (n as HTMLElement)); while (el && !el.dataset?.i && el !== box.current) el = el.parentElement; return el && el.dataset && el.dataset.i ? +el.dataset.i : -1; };
      const x = idx(s.anchorNode), y = idx(s.focusNode);
      if (x < 0 || y < 0) return;
      setSel({ a: Math.min(x, y), b: Math.max(x, y) });
    };
    document.addEventListener("selectionchange", on); return () => document.removeEventListener("selectionchange", on);
  }, []);
  const pauses = useMemo(() => { const out: [number, number][] = []; for (let k = 1; k < words.length; k++) { const g = words[k].s - words[k - 1].e; if (g >= PAUSE) out.push([words[k - 1].e, words[k].s]); } return out; }, [words]);
  const fillers = useMemo(() => words.filter(w => Mo.isFiller(w.text)), [words]);

  function cut(a: number, b: number, label = "cutText") {
    if (b - a < 0.05) return;
    S.edit(label, pr => Mo.removeRange(pr, Math.max(0, a), b));
    getSelection()?.removeAllRanges(); setSel(null); PB.seekTo(a);
  }
  const selRange = sel ? [Math.max(0, words[sel.a].s - PAD), words[sel.b].e + PAD] as const : null;
  function cutPauses() {
    if (!pauses.length) return;
    S.edit("cutPauses", pr => { for (const [a, b] of [...pauses].reverse()) Mo.removeRange(pr, a + KEEP / 2, b - KEEP / 2); });
    toast(t("pausesCut", pauses.length));
  }
  function cutFillers() {
    if (!fillers.length) return;
    S.edit("cutFillers", pr => { for (const w of [...fillers].reverse()) Mo.removeRange(pr, Math.max(0, w.s - PAD), w.e + PAD); });
    toast(t("fillersCut", fillers.length));
  }
  function saveWord(k: number) {
    const w = words[k], v2 = val.trim(); setEdit(null);
    if (!v2 || v2 === w.text) return;
    S.edit("capText", pr => { const f = Mo.findItem(pr, w.cid); if (!f) return; const ws = String(f.item.src || "").split(/\s+/).filter(Boolean); if (ws[w.k] == null) return; ws[w.k] = v2; f.item.src = ws.join(" "); });
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!sel || edit != null) return;
      const el = e.target as HTMLElement; if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
      if ((e.key === "Delete" || e.key === "Backspace") && selRange) { e.preventDefault(); e.stopPropagation(); cut(selRange[0], selRange[1]); }
    };
    addEventListener("keydown", k, true); return () => removeEventListener("keydown", k, true);
  });

  if (!words.length) return (
    <div className="te"><div className="te-empty card-s"><h3><I n="text" s={18} /> {t("teTitle")}</h3><p className="mu">{t("teEmpty")}</p><MakeCaptions /></div></div>
  );
  // paragraphs: a new one after a long pause
  const paras: number[][] = []; let curP: number[] = [];
  words.forEach((w, k) => { if (k && w.s - words[k - 1].e > 1.6 && curP.length) { paras.push(curP); curP = []; } curP.push(k); });
  if (curP.length) paras.push(curP);
  return (
    <div className="te">
      <div className="te-bar">
        <b>{t("teTitle")}</b><span className="mu small">{t("teHint")}</span><span className="grow" />
        <button className="btn sm" disabled={!pauses.length} onClick={cutPauses} title={t("cutPausesD")}><I n="range" s={14} />{t("cutPauses", pauses.length)}</button>
        <button className="btn sm" disabled={!fillers.length} onClick={cutFillers} title={t("cutFillersD")}><I n="trash" s={14} />{t("cutFillers", fillers.length)}</button>
      </div>
      {sel && selRange && (
        <div className="te-sel rise">
          <span className="mu small">{t("teSelected", sel.b - sel.a + 1, tc(selRange[1] - selRange[0], 1))}</span>
          <button className="btn sm" onClick={() => { PB.seekTo(selRange[0]); PB.play(); }}><I n="play" s={13} />{t("listen")}</button>
          <button className="btn sm pri" onClick={() => { S.edit("clip", pr => { Mo.addClip(pr, selRange[0], selRange[1], words.slice(sel.a, Math.min(sel.b + 1, sel.a + 6)).map(w => w.text).join(" ")); }); toast(t("clipAdded")); }}><I n="plus" s={13} />{t("makeClip")}</button>
          <button className="btn sm bad" onClick={() => cut(selRange[0], selRange[1])}><I n="trash" s={13} />{t("teCut")} <kbd>Del</kbd></button>
          <button className="ib" onClick={() => { getSelection()?.removeAllRanges(); setSel(null); }} aria-label={t("close")}><I n="x" s={14} /></button>
        </div>
      )}
      <div className="te-doc" ref={box}>
        {paras.map((ks, pi) => (
          <p key={pi} className="te-p">
            <span className="te-tc" onClick={() => PB.seekTo(words[ks[0]].s)}>{tc(words[ks[0]].s, 0)}</span>
            {ks.map(k => {
              const w = words[k], gap = k ? w.s - words[k - 1].e : 0;
              return (
                <span key={k}>
                  {gap >= PAUSE && <button className="te-pause" contentEditable={false} title={t("pauseD")} onClick={() => cut(words[k - 1].e + KEEP / 2, w.s - KEEP / 2, "cutPauses")}>{tc(gap, 1).replace(/^0:/, "")} s</button>}
                  {edit === k ? <input className="te-in" autoFocus value={val} onChange={e => setVal(e.target.value)} onBlur={() => saveWord(k)} onKeyDown={e => { e.stopPropagation(); if (e.key === "Enter") saveWord(k); if (e.key === "Escape") setEdit(null); }} style={{ width: Math.max(3, val.length + 1) + "ch" }} />
                    : <span data-i={k} className={"tw" + (k === cur ? " now" : "") + (Mo.isFiller(w.text) ? " fill" : "") + (sel && k >= sel.a && k <= sel.b ? " sel" : "")}
                      onClick={e => { if (getSelection()?.isCollapsed) { setSel(null); PB.seekTo(w.s + 0.01); } e.stopPropagation(); }}
                      onDoubleClick={() => { setEdit(k); setVal(w.text); }}>{w.text}</span>}{" "}
                </span>
              );
            })}
          </p>
        ))}
      </div>
    </div>
  );
}
