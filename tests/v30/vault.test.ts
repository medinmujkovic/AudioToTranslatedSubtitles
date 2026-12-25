import { describe, it, expect } from "vitest";
import * as V from "../../src/lib/vault";

describe("vault (browser encryption)", () => {
  it("a new account: the password unwraps the project key, the recovery key does too", async () => {
    const a = await V.newAccount("dugacka lozinka 123");
    const p = await V.fromPassword("dugacka lozinka 123", a.salt);
    expect(p.auth).toBe(a.auth);
    expect([...(await V.unwrap(p.kek, a.wrap))]).toEqual([...a.dataKey]);
    const r = (await V.fromRecovery(a.recovery))!;
    expect(r.recAuth).toBe(a.recAuth);
    expect([...(await V.unwrap(r.rkek, a.rwrap))]).toEqual([...a.dataKey]);
  });
  it("a wrong password gives another sign-in proof and cannot unwrap", async () => {
    const a = await V.newAccount("prava lozinka 123");
    const w = await V.fromPassword("kriva lozinka 123", a.salt);
    expect(w.auth).not.toBe(a.auth);
    await expect(V.unwrap(w.kek, a.wrap)).rejects.toBeTruthy();
  });
  it("recovery keys have 24 characters in six groups and read back", () => {
    const k = V.makeRecovery();
    expect(k).toMatch(/^([A-Z2-9]{4}-){5}[A-Z2-9]{4}$/);
    expect(V.recoveryBytes(k.toLowerCase().replace(/-/g, " "))!.length).toBe(15);
    expect(V.recoveryBytes("short")).toBeNull();
  });
  it("projects round-trip, and the id does not show the name", async () => {
    const a = await V.newAccount("lozinka za test 1");
    const c = await V.encryptJSON(a.dataKey, { key: "ss3:predavanje.mp4:1200:0", raw: "{}" });
    expect(c).not.toContain("predavanje");
    expect(await V.decryptJSON(a.dataKey, c)).toEqual({ key: "ss3:predavanje.mp4:1200:0", raw: "{}" });
    const id = await V.projectId(a.dataKey, "ss3:predavanje.mp4:1200:0");
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(await V.projectId(a.dataKey, "ss3:predavanje.mp4:1200:0")).toBe(id);
  });
});
