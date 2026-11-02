import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("../src/engine.ts", () => ({ renderPresetFile: vi.fn(), renderRaster: vi.fn(), svgFor: vi.fn(), thumbnailFor: vi.fn(), lightSvgFor: vi.fn(), themeSvgFor: vi.fn(), viewerPng: vi.fn() }));
import worker from "../src/index.ts";
import { database } from "./helpers/database.ts";
import { ADMIN_LOGIN_LOCK_MS } from "../src/admin-login-limit.ts";
import type { Env } from "../src/env.ts";

describe("persistent admin IP lockout", () => {
  let env: Env;
  let close: () => Promise<void>;
  beforeAll(async () => {
    const db = await database();
    env = db.env; close = db.close;
    env.ADMIN_EMAIL = "admin@example.test";
    env.ADMIN_PASSWORD = "test-only-admin-password";
  });
  afterAll(async () => close());
  const login = (ip: string, password = "wrong", extra: Record<string, string> = {}) => worker.fetch(new Request(`${env.APP_URL}/auth/login`, {
    method: "POST", headers: { origin: env.APP_URL, "content-type": "application/x-www-form-urlencoded", "CF-Connecting-IP": ip, ...extra },
    body: new URLSearchParams({ email: env.ADMIN_EMAIL!, password }),
  }), env);

  it("serves a same-origin form policy without accepting opaque or cross-site origins", async () => {
    const page = await worker.fetch(new Request(`${env.APP_URL}/auth/login`), env);
    expect(page.headers.get("referrer-policy")).toBe("same-origin");
    expect((await login("192.0.2.1", env.ADMIN_PASSWORD, { origin: "null" })).status).toBe(403);
    expect((await login("192.0.2.1", env.ADMIN_PASSWORD, { origin: "https://attacker.test" })).status).toBe(403);
    expect((await login("192.0.2.1", env.ADMIN_PASSWORD)).status).toBe(302);
  });

  it("locks the third failure for seven days, ignores forwarded spoofing, and isolates IPs", async () => {
    expect((await login("192.0.2.2")).status).toBe(401);
    expect((await login("192.0.2.2")).status).toBe(401);
    const third = await login("192.0.2.2");
    expect(third.status).toBe(429);
    expect(Number(third.headers.get("retry-after"))).toBeGreaterThan(604790);
    expect((await third.json() as { error: string }).error).toContain("3 incorrect attempts");
    expect((await login("192.0.2.2", env.ADMIN_PASSWORD, { "X-Forwarded-For": "192.0.2.99" })).status).toBe(429);
    expect((await login("192.0.2.3", env.ADMIN_PASSWORD)).status).toBe(302);
    // State lives in D1, so a fresh environment object retains the lock.
    const fresh = { ...env };
    const blocked = await worker.fetch(new Request(`${env.APP_URL}/auth/login`, { method: "POST", headers: { origin: env.APP_URL, "content-type": "application/json", "CF-Connecting-IP": "192.0.2.2" }, body: JSON.stringify({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD }) }), fresh);
    expect(blocked.status).toBe(429);
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + ADMIN_LOGIN_LOCK_MS + 1000);
    try { expect((await login("192.0.2.2", env.ADMIN_PASSWORD)).status).toBe(302); }
    finally { clock.mockRestore(); }
  });

  it("resets failures after a successful login before lockout", async () => {
    expect((await login("192.0.2.4")).status).toBe(401);
    expect((await login("192.0.2.4")).status).toBe(401);
    expect((await login("192.0.2.4", env.ADMIN_PASSWORD)).status).toBe(302);
    expect((await login("192.0.2.4")).status).toBe(401);
    expect((await login("192.0.2.4")).status).toBe(401);
  });

  it("counts simultaneous failures atomically", async () => {
    const responses = await Promise.all([login("192.0.2.5"), login("192.0.2.5"), login("192.0.2.5")]);
    expect(responses.map(r => r.status).sort()).toEqual([401, 401, 429]);
    expect((await login("192.0.2.5", env.ADMIN_PASSWORD)).status).toBe(429);
  });

  it("expires incomplete failure windows after seven days", async () => {
    expect((await login("192.0.2.6")).status).toBe(401);
    expect((await login("192.0.2.6")).status).toBe(401);
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + ADMIN_LOGIN_LOCK_MS + 1000);
    try { expect((await login("192.0.2.6")).status).toBe(401); }
    finally { clock.mockRestore(); }
  });
});
