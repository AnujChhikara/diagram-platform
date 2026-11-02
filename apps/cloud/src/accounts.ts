import type { Env, User } from './env.ts';
import { HttpError } from './http.ts';
import { MAX_DIAGRAMS_PER_SPACE, MAX_SOURCE_BYTES, MAX_WORKSPACE_SOURCE_BYTES } from './diagrams.ts';
import { isAdmin } from './auth.ts';

export function usageDay(now = Date.now()): { day: string; resetAt: number } {
  const day = new Date(now).toISOString().slice(0, 10);
  return { day, resetAt: Date.parse(`${day}T00:00:00.000Z`) + 86_400_000 };
}

export class AllowanceError extends HttpError {
  readonly retryAfter: number;
  constructor(kind: 'new diagrams' | 'saved edits', now = Date.now()) {
    const { resetAt } = usageDay(now);
    super(429, `Your daily allowance for ${kind} is used up. It resets at ${new Date(resetAt).toISOString()} (midnight UTC).`);
    this.retryAfter = Math.max(1, Math.ceil((resetAt - now) / 1000));
  }
}

export function writeError(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('allowance_new_diagrams')) throw new AllowanceError('new diagrams');
  if (message.includes('allowance_saved_edits')) throw new AllowanceError('saved edits');
  if (message.includes('diagram_write_conflict')) throw new HttpError(409, 'this workspace changed somewhere else; reload it before renaming');
  if (message.includes('workspace_source_bytes')) throw new HttpError(413, 'a workspace can hold up to 16 MiB of diagram source; remove files or reduce their size before saving');
  if (message.includes('workspace_full')) throw new HttpError(409, `a workspace can hold up to ${MAX_DIAGRAMS_PER_SPACE} diagrams`);
  if (message.includes('UNIQUE constraint failed: diagrams.space, diagrams.name')) throw new HttpError(409, 'a diagram with this name already exists');
  throw error;
}

export async function hasTeamAccess(env: Env, user: User): Promise<boolean> {
  const row = await env.DB.prepare(`SELECT p.team_workspaces
    FROM account_plans p
    WHERE p.id = COALESCE((SELECT plan_id FROM account_plan_assignments WHERE user_id = ?), 'free')`)
    .bind(user.id)
    .first<{ team_workspaces: number }>();
  return Boolean(row?.team_workspaces);
}

export async function requireTeamAccess(env: Env, user: User): Promise<void> {
  const allowed = await hasTeamAccess(env, user);
  if (!allowed) {
    throw new HttpError(403, 'team workspaces require a paid Contact plan');
  }
}

export async function accountSummary(env: Env, user: User) {
  const { day, resetAt } = usageDay();
  const unlimited = await isAdmin(env, user);
  // One statement gives a consistent snapshot of plan, usage and storage.
  const row = await env.DB.prepare(`SELECT p.id, p.name, p.team_workspaces, p.daily_new_diagrams, p.daily_saved_edits,
    COALESCE(u.new_diagrams, 0) AS new_diagrams, COALESCE(u.saved_edits, 0) AS saved_edits,
    (SELECT COUNT(*) FROM diagrams WHERE space = ?) AS diagrams,
    (SELECT COALESCE(SUM(size), 0) FROM diagrams WHERE space = ?) AS source_bytes
    FROM account_plans p LEFT JOIN account_daily_usage u ON u.user_id = ? AND u.day = ?
    WHERE p.id = COALESCE((SELECT plan_id FROM account_plan_assignments WHERE user_id = ?), 'free')`)
    .bind(`u:${user.id}`, `u:${user.id}`, user.id, day, user.id)
    .first<{ id: string; name: string; team_workspaces: number; daily_new_diagrams: number; daily_saved_edits: number; new_diagrams: number; saved_edits: number; diagrams: number; source_bytes: number }>();
  if (!row) throw new HttpError(500, 'account plan is unavailable');
  const allowance = (used: number, limit: number) => ({ used, limit, remaining: Math.max(0, limit - used) });
  return {
    user,
    plan: { id: row.id, name: row.name, teamWorkspaces: Boolean(row.team_workspaces) },
    usage: { day, resetAt, ...(unlimited ? { unlimited: true as const } : {}), newDiagrams: allowance(row.new_diagrams, row.daily_new_diagrams), savedEdits: allowance(row.saved_edits, row.daily_saved_edits) },
    storage: { diagrams: row.diagrams, sourceBytes: row.source_bytes, sourceBytesLimit: MAX_WORKSPACE_SOURCE_BYTES, diagramLimit: MAX_DIAGRAMS_PER_SPACE, sourceBytesPerDiagramLimit: MAX_SOURCE_BYTES },
  };
}
