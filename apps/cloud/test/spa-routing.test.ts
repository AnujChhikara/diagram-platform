import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env.ts";
import worker from "../src/index.ts";
import { beginGoogle } from "../src/auth.ts";
import { decodePath, pageRoute, safeReturnPath, signInLocation } from "../src/spa.ts";

vi.mock("../src/engine.ts", () => ({
  lightSvgFor: async () => undefined,
  svgFor: async () => undefined,
  thumbnailFor: async () => undefined,
  renderRaster: async () => ({ bytes: new Uint8Array(), contentType: "image/png" }),
}));

const APP = "https://diagrams.test";
const SHELL = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>dg: diagrams you write as text</title><meta name="description" content="Write diagrams as text."><script type="module" src="/assets/app.js"></script></head><body><div id="root"></div></body></html>`;
const SESSION_TOKEN = "session-token";
const sessionHash = createHash("sha256").update(SESSION_TOKEN).digest("base64url");
const USER = { id: "u1", email: "a@b.test", name: "Ana", avatar_url: null };

type SharedRow = { id: "d1"; name: "flow.dg"; kind: "flow"; title: "Order flow"; share_token: string };

function createEnv(shared: SharedRow | null = null): { env: Env; assets: string[] } {
  const assets: string[] = [];
  const db = {
    prepare: (sql: string) => ({
      bind: (...values: unknown[]) => ({
        first: async () => {
          if (sql.includes("FROM account_plans")) return {id:"free",name:"Free",daily_new_diagrams:20,daily_saved_edits:1000,new_diagrams:3,saved_edits:7,diagrams:4,source_bytes:100};
          if (sql.includes("FROM sessions")) return values[0] === sessionHash ? USER : null;
          if (sql.includes("share_token")) return shared;
          return null;
        },
        run: async () => ({}),
        all: async () => ({ results: [] }),
      }),
    }),
  };
  const binding = {
    fetch: async (input: unknown) => {
      const raw = input instanceof Request ? input.url : String(input);
      const path = new URL(raw, APP).pathname;
      assets.push(path);
      if (path.endsWith(".js")) return new Response("export default 1;", { headers: { "content-type": "text/javascript" } });
      return new Response(SHELL, { headers: { "content-type": "text/html; charset=utf-8" } });
    },
  };
  const env = {
    APP_URL: APP,
    SESSION_SECRET: "secret",
    DB: db,
    ASSETS: binding,
    BUCKET: { get: async () => undefined },
    JOBS: {},
    API_RATE_LIMITER: { limit: async () => ({ success: true }) },
    WRITE_RATE_LIMITER: { limit: async () => ({ success: true }) },
    AUTH_RATE_LIMITER: { limit: async () => ({ success: true }) },
    EXPORT_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Env;
  return { env, assets };
}

const call = (request: Request, env: Env): Promise<Response> =>
  (worker.fetch as unknown as (request: Request, env: Env) => Promise<Response>)(request, env);

function get(path: string, init: RequestInit = {}): Request {
  return new Request(new URL(`${APP}${path}`), init);
}

function signedIn(init: RequestInit = {}): RequestInit {
  const headers = { cookie: `dg_session=${SESSION_TOKEN}`, ...((init.headers as Record<string, string>) ?? {}) };
  return { ...init, headers };
}

describe("page routes", () => {
  it("treats the canonical pages as pages, not assets", () => {
    expect(pageRoute("/")).toMatchObject({ kind: "shell", protected: false });
    expect(pageRoute("/docs")).toMatchObject({ kind: "shell", protected: false });
    expect(pageRoute("/agents")).toMatchObject({ kind: "shell", protected: false });
  });

  it("treats the signed-in pages as protected", () => {
    expect(pageRoute("/editor")).toMatchObject({ kind: "shell", protected: true });
    expect(pageRoute("/diagrams")).toMatchObject({ kind: "shell", protected: true });
    expect(pageRoute("/teams")).toMatchObject({ kind: "shell", protected: true });
  });

  it("keeps the legacy page names, protected ones included", () => {
    expect(pageRoute("/editor.html")).toMatchObject({ kind: "redirect", path: "/editor", protected: true });
    expect(pageRoute("/diagrams.html")).toMatchObject({ kind: "redirect", path: "/diagrams", protected: true });
    expect(pageRoute("/teams.html")).toMatchObject({ kind: "redirect", path: "/teams", protected: true });
  });

  it("canonicalizes the public legacy names", () => {
    expect(pageRoute("/index.html")).toMatchObject({ kind: "redirect", path: "/", protected: false });
    expect(pageRoute("/docs.html")).toMatchObject({ kind: "redirect", path: "/docs", protected: false });
    expect(pageRoute("/agents.html")).toMatchObject({ kind: "redirect", path: "/agents", protected: false });
  });

  it("leaves everything else to the asset server", () => {
    expect(pageRoute("/assets/app.js")).toMatchObject({ kind: "asset" });
    expect(pageRoute("/api/me")).toMatchObject({ kind: "asset" });
    expect(pageRoute("/auth/google")).toMatchObject({ kind: "asset" });
    expect(pageRoute("/mcp")).toMatchObject({ kind: "asset" });
    expect(pageRoute("/s/abcdefghij123456")).toMatchObject({ kind: "asset" });
  });

  it("ignores a trailing slash", () => {
    expect(pageRoute("/editor/")).toMatchObject({ kind: "shell", protected: true });
    expect(pageRoute("/docs/")).toMatchObject({ kind: "shell", protected: false });
  });

  it("normalizes several trailing slashes", () => {
    expect(pageRoute("/editor//")).toMatchObject({ kind: "shell", protected: true });
    expect(pageRoute("/editor///")).toMatchObject({ kind: "shell", protected: true });
  });

  it("decodes a percent-encoded path before classifying it", () => {
    expect(decodePath("/%65ditor")).toBe("/editor");
    expect(pageRoute("/%65ditor")).toMatchObject({ kind: "shell", protected: true });
    expect(pageRoute("/docs%2Ehtml")).toMatchObject({ kind: "redirect", path: "/docs" });
  });

  it("matches protected page names case-insensitively and collapses repeated slashes", () => {
    for (const path of ["/Editor", "//editor", "///EDITOR//", "/Diagrams//shared", "//Teams/"]) {
      expect(pageRoute(path)).toMatchObject({ protected: true });
    }
    expect(pageRoute("/editor;x")).toMatchObject({ kind: "asset" });
    expect(pageRoute("/editor%20")).toMatchObject({ kind: "asset" });
  });
});

describe("worker-first config", () => {
  it("covers protected variants in both environments before SPA fallback", () => {
    const raw = readFileSync(resolve(__dirname, "..", "wrangler.jsonc"), "utf8");
    const config = JSON.parse(raw.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[\]}])/g, "$1"));
    const schema = JSON.parse(readFileSync(resolve(__dirname, "..", "node_modules/wrangler/config-schema.json"), "utf8"));
    expect(schema.definitions.Assets.properties.run_worker_first.anyOf).toContainEqual({ type: "array", items: { type: "string" } });
    for (const assets of [config.assets, config.env.production.assets]) {
      expect(assets.not_found_handling).toBe("single-page-application");
      expect(assets.html_handling).toBe("none");
      expect(assets.run_worker_first).toEqual(["/*", "!/assets/*"]);
      for (const name of ["editor", "diagrams", "teams"]) {
        for (const path of [`/${name}`, `/${name}//`, `/${name}.html/`, `/%${name.charCodeAt(0).toString(16)}${name.slice(1)}`, `/${name}%2f`]) {
          expect(pageRoute(path)).toMatchObject({ protected: true });
          expect(path.startsWith("/assets/")).toBe(false);
        }
      }
    }
  });
});

