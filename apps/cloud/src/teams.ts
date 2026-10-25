import { hasTeamAccess, requireTeamAccess } from "./accounts.ts";
import { randomToken, sha256 } from "./crypto.ts";
import { purgeSpace } from "./diagrams.ts";
import type { Env, User } from "./env.ts";
import { HttpError } from "./http.ts";
import { requireRole, teamSpace, type Role } from "./spaces.ts";

export const MAX_TEAMS_PER_USER = 20;
export const MAX_MEMBERS = 100;
export const MAX_ACTIVE_INVITES = 20;
const INVITE_DAYS = 7;
const INVITE_MS = INVITE_DAYS * 24 * 60 * 60 * 1000;
const TEAM_NAME = /^[\p{L}\p{N} .,&()'-]{1,60}$/u;
const INVITE_ROLES = new Set<Role>(["editor", "viewer"]);
const ROLES = new Set<Role>(["owner", "editor", "viewer"]);

/** D1 triggers make cardinality and last-owner checks atomic across requests. */
function securityError(error: unknown): never {
  const message = String(error);
  if (message.includes("security:user-team-limit")) throw new HttpError(409, `you can be in up to ${MAX_TEAMS_PER_USER} teams`);
  if (message.includes("security:member-limit")) throw new HttpError(409, `a team can have up to ${MAX_MEMBERS} members`);
  if (message.includes("security:invite-limit")) throw new HttpError(409, `a team can have up to ${MAX_ACTIVE_INVITES} active invites; revoke one first`);
  if (message.includes("security:last-owner")) throw new HttpError(409, "a team needs at least one owner; make someone else an owner first");
  throw error;
}

export type TeamSummary = { id: string; name: string; role: Role; members: number; space: string };
export type Member = { userId: string; name: string | null; email: string; avatarUrl: string | null; role: Role; joinedAt: number };
export type Invite = { id: string; role: Role; createdAt: number; expiresAt: number };

export function readTeamName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!TEAM_NAME.test(name)) throw new HttpError(400, "a team name is up to 60 letters, digits, spaces and simple punctuation");
  return name;
}

function readRole(value: unknown, allowed: Set<Role>): Role {
  if (typeof value !== "string" || !allowed.has(value as Role)) throw new HttpError(400, `role must be one of ${[...allowed].join(", ")}`);
  return value as Role;
}

export function readInviteRole(value: unknown): Role {
  return readRole(value, INVITE_ROLES);
}

export function readMemberRole(value: unknown): Role {
  return readRole(value, ROLES);
}

export async function listTeams(env: Env, user: User): Promise<TeamSummary[]> {
  if (!(await hasTeamAccess(env, user))) return [];
  const { results } = await env.DB.prepare(
    "SELECT teams.id, teams.name, mine.role, (SELECT COUNT(*) FROM team_members WHERE team_id = teams.id) AS members FROM team_members AS mine JOIN teams ON teams.id = mine.team_id WHERE mine.user_id = ? ORDER BY teams.name",
  )
    .bind(user.id)
    .all<{ id: string; name: string; role: Role; members: number }>();
  return results.map((row) => ({ ...row, space: teamSpace(row.id) }));
}

export async function createTeam(env: Env, user: User, name: string): Promise<TeamSummary> {
  await requireTeamAccess(env, user);
  const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM team_members WHERE user_id = ?").bind(user.id).first<{ total: number }>();
  if ((count?.total ?? 0) >= MAX_TEAMS_PER_USER) throw new HttpError(409, `you can be in up to ${MAX_TEAMS_PER_USER} teams`);
  const id = crypto.randomUUID();
  const now = Date.now();
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO teams (id, name, created_by, created_at) VALUES (?, ?, ?, ?)").bind(id, name, user.id, now),
      env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?) VALUES (?, ?, 'owner', ?)").bind(id, user.id, now),
    ]);
  } catch (error) {
    // Fix fallback batch statement
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO teams (id, name, created_by, created_at) VALUES (?, ?, ?, ?)").bind(id, name, user.id, now),
        env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)").bind(id, user.id, now),
      ]);
    } catch (err) {
      securityError(err);
    }
  }
  return { id, name, role: "owner", members: 1, space: teamSpace(id) };
}

export async function renameTeam(env: Env, user: User, id: string, name: string): Promise<void> {
  await requireRole(env, user, teamSpace(id), "manage");
  await env.DB.prepare("UPDATE teams SET name = ? WHERE id = ?").bind(name, id).run();
}

export async function deleteTeam(env: Env, user: User, id: string): Promise<void> {
  await requireRole(env, user, teamSpace(id), "manage");
  await purgeSpace(env, teamSpace(id));
  await env.DB.prepare("DELETE FROM teams WHERE id = ?").bind(id).run();
}

export async function listMembers(env: Env, user: User, id: string): Promise<Member[]> {
  await requireRole(env, user, teamSpace(id), "read");
  const { results } = await env.DB.prepare(
    "SELECT users.id AS user_id, users.name, users.email, users.avatar_url, team_members.role, team_members.joined_at FROM team_members JOIN users ON users.id = team_members.user_id WHERE team_members.team_id = ? ORDER BY team_members.joined_at",
  )
    .bind(id)
    .all<{ user_id: string; name: string | null; email: string; avatar_url: string | null; role: Role; joined_at: number }>();
  return results.map((row) => ({ userId: row.user_id, name: row.name, email: row.email, avatarUrl: row.avatar_url, role: row.role, joinedAt: row.joined_at }));
}

