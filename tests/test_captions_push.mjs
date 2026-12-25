// Moving a caption pushes the neighbours instead of stopping at them
import assert from "node:assert/strict";
import { pushMove } from "../public/legacy/js/captions.js";
const others = [{ s: 0, e: 1 }, { s: 3, e: 4 }, { s: 4.2, e: 5 }];
let r = pushMove({ s: 1.5, e: 2.5 }, 2.5, others, 10);
assert.equal(r.a, 2.5);
assert.deepEqual(r.moves, [{ i: 1, s: 3.5, e: 4.5 }, { i: 2, s: 4.5, e: 5.3 }], JSON.stringify(r.moves));
r = pushMove({ s: 1.5, e: 2.5 }, 9.5, others, 10);      // cannot go past the end: the pushed ones need their room
assert.equal(r.a, 7.2); assert.equal(r.moves.at(-1).e, 10);
r = pushMove({ s: 1.5, e: 2.5 }, 0.5, others, 10);      // to the left the one before is pushed toward 0
assert.equal(r.a, 1); assert.deepEqual(r.moves, []);
r = pushMove({ s: 1.5, e: 2.5 }, 0.8, [{ s: 0.5, e: 1 }], 10);
assert.deepEqual(r.moves, [{ i: 0, s: 0.3, e: 0.8 }]);
console.log("PUSH tests passed");
