import { createServer as createHttpServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createServer as createViteServer } from "vite";
import { handle } from "../../server/src/main.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "dg-layout-smoke-"));
const api = createHttpServer((request, response) => void handle(request, response));
let vite;

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return server.address().port;
}

try {
  const apiUrl = `http://127.0.0.1:${await listen(api)}`;
  const probe = createHttpServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  vite = await createViteServer({
    root: join(root, "apps/web"),
    configFile: join(root, "apps/web/vite.config.ts"),
    cacheDir: join(scratch, "vite-cache"),
    // Exercise the real local API rather than development's simulated cloud.
    define: { "import.meta.env.VITE_MOCK_CLOUD": JSON.stringify("0") },
    server: {
      host: "127.0.0.1", port, strictPort: true,
      proxy: { "/api": apiUrl, "/auth": apiUrl, "^/s/": apiUrl },
    },
  });
  await vite.listen();
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(root, "scripts/smoke-layout-check.cjs")], {
      cwd: root,
      env: {
        ...process.env,
        DG_SMOKE_URL: `http://127.0.0.1:${port}`,
        DG_SMOKE_OUTPUT: process.env.DG_SMOKE_OUTPUT || join(scratch, "screenshots"),
      },
      stdio: "inherit",
    });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`Layout browser smoke exited ${code}`)));
  });
  console.log(JSON.stringify({ freshViteDev: true, realLocalApi: true, layoutCheck: true, passed: true }));
} finally {
  await vite?.close();
  api.closeAllConnections();
  await new Promise((resolve) => api.close(resolve));
  rmSync(scratch, { recursive: true, force: true });
}
