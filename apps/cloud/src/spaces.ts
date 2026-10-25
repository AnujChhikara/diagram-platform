import { requireTeamAccess } from "./accounts.ts";
import type { Env, User } from "./env.ts";
import { HttpError } from "./http.ts";

export type Role = "owner" | "editor" | "viewer";
export type Need = "read" | "write" | "manage";

const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };
const NEEDS: Record<Need, number> = { read: 0, write: 1, manage: 2 };
const SPACE = /^(u|t):([0-9a-z-]{1,64})$/;

export function personalSpace(user: User): string {
  return `u:${user.id}`;
}

export function teamSpace(teamId: string): string {
  return `t:${teamId}`;
}

export function teamOf(space: string): string | undefined {
  return space.startsWith("t:") ? space.slice(2) : undefined;
}

export function readSpace(value: unknown, user: User): string {
  if (value === undefined || value === null || value === "") return personalSpace(user);
  if (typeof value !== "string" || !SPACE.test(value)) throw new HttpError(400, "unknown workspace");
  return value;
}

export async function roleIn(env: Env, user: User, space: string): Promise<Role | undefined> {
  if (space === personalSpace(user)) return "owner";
  const team = teamOf(space);
  if (!team) return undefined;
  const row = await env.DB.prepare(
    "SELECT m.role FROM team_members m JOIN account_plans p ON p.id = COALESCE((SELECT plan_id FROM account_plan_assignments WHERE user_id = m.user_id), 'free') WHERE m.team_id = ? AND m.user_id = ? AND p.team_workspaces = 1"
  ).bind(team, user.id).first<{ role: Role }>();
  return row?.role;
}

export function allows(role: Role | undefined, need: Need): boolean {
  return role !== undefined && RANK[role] >= NEEDS[need];
}

export async function requireRole(env: Env, user: User, space: string, need: Need): Promise<Role> {
  if (teamOf(space)) {
    await requireTeamAccess(env, user);
  }
  const role = await roleIn(env, user, space);
  if (!role) throw new HttpError(404, "workspace not found");
  if (!allows(role, need)) throw new HttpError(403, need === "manage" ? "only a team owner can do this" : "viewers can look but not change anything; ask an owner for editor access");
  return role;
}
