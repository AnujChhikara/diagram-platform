import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Exercise the same local asset router bundled with our pinned Wrangler version.
const wranglerRequire = createRequire(resolve(__dirname, "../node_modules/wrangler/package.json"));
const { Miniflare } = wranglerRequire("miniflare");
const raw = readFileSync(resolve(__dirname, "../wrangler.jsonc"), "utf8");
const config = JSON.parse(raw.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[\]}])/g, "$1"));

describe("deployed asset routing policy", () => {
  it.each([config.assets, config.env.production.assets])("runs page requests before asset fallback and reads the index shell directly", async (assets) => {
    const directory = mkdtempSync(resolve(tmpdir(), "dg-assets-policy-"));
    mkdirSync(resolve(directory, "assets"));
    writeFileSync(resolve(directory, "index.html"), "<html><head><title>shell</title></head><body>shell</body></html>");
    writeFileSync(resolve(directory, "assets/app.js"), "export default 1;");
    const mf = new Miniflare({
      workers: [{
        config: {
          name: "routing-test",
          env: { ASSETS: { type: "assets" } },
          compatibilityDate: config.compatibility_date,
          manifest: {
            mainModule: "index.js",
            modulesRoot: directory,
            modules: {
              "index.js": {
                type: "esm",
                contents: `export default { async fetch(request, env) {
                  if (new URL(request.url).pathname === '/shell-probe') return env.ASSETS.fetch(new URL('/index.html', request.url));
                  return new Response('worker', { status: 418 });
                } }`,
              },
            },
          },
          assets: {
            directory,
            hasUserWorker: true,
            runWorkerFirst: assets.run_worker_first,
            htmlHandling: assets.html_handling,
            notFoundHandling: assets.not_found_handling,
          },
        },
      }],
    });
    try {
      for (const path of ["/", "/docs", "/agents", "/index.html", "/s/abcdefghij123456", "/api/me", "/auth/google", "/mcp", "/s/abcdefghij123456.png"]) {
        const response = await mf.dispatchFetch(`https://diagrams.test${path}`);
        expect(response.status, `${path}: ${await response.text()}`).toBe(418);
      }
      for (const name of ["editor", "diagrams", "teams", "account"]) {
        for (const path of [`/${name}`, `/${name}/`, `/${name}//`, `/${name}.html`, `/${name}.html/`, `/%${name.charCodeAt(0).toString(16)}${name.slice(1)}`, `/${name}%2f`]) {
          const response = await mf.dispatchFetch(`https://diagrams.test${path}`);
          expect(response.status, `${path}: ${await response.text()}`).toBe(418);
        }
      }
      const shell = await mf.dispatchFetch("https://diagrams.test/shell-probe");
      expect(shell.status).toBe(200);
      expect(await shell.text()).toBe("<html><head><title>shell</title></head><body>shell</body></html>");
      const asset = await mf.dispatchFetch("https://diagrams.test/assets/app.js");
      expect(asset.status).toBe(200);
      expect(await asset.text()).toBe("export default 1;");
    } finally {
      await mf.dispose();
      rmSync(directory, { recursive: true, force: true });
    }
  }, 20_000);
});
