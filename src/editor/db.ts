// Projects of the new editor and their media files, kept in this browser (IndexedDB), so a project opens again with its
// videos, pictures and sounds, without choosing the files again. Nothing here leaves the computer.
import type { Project } from "./types";
import { cleanProject } from "./model";

const NAME = "ss-studio", VER = 1;
let dbp: Promise<IDBDatabase> | null = null;
function db() {
  return dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open(NAME, VER);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains("projects")) d.createObjectStore("projects"); if (!d.objectStoreNames.contains("media")) d.createObjectStore("media"); if (!d.objectStoreNames.contains("kv")) d.createObjectStore("kv"); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
}
async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((res, rej) => { const tx = d.transaction(store, mode), rq = fn(tx.objectStore(store)); rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
}

export type ProjectMeta = { id: string; name: string; updated: number; created: number; dur: number; format: string; thumb: string; items: number; captions: number };
export const metaOf = (p: Project): ProjectMeta => {
  let dur = 0, items = 0, captions = 0;
  for (const t of p.tracks) for (const i of t.items) { dur = Math.max(dur, i.start + i.dur); items++; if (t.kind === "captions") captions++; }
  return { id: p.id, name: p.name, updated: p.updated, created: p.created, dur, format: p.format, thumb: p.thumb || "", items, captions };
};
export async function saveProject(p: Project) { await run("projects", "readwrite", s => s.put(JSON.stringify(p), p.id)); }
export async function loadProject(id: string): Promise<Project | null> {
  const raw = await run<string | undefined>("projects", "readonly", s => s.get(id));
  if (!raw) return null;
  try { return cleanProject(JSON.parse(raw)); } catch { return null; }
}
export async function listProjects(): Promise<ProjectMeta[]> {
  const all = await run<string[]>("projects", "readonly", s => s.getAll() as IDBRequest<string[]>);
  const out: ProjectMeta[] = [];
  for (const raw of all) { try { const p = cleanProject(JSON.parse(raw)); if (p) out.push(metaOf(p)); } catch { /* skip a broken entry */ } }
  return out.sort((a, b) => b.updated - a.updated);
}
// Deletes a project and the media files no other project uses.
export async function deleteProject(id: string) {
  const p = await loadProject(id);
  await run("projects", "readwrite", s => s.delete(id));
  if (!p) return;
  const all = await run<string[]>("projects", "readonly", s => s.getAll() as IDBRequest<string[]>);
  const used = new Set<string>(); for (const raw of all) { try { for (const m of JSON.parse(raw).media || []) used.add(m.id); } catch { /* skip */ } }
  for (const m of p.media) if (!used.has(m.id)) await run("media", "readwrite", s => s.delete(m.id));
}
export const putMedia = (id: string, blob: Blob) => run("media", "readwrite", s => s.put(blob, id));
export const getMedia = (id: string) => run<Blob | undefined>("media", "readonly", s => s.get(id));
export const kvGet = <T,>(k: string) => run<T | undefined>("kv", "readonly", s => s.get(k));
export const kvSet = (k: string, v: unknown) => run("kv", "readwrite", s => s.put(v, k));
// how much the browser lets this site keep, and how much is used (for the Projects page)
export async function space() { try { const e = await navigator.storage.estimate(); return { used: e.usage || 0, quota: e.quota || 0 }; } catch { return { used: 0, quota: 0 }; } }
export async function persist() { try { return await navigator.storage.persist(); } catch { return false; } }
