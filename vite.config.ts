import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// The app builds into ./dist; public/ (the editor in public/legacy, _headers, icons) is copied as it is.
export default defineConfig({
  plugins: [react()],
  // the editor engine (drawing, captions, recognition, translation) is shared by the new editor and the classic one
  resolve: { alias: { "@engine": fileURLToPath(new URL("./public/legacy/js", import.meta.url)) } },
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 600 },
  server: { proxy: { "/api": "http://127.0.0.1:8787" } },
});
