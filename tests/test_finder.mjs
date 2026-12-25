import { findClips } from "../public/legacy/js/finder.js";
import fs from "fs";
const d = JSON.parse(fs.readFileSync(new URL("./fixtures_finder.json", import.meta.url)));
const db = Float32Array.from(d.db);
let bad = 0;
for (const c of d.cases) {
  const r = findClips(db, { n: c.n, min: c.lo, max: c.hi });
  const py = c.res.map(x => `${x.s}-${x.e}`).join(","), js = r.map(x => `${x.s}-${x.e}`).join(",");
  if (py !== js) { bad++; console.log("DIFF", c.n, c.lo, c.hi, "\n py", py, "\n js", js); }
  else console.log("same", r.length, "clips for", c.n, c.lo, c.hi);
}
console.log(bad ? "FAILED" : "ALL SAME");
process.exit(bad ? 1 : 0);
