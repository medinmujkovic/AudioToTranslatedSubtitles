import { describe, it, expect } from "vitest";
import { cleanConfig, userPlan, DEFAULT_CONFIG } from "../../worker/plans";

describe("plans and limits", () => {
  it("defaults: free 15 min and 20 projects, Pro ready but off, guests 5 min", () => {
    const c = cleanConfig(null);
    expect(c).toEqual(DEFAULT_CONFIG);
    expect(c.free.asrMin).toBe(15); expect(c.free.maxProjects).toBe(20); expect(c.pro.maxProjects).toBeNull();
    expect(c.proEnabled).toBe(false); expect(c.guestMin).toBe(5); expect(c.free.watermark).toBe(false);
  });
  it("bad values are clamped or ignored", () => {
    const c = cleanConfig({ free: { asrMin: -5, maxHeight: 999, watermark: "yes" }, guestMin: 99999 });
    expect(c.free.asrMin).toBe(0); expect(c.free.maxHeight).toBe(1080); expect(c.free.watermark).toBe(false); expect(c.guestMin).toBe(1440);
  });
  it("a user's own limits override the plan", () => {
    const c = cleanConfig(null);
    expect(userPlan(c, "free", JSON.stringify({ asrMin: 60 })).asrMin).toBe(60);
    expect(userPlan(c, "free", null).asrMin).toBe(15);
    expect(userPlan(c, "pro", "not json").asrMin).toBe(120);
  });
});
