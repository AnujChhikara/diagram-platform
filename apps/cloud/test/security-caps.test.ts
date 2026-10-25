import { createRequire } from "node:module";
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createToken } from "../src/tokens.ts";
import { acceptInvite, createInvite, createTeam, removeMember, setMemberRole } from "../src/teams.ts";
import { devLogin } from "../src/auth.ts";
import { sha256 } from "../src/crypto.ts";
import type { Env, User } from "../src/env.ts";

const require = createRequire(realpathSync(resolve(__dirname, "../node_modules/wrangler/package.json")));
const { Miniflare } = require("miniflare");
let runtime: { dispose(): Promise<void> };
let env: Env;
const user = (id: string): User => ({ id, email: `${id}@example.test`, name: id, avatarUrl: null });
async function seed(id: string): Promise<User> {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id,google_sub,email,created_at,last_login_at) VALUES (?,?,?,0,0)").bind(id, id, `${id}@example.test`),
    env.DB.prepare("INSERT OR REPLACE INTO account_plan_assignments (user_id, plan_id) VALUES (?, ?)").bind(id, "contact")
  ]);
  return user(id);
}
async function total(table: string, where: string, ...values: unknown[]): Promise<number> {
  return (await env.DB.prepare(`SELECT COUNT(*) AS total FROM ${table} WHERE ${where}`).bind(...values).first<{ total: number }>())!.total;
}
function expectCap(results: PromiseSettledResult<unknown>[], successes: number): void {
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(successes);
  for (const result of results) if (result.status === "rejected") expect(result.reason.status).toBe(409);
}

beforeAll(async () => {
  const mf = new Miniflare({ workers: [{ config: {
    name: "security-caps", compatibilityDate: "2026-10-01", env: { DB: { type: "d1", id: "security" } },
    manifest: { mainModule: "index.js", modules: { "index.js": { type: "esm", contents: 'export default {fetch(){return new Response("ok")}}' } } },
  } }] });
  runtime = mf;
  env = { DB: await mf.getD1Database("DB"), APP_URL: "http://localhost:5173", JOBS: { send: async () => {}, sendBatch: async () => {} } } as unknown as Env;
  for (const name of readdirSync(resolve(__dirname, "../migrations")).filter((name) => name.endsWith(".sql")).sort()) {
    const sql = readFileSync(resolve(__dirname, "../migrations", name), "utf8");
    for (const statement of sql.replace(/^\s*--.*$/gm, "").match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?:[^;]+;)/g) ?? []) await env.DB.prepare(statement).run();
  }
});
afterAll(async () => runtime?.dispose());

describe("security cardinality limits on real D1", () => {
  it("rejects oversized developer login forms before reading all input", async () => {
    await expect(devLogin(new Request("http://localhost:5173/auth/dev", { method: "POST", headers: { origin: "http://localhost:5173" }, body: new URLSearchParams({ return: "x".repeat(17000) }) }), env)).rejects.toMatchObject({ status: 413 });
  });
  it("blocks cross-site developer login and accepts the localhost twin origin", async () => {
    const request = (origin: string) => new Request("http://localhost:5173/auth/dev", {
      method: "POST",
      headers: { origin },
      body: new URLSearchParams({ return: "/editor" }),
    });
    await expect(devLogin(request("https://attacker.test"), env)).rejects.toMatchObject({ status: 403 });
    const response = await devLogin(request("http://127.0.0.1:5173"), env);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/editor");
  });
  it("enforces token caps even when creates race", async () => {
    const owner = await seed("tokens");
    expectCap(await Promise.allSettled(Array.from({ length: 24 }, (_, i) => createToken(env, owner, `Token ${i}`))), 20);
    expect(await total("api_tokens", "user_id = ?", owner.id)).toBe(20);
  });

  it("enforces team membership caps even when team creates race", async () => {
    const owner = await seed("teams");
    expectCap(await Promise.allSettled(Array.from({ length: 24 }, (_, i) => createTeam(env, owner, `Team ${i}`))), 20);
    expect(await total("teams", "created_by = ?", owner.id)).toBe(20);
  });

  it("caps active invites and removes expired invites during creation", async () => {
    const owner = await seed("invites");
    const team = await createTeam(env, owner, "Invites");
    expectCap(await Promise.allSettled(Array.from({ length: 24 }, () => createInvite(env, owner, team.id, "viewer"))), 20);
    await env.DB.prepare("UPDATE team_invites SET expires_at = 0 WHERE team_id = ?").bind(team.id).run();
    await createInvite(env, owner, team.id, "viewer");
    expect(await total("team_invites", "team_id = ?", team.id)).toBe(1);
  });

  it("caps team members atomically and applies user team caps to invitations", async () => {
    const owner = await seed("member-owner");
    const team = await createTeam(env, owner, "Members");
    const invited = await createInvite(env, owner, team.id, "viewer");
    for (let i = 0; i < 98; i++) {
      const member = await seed(`member-${i}`);
      await env.DB.prepare("INSERT INTO team_members VALUES (?,?, 'viewer',0)").bind(team.id, member.id).run();
    }
    const candidates = await Promise.all(Array.from({ length: 4 }, (_, i) => seed(`candidate-${i}`)));
    expectCap(await Promise.allSettled(candidates.map((candidate) => acceptInvite(env, invited.token, candidate))), 1);
    expect(await total("team_members", "team_id = ?", team.id)).toBe(100);
    const full = await seed("full-user");
    for (let i = 0; i < 20; i++) await createTeam(env, full, `Full ${i}`);
    const another = await createTeam(env, owner, "Other");
    const invite = await createInvite(env, owner, another.id, "viewer");
    await expect(acceptInvite(env, invite.token, full)).rejects.toMatchObject({ status: 409 });
  });

  it("keeps a last owner through concurrent demotions/removals and permits team cascade deletion", async () => {
    const first = await seed("owner-a");
    const second = await seed("owner-b");
    const team = await createTeam(env, first, "Owners");
    await env.DB.prepare("INSERT INTO team_members VALUES (?,?,'owner',0)").bind(team.id, second.id).run();
    const results = await Promise.allSettled([
      setMemberRole(env, first, team.id, first.id, "viewer"),
      removeMember(env, second, team.id, second.id),
    ]);
    expectCap(results, 1);
    expect(await total("team_members", "team_id = ? AND role = 'owner'", team.id)).toBe(1);
    await env.DB.prepare("DELETE FROM teams WHERE id = ?").bind(team.id).run();
    expect(await total("team_members", "team_id = ?", team.id)).toBe(0);
  });

  it("expires old login sessions and keeps at most twenty usable sessions", async () => {
    const login = () => devLogin(new Request("http://localhost:5173/auth/dev", { method: "POST", headers: { origin: "http://localhost:5173" }, body: new URLSearchParams({ return: "/" }) }), env);
    await login();
    const dev = await env.DB.prepare("SELECT id FROM users WHERE google_sub = 'dev:local'").first<{ id: string }>();
    await env.DB.prepare("INSERT INTO sessions VALUES (?,?,0,0)").bind(await sha256("expired"), dev!.id).run();
    for (let i = 0; i < 24; i++) await login();
    expect(await total("sessions", "user_id = ?", dev!.id)).toBe(20);
    expect(await total("sessions", "user_id = ? AND expires_at <= ?", dev!.id, Date.now())).toBe(0);
  });
});
