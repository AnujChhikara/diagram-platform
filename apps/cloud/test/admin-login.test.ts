import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("../src/engine.ts", () => ({
  renderPresetFile: vi.fn(async () => ({ bytes: new Uint8Array([1]), contentType: "image/png" })),
  renderRaster: vi.fn(async () => ({ bytes: new Uint8Array([1]), contentType: "image/png" })),
  svgFor: vi.fn(),
  thumbnailFor: vi.fn(),
  lightSvgFor: vi.fn(),
  themeSvgFor: vi.fn(),
  viewerPng: vi.fn(async () => new Uint8Array([1])),
}));
import worker from "../src/index.ts";
import { database } from "./helpers/database.ts";
import { adminConfigured, adminLogin, currentUser, isAdmin, adminSubject } from "../src/auth.ts";
import { createDiagram } from "../src/diagrams.ts";
import { bearerUser, createToken } from "../src/tokens.ts";
import { sha256 } from "../src/crypto.ts";
import { accountSummary } from "../src/accounts.ts";
import type { Env, User } from "../src/env.ts";

describe("personal admin login", () => {
  let env: Env;
  let close: () => Promise<void>;
  const adminEmail = "admin@example.test";
  const adminPassword = "correct horse battery staple";

  beforeAll(async () => {
    const db = await database();
    env = db.env;
    close = db.close;
    // Set this suite's origin without changing shared fixtures.
    (env as any).APP_URL = "http://localhost:5173";
    (env as any).ADMIN_EMAIL = adminEmail;
    (env as any).ADMIN_PASSWORD = adminPassword;
  });

  afterAll(async () => await close?.());

  it("is disabled when either env var is absent", async () => {
    const savedEmail = (env as any).ADMIN_EMAIL;
    delete (env as any).ADMIN_EMAIL;
    expect(adminConfigured(env)).toBe(false);
    const request = new Request("http://localhost:5173/auth/login", {
      method: "POST",
      headers: { origin: "http://localhost:5173", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ email: "x", password: "y" }),
    });
    await expect(adminLogin(request, env)).rejects.toMatchObject({ status: 404 });
    (env as any).ADMIN_EMAIL = savedEmail;
    expect(adminConfigured(env)).toBe(true);
  });

  it("rejects wrong credentials without revealing which field failed", async () => {
    const request = new Request("http://localhost:5173/auth/login", {
      method: "POST",
      headers: { origin: "http://localhost:5173", "content-type": "application/json" },
      body: JSON.stringify({ email: adminEmail, password: "wrong" }),
    });
    await expect(adminLogin(request, env)).rejects.toMatchObject({ status: 401 });
  });

  it("logs the admin in and creates a secure session", async () => {
    const request = new Request("http://localhost:5173/auth/login", {
      method: "POST",
      headers: { origin: "http://localhost:5173", "content-type": "application/json" },
      body: JSON.stringify({ email: adminEmail.toUpperCase(), password: adminPassword, returnTo: "/diagrams" }),
    });
    const response = await adminLogin(request, env);
    expect(response.status).toBe(302);
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("HttpOnly");
    const sessionRequest = new Request("http://localhost:5173/api/me", { headers: { cookie: cookie.split(";")[0]! } });
    const user = await currentUser(sessionRequest, env);
    expect(user?.email).toBe(adminEmail);
    expect(user?.isAdmin).toBe(true);
    expect(await isAdmin(env, user)).toBe(true);
  });

  it("does not grant admin to a Google-style account with the same email", async () => {
    const second = await database();
    const dbEnv = second.env;
    (dbEnv as any).ADMIN_EMAIL = adminEmail;
    (dbEnv as any).ADMIN_PASSWORD = adminPassword;
    const user: User = { id: "oauth-same-email", email: adminEmail, name: "OAuth", avatarUrl: null };
    await dbEnv.DB.prepare("INSERT INTO users (id, google_sub, email, created_at, last_login_at) VALUES (?,?,?,?,0)").bind(user.id, "google:123", user.email, Date.now()).run();
    const sessionToken = "session-token-for-oauth";
    await dbEnv.DB.prepare("INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?,?,?,?)").bind(await (await import("../src/crypto.ts")).sha256(sessionToken), user.id, Date.now(), Date.now() + 100000).run();
    const request = new Request("http://localhost:5173/api/me", { headers: { cookie: `dg_session=${sessionToken}` } });
    const resolved = await currentUser(request, dbEnv);
    expect(resolved?.email).toBe(adminEmail);
    expect(resolved?.isAdmin).toBe(false);
    expect(await isAdmin(dbEnv, resolved)).toBe(false);
    await dbEnv.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id).run();
    await second.close();
  });

  it("carries admin authority into MCP bearer tokens", async () => {
    const admin = await env.DB.prepare("SELECT id FROM users WHERE google_sub = ?").bind(await adminSubject(env)).first<{ id: string }>();
    const token = await createToken(env, { id: admin!.id, email: adminEmail, name: "Administrator", avatarUrl: null, isAdmin: true }, "admin token");
    const request = new Request("http://localhost:5173/mcp", { headers: { authorization: `Bearer ${token.token}` } });
    const resolved = await bearerUser(request, env);
    expect(resolved?.isAdmin).toBe(true);

    const bob: User = { id: "bob", email: "bob@example.test", name: "Bob", avatarUrl: null };
    await env.DB.prepare("INSERT OR IGNORE INTO users (id, google_sub, email, created_at, last_login_at) VALUES (?,?,?,?,0)").bind(bob.id, bob.id, bob.email, Date.now()).run();
    const bobToken = await createToken(env, bob, "bob token");
    const bobResolved = await bearerUser(new Request("http://localhost:5173/mcp", { headers: { authorization: `Bearer ${bobToken.token}` } }), env);
    expect(bobResolved?.isAdmin).toBe(false);
  });

  it("exempts the admin from daily diagram allowances", async () => {
    const admin = await env.DB.prepare("SELECT id FROM users WHERE google_sub = ?").bind(await adminSubject(env)).first<{ id: string }>();
    await env.DB.prepare("UPDATE account_plans SET daily_new_diagrams = 0, daily_saved_edits = 0 WHERE id = 'free'").run();
    // admin user has no plan assignment; default free plan now has zero allowance
    const adminUser: User = { id: admin!.id, email: adminEmail, name: "Administrator", avatarUrl: null, isAdmin: true };
    const created = await createDiagram(env, adminUser, `u:${admin!.id}`, "admin.dg", "flow", undefined);
    expect(created.name).toBe("admin.dg");
    expect((await accountSummary(env, adminUser)).usage.unlimited).toBe(true);

    const ordinary: User = { id: "ordinary", email: "ordinary@example.test", name: "Ordinary", avatarUrl: null };
    await env.DB.prepare("INSERT OR IGNORE INTO users (id, google_sub, email, created_at, last_login_at) VALUES (?,?,?,?,0)").bind(ordinary.id, ordinary.id, ordinary.email, Date.now()).run();
    await expect(createDiagram(env, ordinary, `u:${ordinary.id}`, "ordinary.dg", "flow", undefined)).rejects.toMatchObject({ status: 429 });
  });

  async function loginCookie(target = env, returnTo?: unknown): Promise<string> {
    const response = await worker.fetch(new Request(`${target.APP_URL}/auth/login`, {
      method: "POST",
      headers: { origin: target.APP_URL, "content-type": "application/json" },
      body: JSON.stringify({ email: adminEmail, password: adminPassword, returnTo }),
    }), target);
    return (response.headers.get("set-cookie") ?? "").split(";")[0]!;
  }

  async function ordinaryCookie(target: Env, id: string): Promise<string> {
    await target.DB.prepare("INSERT INTO users (id, google_sub, email, created_at, last_login_at) VALUES (?, ?, ?, 0, 0)").bind(id, id, `${id}@example.test`).run();
    const token = `ordinary-session-${id}`;
    await target.DB.prepare("INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
      .bind(await sha256(token), id, Date.now(), Date.now() + 60_000).run();
    return `dg_session=${token}`;
  }

  it("handles the configured login page and rejects whitespace-only admin email", async () => {
    expect((await worker.fetch(new Request(`${env.APP_URL}/auth/login`), env)).status).toBe(200);
    const page = await (await worker.fetch(new Request(`${env.APP_URL}/auth/login`), env)).text();
    expect(page).toContain('autocomplete="username"');
    expect(page).toContain('autocomplete="current-password"');
    const saved = env.ADMIN_EMAIL;
    (env as any).ADMIN_EMAIL = "   ";
    expect(adminConfigured(env)).toBe(false);
    expect((await worker.fetch(new Request(`${env.APP_URL}/auth/login`), env)).status).toBe(404);
    (env as any).ADMIN_EMAIL = saved;
    const password = env.ADMIN_PASSWORD;
    delete (env as any).ADMIN_PASSWORD;
    expect(adminConfigured(env)).toBe(false);
    expect((await worker.fetch(new Request(`${env.APP_URL}/auth/login`), env)).status).toBe(404);
    (env as any).ADMIN_PASSWORD = password;
  });

  it("keeps login brute-force and same-origin checks routed and unconditional", async () => {
    const cookie = await loginCookie();
    env.API_RATE_LIMITER = { limit: async () => ({ success: true }) };
    env.AUTH_RATE_LIMITER = { limit: async () => ({ success: false }) };
    const throttled = await worker.fetch(new Request(`${env.APP_URL}/auth/login`, {
      method: "POST", headers: { cookie, origin: env.APP_URL, "content-type": "application/json" },
      body: JSON.stringify({ email: adminEmail, password: "wrong" }),
    }), env);
    expect(throttled.status).toBe(429);
    env.AUTH_RATE_LIMITER = { limit: async () => ({ success: true }) };
    const crossOrigin = await worker.fetch(new Request(`${env.APP_URL}/auth/login`, {
      method: "POST", headers: { cookie, origin: "https://attacker.test", "content-type": "application/json" },
      body: JSON.stringify({ email: adminEmail, password: adminPassword }),
    }), env);
    expect(crossOrigin.status).toBe(403);
  });

  it("treats non-string returnTo as the safe default", async () => {
    const response = await worker.fetch(new Request(`${env.APP_URL}/auth/login`, {
      method: "POST", headers: { origin: env.APP_URL, "content-type": "application/json" },
      body: JSON.stringify({ email: adminEmail, password: adminPassword, returnTo: { path: "//attacker.test" } }),
    }), env);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/editor");
  });

  it("does not trust a client isAdmin field when ordinary quota is exhausted", async () => {
    const cookie = await ordinaryCookie(env, "forged-admin");
    await env.DB.prepare("UPDATE account_plans SET daily_new_diagrams = 0 WHERE id = 'free'").run();
    const response = await worker.fetch(new Request(`${env.APP_URL}/api/diagrams`, {
      method: "POST", headers: { cookie, origin: env.APP_URL, "content-type": "application/json" },
      body: JSON.stringify({ isAdmin: true, name: "forged.dg", source: 'flow\nstep a "A"' }),
    }), env);
    expect(response.status).toBe(429);
    await env.DB.prepare("UPDATE account_plans SET daily_new_diagrams = 20 WHERE id = 'free'").run();
  });

  it("retains the stable admin account while credential rotation revokes old cookie and token", async () => {
    const cookie = await loginCookie();
    const sessionRequest = () => new Request(`${env.APP_URL}/api/me`, { headers: { cookie } });
    const first = await currentUser(sessionRequest(), env);
    expect(first?.isAdmin).toBe(true);
    const diagram = await createDiagram(env, first!, `u:${first!.id}`, "rotation-data.dg", 'flow\nstep a "A"');
    const token = await createToken(env, first!, "rotation token");
    const oldBearer = () => new Request(`${env.APP_URL}/mcp`, { headers: { authorization: `Bearer ${token.token}` } });
    expect((await bearerUser(oldBearer(), env))?.isAdmin).toBe(true);

    const configuredPassword = env.ADMIN_PASSWORD;
    delete (env as any).ADMIN_PASSWORD;
    expect(await currentUser(sessionRequest(), env)).toBeUndefined();
    expect(await bearerUser(oldBearer(), env)).toBeUndefined();
    (env as any).ADMIN_PASSWORD = configuredPassword;
    (env as any).ADMIN_PASSWORD = "rotated password";
    expect(await currentUser(sessionRequest(), env)).toBeUndefined();
    expect(await bearerUser(oldBearer(), env)).toBeUndefined();
    const freshResponse = await adminLogin(new Request(`${env.APP_URL}/auth/login`, {
      method: "POST", headers: { origin: env.APP_URL, "content-type": "application/json" },
      body: JSON.stringify({ email: adminEmail, password: "rotated password" }),
    }), env);
    const freshCookie = freshResponse.headers.get("set-cookie")!.split(";")[0]!;
    const fresh = await currentUser(new Request(`${env.APP_URL}/api/me`, { headers: { cookie: freshCookie } }), env);
    expect(fresh?.id).toBe(first!.id);
    expect(await env.DB.prepare("SELECT id FROM diagrams WHERE id = ? AND user_id = ?").bind(diagram.id, fresh!.id).first()).not.toBeNull();
    (env as any).ADMIN_PASSWORD = adminPassword;
  });

  it("exempts routed admin requests from product IP/export counters but not ordinary clients", async () => {
    const cookie = await loginCookie();
    const ordinary = await ordinaryCookie(env, "ip-limited-user");
    env.API_RATE_LIMITER = { limit: async ({ key }) => ({ success: key.startsWith("http:") }) };
    env.EXPORT_RATE_LIMITER = { limit: async () => ({ success: false }) };
    const adminRender = await worker.fetch(new Request(`${env.APP_URL}/api/render`, {
      method: "POST", headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ files: { "rate.dg": 'flow\nstep a "A"' }, entry: "rate.dg" }),
    }), env);
    expect(adminRender.status).toBe(200);
    const adminExport = await worker.fetch(new Request(`${env.APP_URL}/api/png`, {
      method: "POST", headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ files: { "rate.dg": 'flow\nstep a "A"' }, entry: "rate.dg" }),
    }), env);
    expect(adminExport.status).not.toBe(429);
    expect((await worker.fetch(new Request(`${env.APP_URL}/api/render`, { method: "POST", headers: { cookie: ordinary }, body: "{}" }), env)).status).toBe(429);
    expect((await worker.fetch(new Request(`${env.APP_URL}/api/png`, { method: "POST", headers: { cookie: ordinary }, body: "{}" }), env)).status).toBe(429);
    env.API_RATE_LIMITER = { limit: async () => ({ success: true }) };
    env.EXPORT_RATE_LIMITER = { limit: async () => ({ success: false }) };
    const adminExportRoute = await worker.fetch(new Request(`${env.APP_URL}/api/export-preview`, {
      method: "POST", headers: { cookie, origin: env.APP_URL, "content-type": "application/json" }, body: "{}",
    }), env);
    expect(adminExportRoute.status).not.toBe(429);
    const ordinaryExportRoute = await worker.fetch(new Request(`${env.APP_URL}/api/export-preview`, {
      method: "POST", headers: { cookie: ordinary, origin: env.APP_URL, "content-type": "application/json" }, body: "{}",
    }), env);
    expect(ordinaryExportRoute.status).toBe(429);
  });

  it("enforces zero daily quotas on ordinary MCP JSON-RPC writes while allowing admin create and edit", async () => {
    const adminCookie = await loginCookie();
    const admin = await currentUser(new Request(`${env.APP_URL}/api/me`, { headers: { cookie: adminCookie } }), env);
    const adminToken = await createToken(env, admin!, "MCP admin");
    const ordinary: User = { id: "mcp-ordinary", email: "mcp-ordinary@example.test", name: "Ordinary", avatarUrl: null };
    await env.DB.prepare("INSERT INTO users (id, google_sub, email, created_at, last_login_at) VALUES (?, ?, ?, 0, 0)").bind(ordinary.id, ordinary.id, ordinary.email).run();
    const ordinaryToken = await createToken(env, ordinary, "MCP ordinary");
    await env.DB.prepare("UPDATE account_plans SET daily_new_diagrams = 0, daily_saved_edits = 0 WHERE id = 'free'").run();

    const rpc = async (token: string, id: number, name: string, args: Record<string, unknown>) => {
      const response = await worker.fetch(new Request(`${env.APP_URL}/mcp`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-protocol-version": "2025-03-26" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } }),
      }), env);
      return { status: response.status, body: await response.json() as { result?: { isError?: boolean; content?: { text?: string }[] } } };
    };
    const create = await rpc(adminToken.token, 1, "write_diagram", { name: "mcp-admin.dg", source: 'flow\nstep a "A"\nstep b "B"\na -> b' });
    expect(create.status).toBe(200);
    expect(create.body.result?.isError).not.toBe(true);
    const adminRow = await env.DB.prepare("SELECT id FROM diagrams WHERE user_id = ? AND name = ?").bind(admin!.id, "mcp-admin.dg").first<{ id: string }>();
    expect(adminRow).not.toBeNull();
    const written = JSON.parse(create.body.result!.content![0]!.text!) as { revision: string };
    const edit = await rpc(adminToken.token, 2, "edit_diagram", { diagramId: adminRow!.id, expectedRevision: written.revision, operations: [{ op: "set_label", id: "a", label: "Start" }] });
    expect(edit.status).toBe(200);
    expect(edit.body.result?.isError).not.toBe(true);

    const ordinaryCreate = await rpc(ordinaryToken.token, 3, "write_diagram", { name: "mcp-ordinary.dg", source: 'flow\nstep a "A"' });
    expect(ordinaryCreate.status).toBe(200);
    expect(ordinaryCreate.body.result?.isError).toBe(true);
    expect(ordinaryCreate.body.result?.content?.[0]?.text).toContain("daily allowance for new diagrams");
    (env as any).ADMIN_PASSWORD = adminPassword;
  });
});
