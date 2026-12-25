// Long jobs (hearing the speech, translating, exporting, finding the best parts) run one at a time with a progress bar
// and a Cancel button; the editor stays usable meanwhile. Files chosen on the home page wait here for the editor.
import { useSyncExternalStore } from "react";

export type Job = { label: string; what: string; frac: number; started: number; cancel: () => void } | null;
let job: Job = null; const ls = new Set<() => void>();
const emit = () => ls.forEach(l => l());
export const useJob = () => useSyncExternalStore(f => { ls.add(f); return () => { ls.delete(f); }; }, () => job);
export const busy = () => !!job;

export async function runJob<T>(label: string, fn: (upd: (what: string, frac: number) => void, signal: AbortSignal) => Promise<T>): Promise<T | null> {
  if (job) return null;
  const ctl = new AbortController();
  job = { label, what: "", frac: 0, started: Date.now(), cancel: () => ctl.abort() }; emit();
  let last = 0;
  try {
    return await fn((what, frac) => { const now = performance.now(); if (job && (now - last > 120 || frac >= 1)) { last = now; job = { ...job, what, frac: Math.max(0, Math.min(1, frac)) }; emit(); } }, ctl.signal);
  } finally { job = null; emit(); }
}

let pending: File[] = [], pendingPanel = "";
export const setPending = (fs: File[], panel = "") => { pending = fs; pendingPanel = panel; };
export const takePending = () => { const p = pending; pending = []; return p; };
export const takePanel = () => { const p = pendingPanel; pendingPanel = ""; return p; };
