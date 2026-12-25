import { describe, it, expect } from "vitest";
import * as Mo from "../../src/editor/model";
import type { Media } from "../../src/editor/types";

const vid = (id: string, dur = 10): Media => ({ id, kind: "video", name: id, size: 1, mime: "video/mp4", dur, w: 1920, h: 1080, hasAudio: true, added: 0 });
const img = (id: string): Media => ({ id, kind: "image", name: id, size: 1, mime: "image/png", dur: 0, w: 1000, h: 1000, hasAudio: false, added: 0 });
const snd = (id: string, dur = 30): Media => ({ id, kind: "audio", name: id, size: 1, mime: "audio/mpeg", dur, w: 0, h: 0, hasAudio: true, added: 0 });

describe("timeline model", () => {
  it("videos go one after another on the main track; sound on its own track", () => {
    const p = Mo.newProject();
    const a = Mo.addMedia(p, vid("a", 10)), b = Mo.addMedia(p, vid("b", 5)), s = Mo.addMedia(p, snd("s"), 2);
    expect(a.start).toBe(0); expect(b.start).toBe(10); expect(Mo.duration(p)).toBe(32);
    expect(Mo.findItem(p, s.id)!.track.kind).toBe("audio");
    expect(p.srcW).toBe(1920);
  });
  it("an overlay goes on a track above the main one, smaller, and keeps its shape", () => {
    const p = Mo.newProject("x", "9:16");
    Mo.addMedia(p, vid("a"));
    const o = Mo.addMedia(p, img("i"), 1, { overlay: true });
    const f = Mo.findItem(p, o.id)!;
    expect(f.track).not.toBe(Mo.mainTrack(p));
    expect(o.box!.w).toBeLessThan(1);
    // a square picture on a 9:16 frame: box width in frame units times 1080 equals box height times 1920
    expect(Math.abs(o.box!.w * 1080 - o.box!.h * 1920)).toBeLessThan(2);
  });
  it("split keeps the source time of the second half", () => {
    const p = Mo.newProject(); const a = Mo.addMedia(p, vid("a", 10));
    const b = Mo.splitItem(p, a.id, 4)!;
    expect(a.dur).toBe(4); expect(b.start).toBe(4); expect(b.dur).toBe(6); expect(b.in).toBe(4);
    expect(Mo.splitItem(p, a.id, 0.02)).toBeNull();
  });
  it("trim cannot go past the file or into the next item", () => {
    const p = Mo.newProject(); const a = Mo.addMedia(p, vid("a", 10)); const b = Mo.addMedia(p, vid("b", 10));
    Mo.trimItem(p, a.id, "end", 15); expect(a.dur).toBe(10);
    Mo.trimItem(p, b.id, "start", 12); expect(b.start).toBe(12); expect(b.in).toBe(2);
    Mo.trimItem(p, b.id, "start", 5); expect(b.start).toBe(10); expect(b.in).toBe(0);
  });
  it("move finds a free place and refuses an overlap", () => {
    const p = Mo.newProject(); const a = Mo.addMedia(p, vid("a", 10)); const b = Mo.addMedia(p, vid("b", 5));
    expect(Mo.moveItem(p, b.id, 20)).toBe(true); expect(b.start).toBe(20);
    expect(Mo.moveItem(p, b.id, 3)).toBe(true); expect(b.start === 10 || b.start === 0).toBe(true);
    void a;
  });
  it("remove a part cuts every track and closes the gap", () => {
    const p = Mo.newProject(); const a = Mo.addMedia(p, vid("a", 10)); const s = Mo.addMedia(p, snd("s", 10), 0);
    Mo.removeRange(p, 3, 5);
    expect(Mo.duration(p)).toBe(8);
    const main = Mo.mainTrack(p).items, au = Mo.findItem(p, s.id)!.track.items;
    expect(main.length).toBe(2); expect(main[1].start).toBe(3); expect(main[1].in).toBe(5);
    expect(au.length).toBe(2); void a;
  });
  it("ripple delete moves the later items left", () => {
    const p = Mo.newProject(); const a = Mo.addMedia(p, vid("a", 4)); const b = Mo.addMedia(p, vid("b", 4));
    Mo.deleteItems(p, [a.id], true);
    expect(b.start).toBe(0);
  });
  it("captions: segments in, translations kept, split shares the words", () => {
    const p = Mo.newProject();
    Mo.setCaptions(p, [{ s: 0, e: 2, src: "jedan dva tri četiri" }, { s: 2, e: 3, src: "pet" }], "bs");
    const tr = Mo.captionTrack(p)!;
    Mo.setTranslation(p, "en", { [tr.items[0].id]: "one two three four", [tr.items[1].id]: "five" });
    expect(Mo.captionSegs(p, "en")[1].tr).toBe("five");
    const b = Mo.splitItem(p, tr.items[0].id, 1)!;
    expect(tr.items[0].src).toBe("jedan dva"); expect(b.src).toBe("tri četiri"); expect(b.trs!.en).toBe("three four");
  });
  it("snapping picks the nearest edge within the tolerance", () => {
    expect(Mo.snap(4.95, [0, 5, 10], 0.1)).toBe(5);
    expect(Mo.snap(4.5, [0, 5, 10], 0.1)).toBe(4.5);
  });
  it("a project read back is cleaned", () => {
    expect(Mo.cleanProject({ v: 1 })).toBeNull();
    const p = Mo.cleanProject({ v: 2, tracks: [{ kind: "bad", items: [] }], format: "x", bg: { color: "red" } })!;
    expect(p.format).toBe("9:16"); expect(p.bg.color).toBe("#000000"); expect(p.tracks.some(t => t.kind === "video")).toBe(true);
  });
});