describe("sign-in return paths", () => {
  it("keeps a same-origin path", () => {
    expect(safeReturnPath("/editor")).toBe("/editor");
    expect(safeReturnPath("/editor?tab=1")).toBe("/editor?tab=1");
    expect(safeReturnPath("/editor?tab=1#node")).toBe("/editor?tab=1#node");
  });

  it("refuses anything that could leave the site", () => {
    expect(safeReturnPath("//evil.test/steal")).toBe("/editor");
    expect(safeReturnPath("https://evil.test/steal")).toBe("/editor");
    expect(safeReturnPath("/\\evil.test")).toBe("/editor");
    expect(safeReturnPath("/ \n/evil.test")).toBe("/editor");
    expect(safeReturnPath("/editor\r\nSet-Cookie: a=b")).toBe("/editor");
  });

  it("preserves return queries and fragments in local sign-in HTML", async () => {
    const { env } = createEnv();
    env.APP_URL = "http://localhost:5173";
    const returnTo = '/editor?file=flow.dg&tab=preview#node-1';
    const response = await beginGoogle(new Request(`http://localhost:5173/auth/google?return=${encodeURIComponent(returnTo)}`), env);
    expect(await response.text()).toContain('value="/editor?file=flow.dg&amp;tab=preview#node-1"');
  });

  it("encodes the return path into the sign-in route", () => {
    expect(signInLocation("/editor")).toBe("/auth/google?return=%2Feditor");
    expect(signInLocation("/editor?tab=1")).toBe("/auth/google?return=%2Feditor%3Ftab%3D1");
  });
});

