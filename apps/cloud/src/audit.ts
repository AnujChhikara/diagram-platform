import { HttpError } from "./http.ts";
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
    console.error(JSON.stringify({ event: "audit.failed", actor: entry.actor, operation: entry.operation, resource: entry.resource, error: String(error) }));
  }
}

export async function checkIdempotency(env: Env, actor: string, key: unknown, operation: string, requestHash?: string): Promise<unknown | undefined> {
  const id = readKey(key);
  if (!id) return undefined;
  const row = await env.DB.prepare("SELECT result_json,request_hash FROM idempotency_keys WHERE actor = ? AND key = ? AND operation = ? AND expires_at > ?")
    .bind(actor, id, operation, Date.now()).first<{ result_json: string; request_hash: string | null }>();
  if (!row) return undefined;
  if (requestHash && row.request_hash && row.request_hash !== requestHash) throw new HttpError(409, "This idempotency key was already used for a different request. Use a new key.");
  try { return JSON.parse(row.result_json); } catch { throw new HttpError(409, "This retry receipt is unavailable. Read the diagram before retrying."); }
}

/** Include these statements in the SAME D1 batch as the source pointer and allowance update. */
export function idempotencyStatements(env: Env, actor: string, key: unknown, operation: string, resource: string, result: unknown, requestHash: string, candidate?: { id: string; key: string }): D1PreparedStatement[] {
  const id = readKey(key);
  if (!id) return [];
  const now = Date.now();
  const condition = candidate ? " WHERE EXISTS (SELECT 1 FROM diagrams WHERE id=? AND source_key=?)" : "";
  const insert = env.DB.prepare(`INSERT INTO idempotency_keys (actor,key,operation,resource,result_json,created_at,expires_at,request_hash) SELECT ?,?,?,?,?,?,?,?${condition}`);
  const values = [actor, id, operation, resource, JSON.stringify(result), now, now + IDEMPOTENCY_TTL_MS, requestHash];
  return [
    env.DB.prepare("DELETE FROM idempotency_keys WHERE expires_at<=?").bind(now),
    insert.bind(...values, ...(candidate ? [candidate.id, candidate.key] : [])),
  ];
}

export async function recordIdempotency(env: Env, actor: string, key: unknown, operation: string, resource: string, result: unknown, requestHash: string): Promise<void> {
  const statements = idempotencyStatements(env,actor,key,operation,resource,result,requestHash);
  if (!statements.length) return;
  try { await env.DB.batch(statements); }
  catch (error) {
    if (await checkIdempotency(env,actor,key,operation,requestHash) !== undefined) return;
    throw error;
  }
}