describe("main track like CapCut", () => {
  it("deleting a main clip closes the gap on every track", () => {
    const p = Mo.newProject(); const a = Mo.addMedia(p, vid("a", 4)); const b = Mo.addMedia(p, vid("b", 6));
    Mo.setCaptions(p, [{ s: 1, e: 2, src: "prvi" }, { s: 5, e: 6, src: "drugi" }], "bs");
    Mo.deleteMain(p, a.id);
    expect(Mo.findItem(p, b.id)!.item.start).toBe(0);
    const caps = Mo.captionTrack(p)!.items; expect(caps.length).toBe(1); expect(caps[0].start).toBe(1); expect(caps[0].src).toBe("drugi");
  });
  it("trim shorter and longer moves what comes after", () => {
    const p = Mo.newProject(); const a = Mo.addMedia(p, vid("a", 10)); const b = Mo.addMedia(p, vid("b", 5));
    Mo.trimMain(p, a.id, "end", 6); expect(Mo.findItem(p, b.id)!.item.start).toBe(6);
    Mo.trimMain(p, a.id, "end", 8); expect(Mo.findItem(p, b.id)!.item.start).toBe(8); expect(Mo.findItem(p, a.id)!.item.dur).toBe(8);
  });
  it("reorder keeps the clips together and moves what lies over them", () => {
    const p = Mo.newProject(); const a = Mo.addMedia(p, vid("a", 4)); const b = Mo.addMedia(p, vid("b", 6));
    const t = Mo.addText(p, 5, "naslov");
    Mo.reorderMain(p, b.id, 0);
    expect(Mo.findItem(p, b.id)!.item.start).toBe(0); expect(Mo.findItem(p, a.id)!.item.start).toBe(6);
    expect(Mo.findItem(p, t.id)!.item.start).toBe(1);
  });
  it("insert at the playhead pushes the rest", () => {
    const p = Mo.newProject(); const a = Mo.addMedia(p, vid("a", 4)); const b = Mo.addMedia(p, vid("b", 4));
    const c = Mo.addMedia(p, vid("c", 2), 3);
    expect(c.start).toBe(4); expect(Mo.findItem(p, b.id)!.item.start).toBe(6); void a;
  });
  it("detach audio and cover with a picture", () => {
    const p = Mo.newProject(); const a = Mo.addMedia(p, vid("a", 4));
    const s = Mo.detachAudio(p, a.id)!;
    expect(Mo.findItem(p, s.id)!.track.kind).toBe("audio"); expect(a.volume).toBe(0); expect(Mo.detachAudio(p, a.id)).toBeNull();
    const c = Mo.coverWith(p, img("i"), 1, 3);
    expect(c.fit).toBe("cover"); expect(c.box!.w).toBe(1); expect(Mo.findItem(p, c.id)!.track).not.toBe(Mo.mainTrack(p));
  });
  it("clips follow removed time; words have times", () => {
    const p = Mo.newProject(); Mo.addMedia(p, vid("a", 10));
    Mo.addClip(p, 6, 9, "x"); Mo.removeRange(p, 1, 3);
    expect(p.clips![0].a).toBe(4); expect(p.clips![0].b).toBe(7);
    Mo.setCaptions(p, [{ s: 0, e: 2, src: "jedan dva" }], "bs");
    const w = Mo.wordsOf(p); expect(w.length).toBe(2); expect(w[1].e).toBe(2);
    expect(Mo.isFiller("Ovaj,")).toBe(true);
  });
});
