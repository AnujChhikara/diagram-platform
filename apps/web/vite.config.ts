import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const API = `http://127.0.0.1:${process.env.DG_API_PORT ?? 5180}`;

export default defineConfig({
  plugins: [react()],
  define: {
    __DG_ROOT__: JSON.stringify(resolve(import.meta.dirname, "../..")),
  },
  server: {
    port: 5173,
    strictPort: true,
    host: "127.0.0.1",
    proxy: { "/api": API, "/auth": API, "^/s/": API },
  },
  build: {
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, "index.html"),
      },
    },
  },
});