describe("page entries", () => {
  it("sends an anonymous visitor to sign in with the page they wanted", async () => {
    const { env } = createEnv();
    const response = await call(get("/editor"), env);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/auth/google?return=%2Feditor");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("keeps the query string in the return path", async () => {
    const { env } = createEnv();
    const response = await call(get("/diagrams?space=t%3Ateam"), env);
    expect(response.headers.get("location")).toBe("/auth/google?return=%2Fdiagrams%3Fspace%3Dt%253Ateam");
    expect(new URL(response.headers.get("location")!, APP).searchParams.get("return")).toBe("/diagrams?space=t%3Ateam");
  });

  it("protects the legacy page names as well", async () => {
    const { env } = createEnv();
    for (const [alias, clean] of [
      ["/editor.html", "/editor"],
      ["/diagrams.html", "/diagrams"],
      ["/teams.html", "/teams"],
    ]) {
      const response = await call(get(alias), env);
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(`/auth/google?return=${encodeURIComponent(clean)}`);
    }
  });

  it("protects a HEAD request the same way", async () => {
    const { env } = createEnv();
    const response = await call(get("/teams", { method: "HEAD" }), env);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/auth/google?return=%2Fteams");
  });

  it("protects the trailing-slash names too", async () => {
    const { env } = createEnv();
    const anonymous = await call(get("/editor/"), env);
    expect(anonymous.status).toBe(302);
    expect(anonymous.headers.get("location")).toBe("/auth/google?return=%2Feditor%2F");
    const signed = await call(get("/editor/", signedIn()), env);
    expect(signed.status).toBe(200);
    expect(await signed.text()).toContain('id="root"');
  });

  it("gates encoded and trailing-slash protected entries before fetching assets", async () => {
    for (const name of ["editor", "diagrams", "teams"]) {
      for (const path of [`/${name}//`, `/${name}.html/`, `/%${name.charCodeAt(0).toString(16)}${name.slice(1)}`, `/${name}%2f`]) {
        const { env, assets } = createEnv();
        const response = await call(get(path), env);
        expect(response.status).toBe(302);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(assets).toEqual([]);
      }
    }
  });

  it("gates uppercase and repeated-slash protected entries for GET and HEAD", async () => {
    for (const path of ["/Editor", "//editor", "///DIAGRAMS//"]) {
      for (const method of ["GET", "HEAD"]) {
        const { env, assets } = createEnv();
        const anonymous = await call(get(path, { method }), env);
        expect(anonymous.status).toBe(302);
        expect(anonymous.headers.get("cache-control")).toBe("no-store");
        expect(assets).toEqual([]);

        const signed = await call(get(path, signedIn({ method })), env);
        expect(signed.status).toBe(200);
        expect(signed.headers.get("cache-control")).toBe("no-store");
        expect(assets).toEqual(["/index.html"]);
      }
    }
  });

  it("requires a same-origin request for local developer login but keeps production disabled", async () => {
    const { env } = createEnv();
    env.APP_URL = "http://localhost:5173";
    const missingOrigin = await call(new Request("http://localhost:5173/auth/dev", { method: "POST" }), env);
    expect(missingOrigin.status).toBe(403);
    const crossOrigin = await call(new Request("http://localhost:5173/auth/dev", {
      method: "POST",
      headers: { origin: "https://attacker.test" },
    }), env);
    expect(crossOrigin.status).toBe(403);

    env.APP_URL = APP;
    for (const headers of [{}, { origin: "https://attacker.test" }]) {
      const production = await call(new Request("https://diagrams.test/auth/dev", { method: "POST", headers }), env);
      expect(production.status).toBe(404);
    }

    env.APP_URL = "http://localhost:5173";
    env.GOOGLE_CLIENT_ID = "test-client-id";
    env.GOOGLE_CLIENT_SECRET = "test-client-secret";
    const googleConfigured = await call(new Request("http://localhost:5173/auth/dev", {
      method: "POST",
      headers: { origin: "http://localhost:5173" },
    }), env);
    expect(googleConfigured.status).toBe(404);
  });

  it("rejects writes to pages and aliases", async () => {
    for (const path of ["/editor", "/editor.html", "/docs", "/docs.html"]) {
      const { env, assets } = createEnv();
      expect((await call(get(path, { method: "POST" }), env)).status).toBe(405);
      expect(assets).toEqual([]);
    }
  });

  it("returns no HEAD body", async () => {
    for (const path of ["/", "/editor", "/editor.html", "/api/absent"]) {
      const { env } = createEnv();
      expect(await (await call(get(path, signedIn({ method: "HEAD" })), env)).text()).toBe("");
    }
  });

  it("serves the React shell to a signed-in visitor", async () => {
    const { env, assets } = createEnv();
    const response = await call(get("/editor", signedIn()), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toContain('id="root"');
    expect(assets).toContain("/index.html");
  });

  it("sends a signed-in visitor from a legacy name to the clean route", async () => {
    const { env } = createEnv();
    const response = await call(get("/editor.html", signedIn()), env);
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("/editor");
    expect(await response.text()).not.toContain('id="root"');
  });

  it("keeps the query string when it sends a legacy name to the clean route", async () => {
    const { env } = createEnv();
    const response = await call(get("/teams.html?tab=members", signedIn()), env);
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("/teams?tab=members");
  });

  it("protects a legacy name with a query too", async () => {
    const { env } = createEnv();
    const response = await call(get("/editor.html?tab=1"), env);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/auth/google?return=%2Feditor%3Ftab%3D1");
  });

  it("keeps the public pages public", async () => {
    const { env } = createEnv();
    for (const path of ["/", "/docs", "/agents", "/privacy", "/support"]) {
      const response = await call(get(path), env);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/html");
    }
  });

  it("canonicalizes the public legacy names and keeps the query", async () => {
    const { env } = createEnv();
    const docs = await call(get("/docs.html"), env);
    expect(docs.status).toBe(301);
    expect(docs.headers.get("location")).toBe("/docs");
    const home = await call(get("/index.html"), env);
    expect(home.status).toBe(301);
    expect(home.headers.get("location")).toBe("/");
    const agents = await call(get("/agents.html?tab=mcp"), env);
    expect(agents.status).toBe(301);
    expect(agents.headers.get("location")).toBe("/agents?tab=mcp");
  });

  it("keeps reserved endpoint roots out of the SPA fallback", async () => {
    for (const path of ["/api", "/auth", "/s", "/mcp/nope"]) {
      const { env, assets } = createEnv();
      expect((await call(get(path), env)).status).toBe(404);
      expect(assets).toEqual([]);
    }
  });

  it("never answers an unknown API path with the shell", async () => {
    const { env } = createEnv();
    const response = await call(get("/api/nope"), env);
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.text()).not.toContain('id="root"');
  });

  it("never answers an unknown auth path with the shell", async () => {
    const { env } = createEnv();
    const response = await call(get("/auth/nope"), env);
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
  });

  it("never answers an unknown share path with the shell", async () => {
    const { env } = createEnv();
    const response = await call(get("/s/nope.png"), env);
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
  });

  it("leaves the MCP endpoint to its own answer", async () => {
    const { env } = createEnv();
    const response = await call(get("/mcp", { method: "POST" }), env);
    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toContain("application/json");
  });
});

