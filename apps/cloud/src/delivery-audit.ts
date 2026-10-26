import type { Env } from "./env.ts";

export type DeliveryAuditOperation = "delivery-create" | "delivery-revoke" | "delivery-refresh" | "delivery-reissue";

export type DeliveryAuditContext = {
  deliveryId: string;
  snapshotId: string | null;
  audience: "private" | "public";
  generation: number;
  reason?: string;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SNAPSHOT_ID_RE = /^[\w-]{43}$/;

function isNonEmptyString(value: unknown, max = 128): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

export function normalizeDeliveryAuditContext(value: unknown): DeliveryAuditContext {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("invalid delivery audit context");
  const record = value as Record<string, unknown>;
  const allowed = new Set(["deliveryId", "snapshotId", "audience", "generation", "reason"]);
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) throw new Error("invalid delivery audit context key");
  }
  const deliveryId = record.deliveryId;
  const snapshotId = record.snapshotId;
  const audience = record.audience;
  const generation = record.generation;
  const reason = record.reason;
  if (typeof deliveryId !== "string" || !UUID_RE.test(deliveryId)) throw new Error("invalid deliveryId");
  if (snapshotId !== null && (typeof snapshotId !== "string" || !SNAPSHOT_ID_RE.test(snapshotId))) throw new Error("invalid snapshotId");
  if (audience !== "private" && audience !== "public") throw new Error("invalid audience");
  if (typeof generation !== "number" || !Number.isInteger(generation) || generation < 1) throw new Error("invalid generation");
  if (reason !== undefined && reason !== "revoked") throw new Error("invalid reason");
  const context: DeliveryAuditContext = {
    deliveryId,
    snapshotId: snapshotId as string | null,
    audience,
    generation,
  };
  if (reason !== undefined) context.reason = reason as string;
  return context;
}

export function deliveryAuditContextJson(value: unknown): string {
  const context = normalizeDeliveryAuditContext(value);
  const ordered: Record<string, unknown> = {
    deliveryId: context.deliveryId,
    snapshotId: context.snapshotId,
    audience: context.audience,
    generation: context.generation,
  };
  if (context.reason !== undefined) ordered.reason = context.reason;
  return JSON.stringify(ordered);
}

export function deliveryAuditStatement(
  env: Env,
  input: {
    actor: string;
    operation: DeliveryAuditOperation;
    resource: string;
    space: string;
    result: "success";
    context: unknown;
    idempotencyKey?: string;
    createdAt?: number;
  },
): ReturnType<Env["DB"]["prepare"]> {
  const contextJson = deliveryAuditContextJson(input.context);
  const createdAt = input.createdAt ?? Date.now();
  return env.DB.prepare(
    "INSERT INTO audit_log (id, actor, operation, resource, space, revision_before, revision_after, result, idempotency_key, created_at, context_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(
    crypto.randomUUID(),
    input.actor,
    input.operation,
    input.resource,
    input.space,
    null,
    null,
    input.result,
    input.idempotencyKey ?? null,
    createdAt,
    contextJson,
  );
}
