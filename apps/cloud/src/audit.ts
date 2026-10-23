import type { Env } from "./env.ts";

export type AuditOperation = "create" | "update" | "rename" | "delete" | "share" | "preview" | "edit";
export type AuditResult = "success" | "conflict" | "unchanged" | "error";

export type AuditEntry = {
  actor: string;
  operation: AuditOperation;
  resource: string;
  space: string;
  revisionBefore: string | null;
  revisionAfter: string | null;
  result: AuditResult;
  idempotencyKey?: unknown;
  meta?: Record<string, unknown>;
};

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

function readKey(value: unknown): string | undefined {
  if (typeof value === "string" && value.length > 0 && value.length <= 128) return value;
  return undefined;
}

export async function auditWrite(env: Env, entry: AuditEntry): Promise<void> {
  try {
    await env.DB.prepare(
      "INSERT INTO audit_log (id, actor, operation, resource, space, revision_before, revision_after, result, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(
        crypto.randomUUID(),
        entry.actor,
        entry.operation,
        entry.resource,
        entry.space,
        entry.revisionBefore ?? null,
        entry.revisionAfter ?? null,
        entry.result,
        readKey(entry.idempotencyKey) ?? null,
        Date.now(),
      )
      .run();
  } catch (error) {
    console.error(JSON.stringify({ event: "audit.failed", entry, error: String(error) }));
  }
}

export async function checkIdempotency(env: Env, actor: string, key: unknown, operation: string): Promise<unknown | undefined> {
  const id = readKey(key);
  if (!id) return undefined;
  const row = await env.DB.prepare(
    "SELECT result_json FROM idempotency_keys WHERE actor = ? AND key = ? AND operation = ? AND expires_at > ?",
  )
    .bind(actor, id, operation, Date.now())
    .first<{ result_json: string }>();
  if (!row) return undefined;
  try {
    return JSON.parse(row.result_json);
  } catch {
    return undefined;
  }
}

export async function recordIdempotency(env: Env, actor: string, key: unknown, operation: string, resource: string, result: unknown): Promise<void> {
  const id = readKey(key);
  if (!id) return;
  const now = Date.now();
  try {
    await env.DB.prepare(
      "INSERT INTO idempotency_keys (actor, key, operation, resource, result_json, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(actor, id, operation, resource, JSON.stringify(result), now, now + IDEMPOTENCY_TTL_MS)
      .run();
  } catch (error) {
    console.error(JSON.stringify({ event: "idempotency.record.failed", actor, key: id, operation, error: String(error) }));
  }
}
