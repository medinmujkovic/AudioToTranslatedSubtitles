// Stand-in for whisper-worker.js in tests: same messages, fake results.
const post = m => self.postMessage(m);
self.onmessage = async ev => {
  const m = ev.data;
  if (m.type === "load" && self.location.search.includes("loadfail")) {
    post({ type: "error", where: "load", message: "Model se nije mogao učitati.\nwebgpu/q4: Failed to fetch\nwasm/q8: Failed to fetch" });
  } else if (m.type === "load") {
    for (let i = 1; i <= 4; i++) { post({ type: "progress", stage: "download", pct: i / 4, mb: 150 }); await new Promise(r => setTimeout(r, 20)); }
    post({ type: "loaded", device: "wasm" });
  } else if (m.type === "detect") {
    if (self.location.search.includes("detfail")) post({ type: "error", where: "detect", message: "boom" });
    else post({ type: "detected", scores: { bs: 6.1, hr: 5.2, sr: 4.9, en: -3, de: 0 } });
  } else if (m.type === "transcribe") {
    const txt = "Dobar dan svima. Ovo je test koji provjerava rezanje titlova po rečenicama, a ne po komadićima govora. Hvala puno i vidimo se uskoro.";
    const words = []; let t = 0.3;
    for (const w of txt.split(" ")) { words.push({ w: " " + w, s: t, e: t + 0.32 }); t += 0.38 + (w.endsWith(".") ? 0.8 : 0); }
    for (let i = 0; i <= 3; i++) { post({ type: "progress", stage: "listen", pct: i / 4, done: i * 30, total: 120, sec: 30 }); await new Promise(r => setTimeout(r, 250)); }
    post({ type: "words", words });
  }
};
