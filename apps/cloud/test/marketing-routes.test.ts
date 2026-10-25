import { describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env.ts";
import worker from "../src/index.ts";
import { pageRoute } from "../src/spa.ts";

vi.mock("../src/engine.ts", () => ({
  lightSvgFor: async () => undefined,
  svgFor: async () => undefined,
  thumbnailFor: async () => undefined,
  renderRaster: async () => ({ bytes: new Uint8Array(), contentType: "image/png" }),
}));

const APP = "https://diagrams.test";
const SHELL = `<!doctype html><html lang="en"><head><title>dg</title></head><body><div id="root"></div></body></html>`;

function createEnv(): Env {
  const db = {
    prepare: () => ({
      bind: () => ({
        first: async () => null,
        run: async () => ({}),
        all: async () => ({ results: [] }),
      }),
    }),
  };
  const binding = {
    fetch: async () => new Response(SHELL, { headers: { "content-type": "text/html; charset=utf-8" } }),
  };
  return {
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
}

const call = (request: Request, env: Env): Promise<Response> =>
  (worker.fetch as unknown as (request: Request, env: Env) => Promise<Response>)(request, env);

describe("marketing routes", () => {
  it("classifies the new public marketing pages as unprotected shells", () => {
    for (const path of ["/templates", "/integrations", "/pricing"]) {
      expect(pageRoute(path)).toMatchObject({ kind: "shell", protected: false });
    }
  });

  it("keeps the new marketing pages public with trailing slashes and casing", () => {
    for (const path of ["/Templates/", "/INTEGRATIONS//", "/Pricing"]) {
      expect(pageRoute(path)).toMatchObject({ kind: "shell", protected: false });
    }
  });

  it("serves the app shell to anonymous visitors", async () => {
    const env = createEnv();
    for (const path of ["/templates", "/integrations", "/pricing"]) {
      const response = await call(new Request(new URL(`${APP}${path}`)), env);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/html");
      expect(await response.text()).toContain('id="root"');
    }
  });

  it("does not turn reserved roots into marketing pages", async () => {
    const env = createEnv();
    for (const path of ["/api/templates", "/auth/pricing", "/mcp/integrations"]) {
      const response = await call(new Request(new URL(`${APP}${path}`)), env);
      expect(response.status).not.toBe(200);
    }
  });
});