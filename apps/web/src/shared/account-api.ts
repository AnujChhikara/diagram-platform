import type { Account } from "./cloud.ts";

export type DailyAllowance = { used: number; limit: number; remaining: number };
export type AccountSummary = {
  user: Account;
  plan: { id: string; name: string; teamWorkspaces?: boolean };
  usage: { day: string; resetAt: number; unlimited?: true; newDiagrams: DailyAllowance; savedEdits: DailyAllowance };
  storage: { diagrams: number; sourceBytes: number; sourceBytesLimit?: number; diagramLimit: number; sourceBytesPerDiagramLimit: number };
};

export class AccountError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
function count(value: unknown): value is number { return Number.isSafeInteger(value) && (value as number) >= 0; }
function text(value: unknown): value is string { return typeof value === "string" && value.length > 0; }
function nullableText(value: unknown): boolean { return value === null || typeof value === "string"; }
function allowance(value: unknown): boolean {
  return object(value) && count(value.used) && count(value.limit) && count(value.remaining) && value.remaining === Math.max(0, value.limit - value.used);
}
function summary(value: unknown): value is AccountSummary {
  if (!object(value)) return false;
  const { user, plan, usage, storage } = value;
  return object(user) && text(user.id) && text(user.email) && nullableText(user.name) && nullableText(user.avatarUrl) &&
    object(plan) && text(plan.id) && text(plan.name) && (plan.teamWorkspaces === undefined || typeof plan.teamWorkspaces === "boolean") &&
    object(usage) && (usage.unlimited === undefined || usage.unlimited === true) && typeof usage.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(usage.day) &&
    Number.isFinite(Date.parse(`${usage.day}T00:00:00Z`)) && new Date(`${usage.day}T00:00:00Z`).toISOString().slice(0, 10) === usage.day && count(usage.resetAt) && usage.resetAt > 0 && usage.resetAt === Date.parse(`${usage.day}T00:00:00Z`) + 86_400_000 &&
    allowance(usage.newDiagrams) && allowance(usage.savedEdits) &&
    object(storage) && count(storage.diagrams) && count(storage.sourceBytes) && (storage.sourceBytesLimit === undefined || count(storage.sourceBytesLimit)) && count(storage.diagramLimit) && count(storage.sourceBytesPerDiagramLimit);
}

/** Identity comes from the session cookie; this endpoint never takes a user id. */
export async function fetchAccount(signal?: AbortSignal): Promise<AccountSummary> {
  const response = await fetch("/api/account", { credentials: "same-origin", headers: { accept: "application/json" }, signal });
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) throw new AccountError(object(body) && typeof body.error === "string" ? body.error : `Could not load your account (${response.status})`, response.status);
  if (!summary(body)) throw new AccountError("The server sent an unreadable account. Please try again.");
  return body;
}
