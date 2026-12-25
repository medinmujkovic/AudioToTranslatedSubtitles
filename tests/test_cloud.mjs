// The sync key: 32 letters and digits, shown in groups of four, accepted with or without the dashes
import assert from "node:assert/strict";
import { makeKey, validKey, showKey, cleanKey, pidFor } from "../public/legacy/js/features/cloud.js";
let i = 0; const k = makeKey(n => Uint8Array.from({ length: n }, () => (i++ * 7) % 256));
assert.ok(validKey(k)); assert.equal(k.length, 32); assert.ok(!/[01lIO]/.test(k), "no letters that are easy to mix up");
assert.equal(showKey(k).split("-").length, 8); assert.ok(validKey(showKey(k))); assert.equal(cleanKey(showKey(k)), k);
assert.ok(!validKey("short")); assert.equal(pidFor("ss3:a/b?:12:0"), "ss3:a_b_:12:0");
console.log("CLOUD tests passed");
