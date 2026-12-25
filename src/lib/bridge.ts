// The link between the new app and the editor (public/legacy), which runs in a frame of the same site.
// Messages to the editor wait until it says it is ready; saved projects come back through onSaved.
type Msg = { type: string; [k: string]: unknown };
let frame: HTMLIFrameElement | null = null, ready = false, queue: Msg[] = [];
let savedHandler: ((key: string, raw: string, name: string) => void) | null = null;

export function attach(f: HTMLIFrameElement | null) { if (f !== frame) { frame = f; ready = false; } }
export function send(m: Msg) {
  if (frame && ready && frame.contentWindow) frame.contentWindow.postMessage(m, location.origin);
  else queue.push(m);
}
export function onSaved(fn: typeof savedHandler) { savedHandler = fn; }
window.addEventListener("message", e => {
  if (e.origin !== location.origin || !frame || e.source !== frame.contentWindow || !e.data || typeof e.data !== "object") return;
  const m = e.data as Msg;
  if (m.type === "ready") { ready = true; const q = queue; queue = []; q.forEach(send); }
  if (m.type === "saved" && savedHandler && typeof m.key === "string" && typeof m.raw === "string") savedHandler(m.key, m.raw, String(m.name || ""));
});
// a video chosen on the home or projects page: it opens in the editor (the editor restores its project by itself)
let pendingOpen = false;
export function openVideo(file: File) { pendingOpen = true; send({ type: "open-file", file }); }
export const wantsEditor = () => { const p = pendingOpen; pendingOpen = false; return p; };