// Shared-page (Open Graph) behaviour is covered in share-page.test.ts, which installs
// the Worker HTMLRewriter shim so the streaming transform can run under Node.


describe("account entry and response hardening",()=>{
 it("gates account pages and API without exposing usage",async()=>{
  const {env}=createEnv();
  for(const path of ['/account','/account.html','/%61ccount/']) expect((await call(get(path),env)).status).toBe(302);
  expect((await call(get('/api/account'),env)).status).toBe(401);
  const response=await call(get('/api/account',signedIn()),env);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({user:{id:USER.id},usage:{newDiagrams:{used:3,limit:20,remaining:17},savedEdits:{used:7,limit:1000,remaining:993}}});
 });
 it("applies framing,referrer and content-type protections to errors too",async()=>{
  const {env}=createEnv();
  const response=await call(get('/api/unknown'),env);
  expect(response.status).toBe(404);
  expect(response.headers.get('x-frame-options')).toBe('DENY');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  expect(response.headers.get('strict-transport-security')).toBe('max-age=31536000');
 });
 it("blocks HEAD raster requests before touching rendering or storage",async()=>{
  const {env}=createEnv();env.EXPORT_RATE_LIMITER={limit:async()=>({success:false})};
  const response=await call(get('/s/abcdefghijklmnop.png',{method:'HEAD'}),env);
  expect(response.status).toBe(429);expect(response.headers.get('retry-after')).toBe('60');expect(await response.text()).toBe('');
 });
});
