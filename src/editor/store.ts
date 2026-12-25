// The editor's state: the project with undo and redo, the selection and the view, and a separate clock for the playhead
// (it changes 60 times a second while playing, so only the parts that show the time listen to it).
import { useSyncExternalStore } from "react";
import type { Project } from "./types";
import { duration } from "./model";

type Listener = () => void;
function makeStore<T>(init: T) {
  let s = init; const ls = new Set<Listener>();
  return {
    get: () => s,
    set: (v: Partial<T>) => { s = { ...s, ...v }; ls.forEach(l => l()); },
    sub: (l: Listener) => { ls.add(l); return () => { ls.delete(l); }; },
  };
}

export type View = { p: Project; sel: string[]; zoom: number; snap: boolean; panel: string; canUndo: boolean; canRedo: boolean; lastEdit: string; saved: number; tool: "select" | "split" | "range"; mark: [number, number] | null };
export const ed = makeStore<View>({ p: null as unknown as Project, sel: [], zoom: 60, snap: true, panel: "media", canUndo: false, canRedo: false, lastEdit: "", saved: 0, tool: "select", mark: null });
export const clock = makeStore({ t: 0, playing: false });

const H = { stack: [] as string[], labels: [] as string[], i: -1, at: 0 };
const MAX_HIST = 120;
let onChange: ((p: Project) => void) | null = null;
export const setOnChange = (fn: typeof onChange) => { onChange = fn; };

export function load(p: Project) {
  H.stack = [JSON.stringify(p)]; H.labels = [""]; H.i = 0;
  ed.set({ p, sel: [], canUndo: false, canRedo: false, lastEdit: "", mark: null });
  clock.set({ t: 0, playing: false });
}
// Changes the project. Edits with the same label within a short time (dragging a slider, typing) become one undo step.
export function edit(label: string, fn: (p: Project) => void) {
  const p: Project = structuredClone(ed.get().p);
  fn(p); p.updated = Date.now();
  const s = JSON.stringify(p), now = Date.now();
  if (s === H.stack[H.i]) return;
  const merge = label && H.labels[H.i] === label && now - H.at < 900 && H.i > 0;
  if (merge) H.stack[H.i] = s;
  else { H.stack = H.stack.slice(0, H.i + 1); H.labels = H.labels.slice(0, H.i + 1); H.stack.push(s); H.labels.push(label); if (H.stack.length > MAX_HIST) { H.stack.shift(); H.labels.shift(); } H.i = H.stack.length - 1; }
  H.at = now;
  const sel = ed.get().sel.filter(id => p.tracks.some(t => t.items.some(i => i.id === id)));
  ed.set({ p, sel, canUndo: H.i > 0, canRedo: false, lastEdit: label });
  const d = duration(p); if (clock.get().t > d) clock.set({ t: d });
  onChange && onChange(p);
}
function jump(k: number) {
  const j = H.i + k; if (j < 0 || j >= H.stack.length) return "";
  const label = k < 0 ? H.labels[H.i] : H.labels[j];
  H.i = j; const p = JSON.parse(H.stack[j]) as Project;
  ed.set({ p, sel: ed.get().sel.filter(id => p.tracks.some(t => t.items.some(i => i.id === id))), canUndo: j > 0, canRedo: j < H.stack.length - 1 });
  onChange && onChange(p);
  return label;
}
export const undo = () => jump(-1), redo = () => jump(1);
export const select = (ids: string[]) => ed.set({ sel: ids });
export const seek = (t: number) => clock.set({ t: Math.max(0, Math.min(t, Math.max(0, duration(ed.get().p)))) });

export function useEd<T>(f: (v: View) => T) { return useSyncExternalStore(ed.sub, () => f(ed.get())); }
export function useClock<T>(f: (c: { t: number; playing: boolean }) => T) { return useSyncExternalStore(clock.sub, () => f(clock.get())); }