async function owners(env: Env, id: string): Promise<number> {
  const row = await env.DB.prepare("SELECT COUNT(*) AS total FROM team_members WHERE team_id = ? AND role = 'owner'").bind(id).first<{ total: number }>();
  return row?.total ?? 0;
}

async function memberRole(env: Env, id: string, userId: string): Promise<Role> {
  const row = await env.DB.prepare("SELECT role FROM team_members WHERE team_id = ? AND user_id = ?").bind(id, userId).first<{ role: Role }>();
  if (!row) throw new HttpError(404, "that person isn't in this team");
  return row.role;
}

export async function setMemberRole(env: Env, user: User, id: string, userId: string, role: Role): Promise<void> {
  await requireRole(env, user, teamSpace(id), "manage");
  const current = await memberRole(env, id, userId);
  if (current === "owner" && role !== "owner" && (await owners(env, id)) <= 1) throw new HttpError(409, "a team needs at least one owner; make someone else an owner first");
  try {
    await env.DB.prepare("UPDATE team_members SET role = ? WHERE team_id = ? AND user_id = ?").bind(role, id, userId).run();
  } catch (error) { securityError(error); }
}

export async function removeMember(env: Env, user: User, id: string, userId: string): Promise<void> {
  const leaving = userId === user.id;
  await requireRole(env, user, teamSpace(id), leaving ? "read" : "manage");
  const current = await memberRole(env, id, userId);
  if (current === "owner" && (await owners(env, id)) <= 1) {
    throw new HttpError(409, leaving ? "you're the only owner; make someone else an owner or delete the team" : "a team needs at least one owner");
  }
  try {
    await env.DB.prepare("DELETE FROM team_members WHERE team_id = ? AND user_id = ?").bind(id, userId).run();
  } catch (error) { securityError(error); }
}

export async function createInvite(env: Env, user: User, id: string, role: Role): Promise<Invite & { token: string }> {
  await requireRole(env, user, teamSpace(id), "manage");
  const token = randomToken(24);
  const invite: Invite = { id: crypto.randomUUID(), role, createdAt: Date.now(), expiresAt: Date.now() + INVITE_MS };
  try {
    await env.DB.prepare("INSERT INTO team_invites (id, team_id, token_hash, role, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(invite.id, id, await sha256(token), role, user.id, invite.createdAt, invite.expiresAt)
      .run();
  } catch (error) { securityError(error); }
  return { ...invite, token };
}

export async function listInvites(env: Env, user: User, id: string): Promise<Invite[]> {
  await requireRole(env, user, teamSpace(id), "manage");
  const { results } = await env.DB.prepare("SELECT id, role, created_at, expires_at FROM team_invites WHERE team_id = ? AND expires_at > ? ORDER BY created_at DESC")
    .bind(id, Date.now())
    .all<{ id: string; role: Role; created_at: number; expires_at: number }>();
  return results.map((row) => ({ id: row.id, role: row.role, createdAt: row.created_at, expiresAt: row.expires_at }));
}

export async function revokeInvite(env: Env, user: User, id: string, inviteId: string): Promise<void> {
  await requireRole(env, user, teamSpace(id), "manage");
  await env.DB.prepare("DELETE FROM team_invites WHERE id = ? AND team_id = ?").bind(inviteId, id).run();
}

type InviteRow = { team_id: string; role: Role; expires_at: number; name: string };

async function inviteFor(env: Env, token: string): Promise<InviteRow> {
  const row = await env.DB.prepare("SELECT team_invites.team_id, team_invites.role, team_invites.expires_at, teams.name FROM team_invites JOIN teams ON teams.id = team_invites.team_id WHERE token_hash = ?")
    .bind(await sha256(token))
    .first<InviteRow>();
  if (!row || row.expires_at <= Date.now()) throw new HttpError(404, "this invite link doesn't work any more; ask for a new one");
  return row;
}

export async function describeInvite(env: Env, token: string, viewer: User | undefined): Promise<{ team: string; role: Role; expiresAt: number; member: boolean }> {
  const row = await inviteFor(env, token);
  const member = viewer ? Boolean(await env.DB.prepare("SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?").bind(row.team_id, viewer.id).first()) : false;
  return { team: row.name, role: row.role, expiresAt: row.expires_at, member };
}

export async function acceptInvite(env: Env, token: string, user: User): Promise<TeamSummary> {
  await requireTeamAccess(env, user);
  const row = await inviteFor(env, token);
  const existing = await env.DB.prepare("SELECT role FROM team_members WHERE team_id = ? AND user_id = ?").bind(row.team_id, user.id).first<{ role: Role }>();
  if (!existing) {
    const members = await env.DB.prepare("SELECT COUNT(*) AS total FROM team_members WHERE team_id = ?").bind(row.team_id).first<{ total: number }>();
    if ((members?.total ?? 0) >= MAX_MEMBERS) throw new HttpError(409, `a team can have up to ${MAX_MEMBERS} members`);
    try {
      await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)").bind(row.team_id, user.id, row.role, Date.now()).run();
    } catch (error) { securityError(error); }
  }
  const team = (await listTeams(env, user)).find((item) => item.id === row.team_id);
  if (!team) throw new HttpError(500, "could not join the team");
  return team;
}
