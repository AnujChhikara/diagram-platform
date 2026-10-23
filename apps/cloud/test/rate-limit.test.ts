import { describe, expect, it } from "vitest";
import { limitPublicRequest, type RateLimits } from "../src/rate-limit.ts";

function limits(api: boolean, exports: boolean): RateLimits {
  return {
    API_RATE_LIMITER: { limit: async () => ({ success: api }) },
    EXPORT_RATE_LIMITER: { limit: async () => ({ success: exports }) },
  };
}

function request(path: string, method = "POST", ip = "192.0.2.1", forwarded = "203.0.113.1"): Request {
  return new Request(`https://diagrams.madebetter.dev${path}`, {
    method,
    headers: { "CF-Connecting-IP": ip, "X-Forwarded-For": forwarded },
  });
}

describe("public compute rate limits", () => {
  it.each(["/api/render", "/api/format", "/api/mermaid", "/api/import", "/api/import-mermaid"])("refuses exhausted requests to %s with a retry interval", async (path) => {
    const response = await limitPublicRequest(request(path), limits(false, true));
    expect(response?.status).toBe(429);
    expect(response?.headers.get("retry-after")).toBe("60");
  });

  it("lets rendering continue while only the export allowance is exhausted", async () => {
    expect(await limitPublicRequest(request("/api/render"), limits(true, false))).toBeUndefined();
  });

  it.each(["/api/file", "/api/png"])("uses the export allowance for %s", async (path) => {
    expect((await limitPublicRequest(request(path), limits(true, false)))?.status).toBe(429);
  });

  it.each(["/s/abcdefghijklmnop.svg", "/s/abcdefghijklmnop.png"])("limits shared downloads at %s", async (path) => {
    expect((await limitPublicRequest(request(path, "GET"), limits(true, false)))?.status).toBe(429);
  });

  it.each(["/editor.html", "/api/health", "/api/me", "/api/diagrams", "/auth/google", "/s/abcdefghijklmnop"])("leaves non-compute requests to %s available", async (path) => {
    expect(await limitPublicRequest(request(path, "GET"), limits(false, false))).toBeUndefined();
  });

  it("shares a client's allowance across rendering routes and ignores spoofed forwarding headers", async () => {
    const counts = new Map<string, number>();
    const env: RateLimits = {
      API_RATE_LIMITER: {
        limit: async ({ key }) => {
          const count = (counts.get(key) ?? 0) + 1;
          counts.set(key, count);
          return { success: count <= 2 };
        },
      },
      EXPORT_RATE_LIMITER: { limit: async () => ({ success: true }) },
    };
    expect(await limitPublicRequest(request("/api/render"), env)).toBeUndefined();
    expect(await limitPublicRequest(request("/api/format"), env)).toBeUndefined();
    expect((await limitPublicRequest(request("/api/render", "POST", "192.0.2.1", "203.0.113.99"), env))?.status).toBe(429);
    expect(await limitPublicRequest(request("/api/render", "POST", "192.0.2.2"), env)).toBeUndefined();
  });
});

describe("HEAD downloads and account bursts", () => {
  it("also limits HEAD image requests before expensive rendering", async () => {
    expect((await limitPublicRequest(request("/s/abcdefghijklmnop.png", "HEAD"), limits(true,false)))?.status).toBe(429);
  });
});
