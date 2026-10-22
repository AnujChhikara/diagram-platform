import { describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env.ts";

vi.mock("../src/engine.ts", () => ({
  lightSvgFor: async () => undefined,
  svgFor: async () => undefined,
  thumbnailFor: async () => undefined,
  renderRaster: async () => ({ bytes: new Uint8Array(), contentType: "image/png" }),
}));
import worker from "../src/index.ts";

// A minimal Worker-platform HTMLRewriter shim for the test process. The real primitive
// streams and transforms HTML in the Worker; this captures the same calls so the routing
// and metadata behaviour can be checked in Node.
class StubElement {
  constructor(private readonly html: { value: string }) {}
  setInnerContent(text: string) {
    const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    this.html.value = this.html.value.replace(/<title[^>]*>[\s\S]*?<\/title>/i, `<title>${escaped}</title>`);
  }
  setAttribute(name: string, value: string) {
    if (name === "content" && /<meta\s+name=["']description["']/i.test(this.html.value)) {
      this.html.value = this.html.value.replace(/<meta\s+name=["']description["'][^>]*>/i, `<meta name="description" content="${value.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}">`);
    }
  }
  append(html: string, _options?: { html?: boolean }) {
    if (/<\/head>/i.test(this.html.value)) this.html.value = this.html.value.replace(/<\/head>/i, `${html}</head>`);
  }
}

class StubRewriter {
  private readonly handlers: Array<{ selector: string; element: (el: StubElement) => void }> = [];
  on(selector: string, handlers: { element: (el: StubElement) => void }) {
    this.handlers.push({ selector, element: handlers.element });
    return this;
  }
  async transform(response: Response): Promise<Response> {
    const box = { value: await response.text() };
    for (const { selector, element } of this.handlers) {
      const el = new StubElement(box);
      element(el);
    }
    return new Response(box.value, { status: response.status, headers: response.headers });
  }
}

// Install the shim before any request is handled.
(globalThis as unknown as { HTMLRewriter: unknown }).HTMLRewriter = StubRewriter;

const APP = "https://diagrams.test";
const SHELL = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>dg: diagrams you write as text</title><meta name="description" content="Write diagrams as text."></head><body><div id="root"></div></body></html>`;
const SESSION_TOKEN = "session-token";

import { createHash } from "node:crypto";

const sessionHash = createHash("sha256").update(SESSION_TOKEN).digest("base64url");
const USER = { id: "u1", email: "a@b.test", name: "Ana", avatar_url: null };

type SharedRow = { id: string; name: string; kind: string; title: string; share_token: string };

function createEnv(shared: SharedRow | null = null) {
  const db = {
    prepare: (sql: string) => ({
      bind: (...values: unknown[]) => ({
        first: async () => {
          if (sql.includes("FROM sessions")) return values[0] === sessionHash ? USER : null;
          if (sql.includes("share_token")) return shared;
          return null;
        },
        run: async () => ({}),
        all: async () => ({ results: [] }),
      }),
    }),
  };
  const assets = {
    fetch: async (input: unknown) => {
      const raw = input instanceof Request ? input.url : String(input);
      const path = new URL(raw, APP).pathname;
      return new Response(SHELL, { headers: { "content-type": "text/html; charset=utf-8" } });
    },
  };
  return {
    env: {
      APP_URL: APP,
      SESSION_SECRET: "secret",
      DB: db,
      ASSETS: assets,
      BUCKET: { get: async () => undefined },
      JOBS: {},
      API_RATE_LIMITER: { limit: async () => ({ success: true }) },
      EXPORT_RATE_LIMITER: { limit: async () => ({ success: true }) },
    } as unknown as Env,
  };
}

const call = (request: Request, env: Env): Promise<Response> =>
  (worker.fetch as unknown as (request: Request, env: Env) => Promise<Response>)(request, env);

const token = "abcdefghij123456";

describe("shared pages", () => {
  it("serves the shell with Open Graph metadata for a live link", async () => {
    const { env } = createEnv({ id: "d1", name: "flow.dg", kind: "flow", title: "Order flow", share_token: token });
    const response = await call(new Request(new URL(`/s/${token}`, APP)), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.text();
    expect(body).toContain("<title>Order flow · dg</title>");
    expect(body).toContain('<meta property="og:title" content="Order flow">');
    expect(body).toContain(`<meta property="og:image" content="${APP}/s/${token}.png">`);
    expect(body).toContain(`<meta property="og:url" content="${APP}/s/${token}">`);
    expect(body).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(body).toContain('<meta name="robots" content="noindex">');
    expect(body).toContain('id="root"');
  });

  it("escapes diagram titles in text and metadata", async () => {
    const { env } = createEnv({ id: "d1", name: "flow.dg", kind: "flow", title: '<script>&"', share_token: token });
    const body = await (await call(new Request(new URL(`/s/${token}`, APP)), env)).text();
    expect(body).toContain('<title>&lt;script&gt;&amp;" · dg</title>');
    expect(body).toContain('<meta property="og:title" content="&lt;script>&amp;&quot;">');
  });

  it("does not disguise database failures as a missing share link", async () => {
    const { env } = createEnv();
    vi.spyOn(env.DB, "prepare").mockImplementation(() => { throw new Error("database unavailable"); });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await call(new Request(new URL(`/s/${token}`, APP)), env);
      expect(response.status).toBe(500);
    } finally {
      log.mockRestore();
    }
  });

  it("reports a missing shell as a build failure", async () => {
    const { env } = createEnv();
    vi.spyOn(env.ASSETS, "fetch").mockResolvedValue(new Response("missing", { status: 404 }));
    expect((await call(new Request(new URL(`/s/${token}`, APP)), env)).status).toBe(503);
  });

  it("supports HEAD for live and missing links", async () => {
    for (const shared of [null, { id: "d1", name: "flow.dg", kind: "flow", title: "Order flow", share_token: token }] as const) {
      const { env } = createEnv(shared);
      const response = await call(new Request(new URL(`/s/${token}`, APP), { method: "HEAD" }), env);
      expect(response.status).toBe(shared ? 200 : 404);
      expect(await response.text()).toBe("");
    }
  });

  it("answers an unknown link with 404", async () => {
    const { env } = createEnv();
    const response = await call(new Request(new URL(`/s/${token}`, APP)), env);
    expect(response.status).toBe(404);
    const body = await response.text();
    expect(body).toContain("<title>Link not found · dg</title>");
  });

  it("loads the app shell rather than a removed share asset", async () => {
    const { env } = createEnv({ id: "d1", name: "flow.dg", kind: "flow", title: "Order flow", share_token: token });
    const requests: string[] = [];
    const origFetch = (env.ASSETS as unknown as { fetch: (i: unknown) => Promise<Response> }).fetch;
    (env.ASSETS as unknown as { fetch: (i: unknown) => Promise<Response> }).fetch = async (input: unknown) => {
      const raw = input instanceof Request ? input.url : String(input);
      requests.push(new URL(raw, APP).pathname);
      return origFetch(input);
    };
    await call(new Request(new URL(`/s/${token}`, APP)), env);
    expect(requests).toContain("/index.html");
    expect(requests).not.toContain("/share");
  });
});
