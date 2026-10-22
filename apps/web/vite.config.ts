import { resolve } from "node:path";
import { defineConfig } from "vite";

const API = `http://127.0.0.1:${process.env.DG_API_PORT ?? 5180}`;

export default defineConfig({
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
        home: resolve(import.meta.dirname, "index.html"),
        editor: resolve(import.meta.dirname, "editor.html"),
        docs: resolve(import.meta.dirname, "docs.html"),
        agents: resolve(import.meta.dirname, "agents.html"),
        diagrams: resolve(import.meta.dirname, "diagrams.html"),
        share: resolve(import.meta.dirname, "share.html"),
        teams: resolve(import.meta.dirname, "teams.html"),
      },
    },
  },
});
