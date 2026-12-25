import { describe, it, expect } from "vitest";
import { findSilences } from "../../src/editor/ai";

describe("pause removal", () => {
  it("finds the pause between two loud parts and leaves a little of it", () => {
    const sr = 16000, a = new Float32Array(sr * 6);
    for (let i = 0; i < a.length; i++) { const t = i / sr; if (t < 2 || t > 4) a[i] = 0.5 * Math.sin(2 * Math.PI * 220 * t); }
    const s = findSilences(a, 0.7);
    expect(s.length).toBe(1);
    expect(s[0][0]).toBeGreaterThan(2); expect(s[0][0]).toBeLessThan(2.3);
    expect(s[0][1]).toBeGreaterThan(3.7); expect(s[0][1]).toBeLessThan(4);
    expect(findSilences(a, 3)).toEqual([]);
  });
});
