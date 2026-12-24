// Saved projects: every clip's work is kept in the browser under "ss3:<file name>:<length in s>:<clip start in tenths>".
// Pure functions only (no DOM), so that tests run them in Node.

export const PREFIX = "ss3:";
export const FILE_KIND = "subtitle-studio-project";

// "ss3:predavanje 3.mp4:2892:7500" -> { name, full, clipS } (the file name may itself hold colons)
export function parseKey(key) {
  if (typeof key !== "string" || !key.startsWith(PREFIX)) return null;
  const rest = key.slice(PREFIX.length), b = rest.lastIndexOf(":"), a = rest.lastIndexOf(":", b - 1);
  if (a < 1 || b <= a) return null;
  const full = +rest.slice(a + 1, b), t = +rest.slice(b + 1);
  if (!Number.isFinite(full) || !Number.isFinite(t)) return null;
  return { name: rest.slice(0, a), full, clipS: t / 10 };
}
export const makeKey = (name, full, clipS) => PREFIX + name + ":" + Math.round(full) + ":" + Math.round(clipS * 10);

// Every saved project with what a card shows, newest first. read(key) returns the stored text.
export function listProjects(keys, read) {
  const out = [];
  for (const key of keys) {
    const k = parseKey(key); if (!k) continue;
    let d; try { d = JSON.parse(read(key) || "null"); } catch (e) { d = null; }
    if (!d || typeof d !== "object") continue;
    const m = d.meta && typeof d.meta === "object" ? d.meta : {};
    const segs = Array.isArray(d.segs) ? d.segs : [];
    const first = segs.find(g => g && String(g.tr || g.src || "").trim());
    out.push({
      key, name: k.name, full: k.full,
      clipS: m.clipS != null ? +m.clipS : null, clipE: m.clipE != null ? +m.clipE : null,
      at: +m.at || 0, n: segs.length, thumb: typeof m.thumb === "string" && m.thumb.startsWith("data:image/") ? m.thumb : "",
      first: first ? String(first.tr || first.src).slice(0, 90) : "",
      format: d.scene && d.scene.format ? String(d.scene.format) : "original",
    });
  }
  return out.sort((a, b) => b.at - a.at);
}

// A project as a file to keep or move to another computer (the video itself is not in it: it is opened again from the computer).
export function toFile(key, raw) {
  const k = parseKey(key); if (!k) throw new Error("bad key");
  return JSON.stringify({ kind: FILE_KIND, v: 1, key, name: k.name, data: JSON.parse(raw) }, null, 1);
}
export function fromFile(text) {
  let j; try { j = JSON.parse(text); } catch (e) { throw new Error("not a project file"); }
  if (!j || j.kind !== FILE_KIND || !parseKey(j.key) || !j.data || typeof j.data !== "object" || !Array.isArray(j.data.segs)) throw new Error("not a project file");
  return { key: j.key, raw: JSON.stringify(j.data), name: parseKey(j.key).name };
}

// "prije 3 dana" style age, in the language given
export function ago(ms, now, lang = "bs") {
  const s = Math.max(0, (now - ms) / 1000), bs = lang !== "en";
  if (!ms) return "";
  if (s < 60) return bs ? "upravo sada" : "just now";
  const m = s / 60, h = m / 60, d = h / 24;
  if (m < 60) return bs ? `prije ${Math.round(m)} min` : `${Math.round(m)} min ago`;
  if (h < 24) return bs ? `prije ${Math.round(h)} h` : `${Math.round(h)} h ago`;
  if (d < 2) return bs ? "jučer" : "yesterday";
  return bs ? `prije ${Math.round(d)} dana` : `${Math.round(d)} days ago`;
}
