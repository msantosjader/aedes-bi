import preact from "@preact/preset-vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [preact()],
  build: { target: "es2022", chunkSizeWarningLimit: 1200, rollupOptions: { input: { main: "index.html", campo: "campo.html" } } },
  server: { proxy: { "/api": "http://127.0.0.1:8080", "/geo": "http://127.0.0.1:8080", "/tiles": "http://127.0.0.1:8080" } },
});
