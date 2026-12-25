// Removing the background behind a person (video or picture), in the browser. MediaPipe's selfie segmenter
// (Apache 2.0, Google) marks for every pixel how likely it belongs to the person; that becomes the picture's transparency.
// The library and the model load the first time the switch is turned on; the frames never leave the computer.
import type { Item } from "./types";
import type { Frame } from "./compose";

const VER = "1.5.0";
const LIB = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}/vision_bundle.mjs`;
const WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}/wasm`;
const MODEL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";
const SIDE = 512;          // the person is found on a smaller copy; the edge is smoothed when the mask is scaled up

let seg: any = null, loading: Promise<boolean> | null = null, failed = "", ts = 0;
const listeners = new Set<() => void>();
export const bgState = () => (seg ? "ready" : failed ? "failed" : loading ? "loading" : "off");
export const bgError = () => failed;
export const onBgChange = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

export function initBg(): Promise<boolean> {
  if (seg) return Promise.resolve(true);
  if (loading) return loading;
  failed = "";
  loading = (async () => {
    try {
      const mp = await import(/* @vite-ignore */ LIB);
      const files = await mp.FilesetResolver.forVisionTasks(WASM);
      const make = (delegate: "GPU" | "CPU") => mp.ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: "VIDEO", outputConfidenceMasks: true, outputCategoryMask: false });
      try { seg = await make("GPU"); } catch { seg = await make("CPU"); }
      return true;
    } catch (e: any) { failed = String((e && e.message) || e); return false; }
    finally { loading = null; listeners.forEach(f => f()); }
  })();
  listeners.forEach(f => f());
  return loading;
}

const cv = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
const small = cv(SIDE, SIDE), maskC = cv(SIDE, SIDE), out = new Map<string, HTMLCanvasElement>();
let maskData: ImageData | null = null;

// the item's picture with the background made transparent (null while the segmenter is not ready: the plain picture is shown)
export function cutout(it: Item, f: Frame): CanvasImageSource | null {
  if (!seg) { if (!loading && !failed) initBg(); return null; }
  const k = SIDE / Math.max(f.w, f.h), w = Math.max(16, Math.round(f.w * k)), h = Math.max(16, Math.round(f.h * k));
  if (small.width !== w || small.height !== h) { small.width = w; small.height = h; maskC.width = w; maskC.height = h; maskData = null; }
  const sx = small.getContext("2d", { willReadFrequently: true })!; sx.drawImage(f.el, 0, 0, w, h);
  let res: any;
  try { ts = Math.max(ts + 1, performance.now()); res = seg.segmentForVideo(small, ts); } catch { return null; }
  const mask = res && res.confidenceMasks && res.confidenceMasks[0]; if (!mask) return null;
  const a: Float32Array = mask.getAsFloat32Array();
  if (!maskData) maskData = new ImageData(w, h);
  const d = maskData.data;
  for (let i = 0; i < a.length; i++) { const v = a[i]; d[i * 4 + 3] = v > 0.75 ? 255 : v < 0.25 ? 0 : Math.round((v - 0.25) * 510); }
  maskC.getContext("2d")!.putImageData(maskData, 0, 0);
  try { mask.close(); } catch { /* already freed */ }
  let o = out.get(it.id); if (!o) { o = cv(f.w, f.h); out.set(it.id, o); }
  if (o.width !== f.w || o.height !== f.h) { o.width = f.w; o.height = f.h; }
  const ox = o.getContext("2d")!;
  ox.globalCompositeOperation = "copy"; ox.drawImage(f.el, 0, 0, f.w, f.h);
  ox.globalCompositeOperation = "destination-in"; ox.imageSmoothingEnabled = true; ox.imageSmoothingQuality = "high"; ox.drawImage(maskC, 0, 0, f.w, f.h);
  ox.globalCompositeOperation = "source-over";
  return o;
}
