import type { Env, User } from "./env.ts";
import { HttpError } from "./http.ts";
import { access, sourceRevision, type DiagramRow } from "./diagrams.ts";
import { readSnapshotIdentity } from "./render-snapshots.ts";
import { readPublicationLabel } from "./publications.ts";
import { deliveryAccess } from "./delivery-policy.ts";
import { sha256, randomToken, base64url, fromBase64url } from "./crypto.ts";
import { readDeliveryKeyring, encryptDeliveryToken, decryptDeliveryToken } from "./delivery-crypto.ts";
import { checkIdempotency, idempotencyStatements } from "./audit.ts";
import { deliveryAuditStatement, deliveryAuditContextJson } from "./delivery-audit.ts";
import { readSvgSource } from "@dg/export/source";
import { trackDeliveryCandidate, isDeliveryArtifactReferenced, markDeliveryCleanupCompleted, markDeliveryCleanupFailed, claimDeliveryCandidate, drainDeliveryCleanup, reconcileCompletedCandidate } from "./delivery-cleanup.ts";

export type ManagedDelivery = {
  id: string;
  diagramId: string;
  space: string;
  label: string;
  destinationType: "website";
  revisionPolicy: "pinned";
  snapshotId: string | null;
  audience: "private" | "public";
  lifecycle: "active" | "revoked" | "expired";
  deliveryState: "current" | "stale" | "unknown" | "permission-denied";
  generation: number;
  revision: string;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  refreshedAt: number;
  expiresAt: number | null;
};

type ManagedRow = {
  id: string;
  diagram_id: string;
  space: string;
  created_by: string;
  snapshot_id: string | null;
  snapshot_revision: string;
  renderer_version: string;
  label: string;
  audience: "private" | "public";
  lifecycle: "active" | "revoked";
  generation: number;
  created_at: number;
  updated_at: number;
  refreshed_at: number;
  expires_at: number | null;
  artifact_key: string | null;
  artifact_sha256: string | null;
  artifact_byte_count: number | null;
  token_hash: string | null;
  token_envelope: string | null;
  parent_share_hash: string | null;
};

function throwStatus(status: number, message: string): never {
  throw new HttpError(status, message);
}

async function resolveBody(value: unknown): Promise<unknown> {
  if (typeof value === "function") return await (value as () => Promise<unknown>)();
  return value;
}

function readRequestKey(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.length < 1 || value.length > 128) throw new HttpError(400, "idempotencyKey must be 1 to 128 characters");
  return value;
}

type CreateInput = {
  snapshotId: string;
  label: string;
  audience: "private" | "public";
  acknowledgePublic?: boolean;
  expectedRevision: string;
  expiresInDays?: number;
  idempotencyKey?: string;
};

function readCreateInput(value: unknown): CreateInput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new HttpError(400, "managed delivery body must be an object");
  const allowed = ["snapshotId", "label", "audience", "acknowledgePublic", "expectedRevision", "expiresInDays", "idempotencyKey"];
  const keys = Object.keys(value);
  if (keys.some((key) => !allowed.includes(key))) throw new HttpError(400, "managed delivery body has an unknown field");
  const input = value as Record<string, unknown>;
  const snapshotId = input.snapshotId;
  if (typeof snapshotId !== "string" || !/^[\w-]{43}$/.test(snapshotId)) throw new HttpError(400, "snapshotId must be a frozen capture id");
  const label = readPublicationLabel(input.label);
  let acknowledgePublic: boolean | undefined;
  if (input.acknowledgePublic !== undefined) {
    if (typeof input.acknowledgePublic !== "boolean") throw new HttpError(400, "acknowledgePublic must be a boolean");
    acknowledgePublic = input.acknowledgePublic;
  }
  let audience: "private" | "public" = "private";
  if (input.audience !== undefined) {
    if (input.audience !== "private" && input.audience !== "public") throw new HttpError(400, "audience must be private or public");
    audience = input.audience as "private" | "public";
  }
  if (audience === "public") {
    if (acknowledgePublic !== true) throw new HttpError(400, "public managed delivery requires acknowledgePublic");
  } else if (acknowledgePublic === true) {
    throw new HttpError(400, "acknowledgePublic is only for public managed deliveries");
  }
  const expectedRevision = input.expectedRevision;
  if (typeof expectedRevision !== "string" || expectedRevision.length === 0 || expectedRevision.length > 4096) throw new HttpError(400, "expectedRevision is required");
  let expiresInDays: number | undefined;
  if (input.expiresInDays !== undefined) {
    if (typeof input.expiresInDays !== "number" || !Number.isInteger(input.expiresInDays) || input.expiresInDays < 1 || input.expiresInDays > 30) throw new HttpError(400, "expiresInDays must be an integer from 1 to 30");
    expiresInDays = input.expiresInDays;
  }
  const idempotencyKey = readRequestKey(input.idempotencyKey);
  return { snapshotId, label, audience, acknowledgePublic, expectedRevision, expiresInDays, idempotencyKey };
}

type RevokeInput = {
  expectedGeneration: number;
  idempotencyKey?: string;
};

function readRevokeInput(value: unknown): RevokeInput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new HttpError(400, "revoke body must be an object");
  const allowed = ["expectedGeneration", "idempotencyKey"];
  const keys = Object.keys(value);
  if (keys.some((key) => !allowed.includes(key))) throw new HttpError(400, "revoke body has an unknown field");
  const input = value as Record<string, unknown>;
  const expectedGeneration = input.expectedGeneration;
  if (typeof expectedGeneration !== "number" || !Number.isInteger(expectedGeneration) || expectedGeneration < 1) throw new HttpError(400, "expectedGeneration must be a positive integer");
  const idempotencyKey = readRequestKey(input.idempotencyKey);
  return { expectedGeneration, idempotencyKey };
}

function mapError(error: unknown): never {
  const message = String(error);
  if (message.includes("managed-delivery:diagram-total-limit")) throw new HttpError(409, "a diagram can have at most 200 managed deliveries");
  if (message.includes("managed-delivery:diagram-active-limit")) throw new HttpError(409, "a diagram can have at most 20 non-expired active managed deliveries");
  if (message.includes("managed-delivery:workspace-storage-limit")) throw new HttpError(413, "workspace managed delivery artifact storage limit reached");
  if (message.includes("managed-delivery:snapshot-pinned")) throw new HttpError(409, "this frozen capture is pinned by an active managed delivery");
  if (message.includes("managed-delivery:candidate-not-pending")) throw new HttpError(409, "this managed delivery artifact is no longer available");
  if (message.includes("managed-delivery:no-reactivation")) throw new HttpError(409, "a revoked managed delivery cannot be reactivated");
  if (message.includes("diagram_write_conflict")) throw new HttpError(409, "this diagram changed somewhere else; reload it before publishing");
  throw (error instanceof Error ? error : new Error(message));
}

export async function cleanupCandidate(env: Env, deliveryId: string, artifactKey: string): Promise<void> {
  // Fence the candidate before any R2 mutation so a late API commit cannot reference a deleted object.
  const cleanupId = await claimDeliveryCandidate(env, artifactKey);
  if (cleanupId) {
    try {
      await env.BUCKET.delete(artifactKey);
      await markDeliveryCleanupCompleted(env, cleanupId, true);
    } catch (error) {
      await markDeliveryCleanupFailed(env, cleanupId, error);
    }
    return;
  }
  // Reconcile a completed tombstone if a late upload materialized after cleanup.
  await reconcileCompletedCandidate(env, artifactKey);
}

async function readSnapshotSvg(env: Env, diagramId: string, snapshotId: string): Promise<{ svg: string; bytes: number }> {
  const record = await env.DB.prepare("SELECT storage_key FROM render_snapshots WHERE id = ? AND diagram_id = ?").bind(snapshotId, diagramId).first<{ storage_key: string }>();
  if (!record) throw new HttpError(409, "A fresh server-captured manifest is required.");
  const object = await env.BUCKET.get(record.storage_key);
  if (!object) throw new HttpError(410, "This frozen capture is no longer available.");
  if (object.size > 8 * 1024 * 1024) throw new HttpError(413, "This frozen capture exceeds the 8 MiB snapshot budget.");
  const text = await object.text();
  let data: { svg?: unknown };
  try {
    data = JSON.parse(text) as { svg?: unknown };
  } catch {
    throw new HttpError(409, "A fresh server-captured manifest is required.");
  }
  if (typeof data.svg !== "string") throw new HttpError(409, "A fresh server-captured manifest is required.");
  if (readSvgSource(data.svg) !== undefined) throw new HttpError(409, "A fresh server-captured manifest is required.");
  const bytes = new TextEncoder().encode(data.svg).length;
  if (bytes === 0 || bytes > 8 * 1024 * 1024) throw new HttpError(413, "managed delivery artifact exceeds the 8 MiB limit");
  return { svg: data.svg, bytes };
}

async function activeNonexpiredCount(env: Env, diagramId: string): Promise<number> {
  const row = await env.DB.prepare("SELECT COUNT(*) AS count FROM managed_deliveries WHERE diagram_id = ? AND lifecycle = 'active' AND (expires_at IS NULL OR expires_at > ?)").bind(diagramId, Date.now()).first<{ count: number }>();
  return row?.count ?? 0;
}

async function totalCount(env: Env, diagramId: string): Promise<number> {
  const row = await env.DB.prepare("SELECT COUNT(*) AS count FROM managed_deliveries WHERE diagram_id = ?").bind(diagramId).first<{ count: number }>();
  return row?.count ?? 0;
}

async function chargedBytes(env: Env, space: string): Promise<number> {
  const row = await env.DB.prepare("SELECT COALESCE(SUM(artifact_byte_count), 0) AS total FROM managed_deliveries WHERE space = ?").bind(space).first<{ total: number }>();
  return row?.total ?? 0;
}

function expiredLifecycle(row: ManagedRow): ManagedDelivery["lifecycle"] {
  if (row.lifecycle === "revoked") return "revoked";
  if (row.expires_at !== null && row.expires_at <= Date.now()) return "expired";
  return "active";
}

async function toManagedDelivery(env: Env, row: ManagedRow, viewer?: User): Promise<ManagedDelivery> {
  const manifest = row.snapshot_id ? await readSnapshotIdentity(env, row.diagram_id, row.snapshot_id) : null;
  let deliveryState: ManagedDelivery["deliveryState"] = "unknown";
  if (manifest && row.snapshot_revision && row.renderer_version) {
    const result = await deliveryAccess(env, {
      creatorId: row.created_by,
      diagramId: row.diagram_id,
      space: row.space,
      snapshotRevision: row.snapshot_revision,
      capturedRendererVersion: row.renderer_version,
      manifest,
      audience: row.audience,
      viewer,
      parentShareHash: row.parent_share_hash,
    });
    if (result.allowed) deliveryState = result.state;
    else deliveryState = result.state;
  }
  return {
    id: row.id,
    diagramId: row.diagram_id,
    space: row.space,
    label: row.label,
    destinationType: "website",
    revisionPolicy: "pinned",
    snapshotId: row.snapshot_id,
    audience: row.audience,
    lifecycle: expiredLifecycle(row),
    deliveryState,
    generation: row.generation,
    revision: await sha256(row.snapshot_revision),
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    refreshedAt: row.refreshed_at,
    expiresAt: row.expires_at,
  };
}

export async function createManagedDelivery(env: Env, user: User, diagramId: string, value: unknown | (() => Promise<unknown>)): Promise<ManagedDelivery> {
  const diagramRow = await access(env, user, diagramId, "write");
  const body = await resolveBody(value);
  const input = readCreateInput(body);

  const requestHash = await sha256(JSON.stringify([diagramId, input.snapshotId, input.label, input.audience, input.expectedRevision, input.expiresInDays ?? null]));

  // Authorized strict-body receipt replay before mutable CAS/capture/quota/R2.
  if (input.idempotencyKey) {
    const cached = await checkIdempotency(env, user.id, input.idempotencyKey, "delivery-create", requestHash);
    if (cached !== undefined) {
      const deliveryId = (cached as { deliveryId: string }).deliveryId;
      return getManagedDelivery(env, user, deliveryId);
    }
  }

  if (input.expectedRevision !== sourceRevision(diagramRow)) throw new HttpError(409, "this diagram changed somewhere else; reload it before publishing");

  const manifest = await readSnapshotIdentity(env, diagramId, input.snapshotId);
  if (!manifest) throw new HttpError(409, "A fresh server-captured manifest is required.");

  const snap = await env.DB.prepare("SELECT revision, renderer_version FROM render_snapshots WHERE id = ? AND diagram_id = ?").bind(input.snapshotId, diagramId).first<{ revision: string; renderer_version: string }>();
  if (!snap) throw new HttpError(409, "A fresh server-captured manifest is required.");

  const parentShareHash = input.audience === "public"
    ? (diagramRow.share_token ? await sha256(diagramRow.share_token) : null)
    : null;

  // Create all dependency policy before any private capture bytes read/copy.
  const depResult = await deliveryAccess(env, {
    creatorId: user.id,
    diagramId,
    space: diagramRow.space,
    snapshotRevision: snap.revision,
    capturedRendererVersion: snap.renderer_version,
    manifest,
    audience: input.audience,
    viewer: user,
    parentShareHash,
  });
  if (!depResult.allowed) {
    if (depResult.state === "permission-denied") throw new HttpError(403, "forbidden");
    throw new HttpError(409, "A fresh server-captured manifest is required.");
  }

  const now = Date.now();
  const expiryDays = input.audience === "public" ? (input.expiresInDays ?? 7) : input.expiresInDays;
  const expiresAt = expiryDays ? now + expiryDays * 86400000 : null;

  const total = await totalCount(env, diagramId);
  if (total >= 200) throw new HttpError(409, "a diagram can have at most 200 managed deliveries");
  const activeCount = await activeNonexpiredCount(env, diagramId);
  if (activeCount >= 20) throw new HttpError(409, "a diagram can have at most 20 non-expired active managed deliveries");

  let deliveryKeyring: Awaited<ReturnType<typeof readDeliveryKeyring>> | undefined;
  if (input.audience === "public") {
    deliveryKeyring = await readDeliveryKeyring(env);
  }

  const { svg, bytes } = await readSnapshotSvg(env, diagramId, input.snapshotId);
  const charged = await chargedBytes(env, diagramRow.space);
  if (charged + bytes > 64 * 1024 * 1024) throw new HttpError(413, "workspace managed delivery artifact storage limit reached");

  const id = crypto.randomUUID();
  const artifactKey = `renders/${diagramId}/deliveries/${id}/${crypto.randomUUID()}.svg`;
  const artifactSha = await sha256(svg);

  let publicTokenHash: string | null = null;
  let publicTokenEnvelope: string | null = null;
  if (input.audience === "public") {
    const rawToken = randomToken(32);
    const envelope = await encryptDeliveryToken(deliveryKeyring!, rawToken, { publicationId: id, diagramId });
    publicTokenHash = await sha256(rawToken);
    publicTokenEnvelope = JSON.stringify(envelope);
  }
  const candidateCleanupId = await trackDeliveryCandidate(env, artifactKey, id, "candidate");
  try {
    await env.BUCKET.put(artifactKey, svg, { httpMetadata: { contentType: "image/svg+xml" } });
  } catch (error) {
    await cleanupCandidate(env, id, artifactKey);
    throw error;
  }

  try {
    const current = await access(env, user, diagramId, "write");
    if (sourceRevision(current) !== input.expectedRevision) throw new HttpError(409, "this diagram changed somewhere else; reload it before publishing");
    if (input.audience === "public" && current.share_token !== diagramRow.share_token) throw new HttpError(409, "this diagram changed somewhere else; reload it before publishing");
    const manifestAgain = await readSnapshotIdentity(env, diagramId, input.snapshotId);
    if (!manifestAgain) throw new HttpError(409, "A fresh server-captured manifest is required.");
    // Recheck dependency policy after heavy work.
    const depAgain = await deliveryAccess(env, {
      creatorId: user.id,
      diagramId,
      space: current.space,
      snapshotRevision: snap.revision,
      capturedRendererVersion: snap.renderer_version,
      manifest: manifestAgain,
      audience: input.audience,
      viewer: user,
      parentShareHash,
    });
    if (!depAgain.allowed) {
      if (depAgain.state === "permission-denied") throw new HttpError(403, "forbidden");
      throw new HttpError(409, "A fresh server-captured manifest is required.");
    }
  } catch (error) {
    await cleanupCandidate(env, id, artifactKey);
    throw error;
  }

  const guard = crypto.randomUUID();
  const createdAt = now;
  const statements = [
    env.DB.prepare(
      `INSERT INTO diagram_write_guards(id, valid) VALUES (?, CASE WHEN
        (SELECT COUNT(*) FROM diagrams WHERE id = ? AND space = ?) = 1
        AND (SELECT COALESCE(source_key, 'users/' || user_id || '/diagrams/' || id || '/v' || version || '.dg') FROM diagrams WHERE id = ?) = ?
        AND EXISTS (SELECT 1 FROM render_snapshots WHERE id = ? AND diagram_id = ? AND dependency_manifest IS NOT NULL)
        AND (? <> 'public' OR (SELECT share_token FROM diagrams WHERE id = ?) = ?)
        AND EXISTS (SELECT 1 FROM delivery_cleanup WHERE id = ? AND status = 'pending' AND artifact_key = ?)
      THEN 1 ELSE 0 END)`,
    ).bind(guard, diagramId, diagramRow.space, diagramId, input.expectedRevision, input.snapshotId, diagramId, input.audience, diagramId, diagramRow.share_token, candidateCleanupId, artifactKey),
    env.DB.prepare(
      `INSERT INTO managed_deliveries (id, diagram_id, space, created_by, snapshot_id, snapshot_revision, renderer_version, label, audience, lifecycle, generation, created_at, updated_at, refreshed_at, expires_at, artifact_key, artifact_sha256, artifact_byte_count, token_hash, token_envelope, parent_share_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id, diagramId, diagramRow.space, user.id, input.snapshotId, snap.revision, snap.renderer_version, input.label,
      input.audience, createdAt, createdAt, createdAt, expiresAt, artifactKey, artifactSha, bytes,
      publicTokenHash, publicTokenEnvelope, parentShareHash,
    ),
    deliveryAuditStatement(env, {
      actor: user.id,
      operation: "delivery-create",
      resource: id,
      space: diagramRow.space,
      result: "success",
      context: { deliveryId: id, snapshotId: input.snapshotId, audience: input.audience, generation: 1 },
      idempotencyKey: input.idempotencyKey,
      createdAt,
    }),
    ...idempotencyStatements(env, user.id, input.idempotencyKey, "delivery-create", id, { deliveryId: id }, requestHash),
    env.DB.prepare("DELETE FROM diagram_write_guards WHERE id = ?").bind(guard),
  ];

  try {
    await env.DB.batch(statements);
    await markDeliveryCleanupCompleted(env, candidateCleanupId).catch(() => {});
  } catch (error) {
    // Defer candidate cleanup to guarded drain; immediate deletion can race a committed reference.
    if (input.idempotencyKey) {
      try {
        const cached = await checkIdempotency(env, user.id, input.idempotencyKey, "delivery-create", requestHash);
        if (cached !== undefined) {
          const deliveryId = (cached as { deliveryId: string }).deliveryId;
          return getManagedDelivery(env, user, deliveryId);
        }
      } catch (err) {
        if (err instanceof HttpError && err.status === 409) throw err;
      }
    }
    mapError(error);
  }

  return getManagedDelivery(env, user, id);
}

export async function listManagedDeliveries(env: Env, user: User, diagramId: string, options?: { cursor?: string; limit?: number }): Promise<{ items: ManagedDelivery[]; nextCursor?: string }> {
  await access(env, user, diagramId, "read");
  const limit = Math.min(Math.max(options?.limit ?? 5, 1), 5);
  const binds: unknown[] = [diagramId];
  let sql = "SELECT * FROM managed_deliveries WHERE diagram_id = ?";
  let cursorCreatedAt: number | undefined;
  let cursorId: string | undefined;
  if (options?.cursor) {
    const idx = options.cursor.indexOf(":");
    if (idx > 0) {
      const n = Number(options.cursor.slice(0, idx));
      const id = options.cursor.slice(idx + 1);
      if (Number.isFinite(n) && id.length > 0) {
        cursorCreatedAt = n;
        cursorId = id;
      }
    }
  }
  if (cursorCreatedAt !== undefined && cursorId) {
    sql += " AND (created_at < ? OR (created_at = ? AND id < ?))";
    binds.push(cursorCreatedAt, cursorCreatedAt, cursorId);
  }
  sql += " ORDER BY created_at DESC, id DESC LIMIT ?";
  binds.push(limit);
  const { results } = await env.DB.prepare(sql).bind(...binds).all<ManagedRow>();
  const items = await Promise.all(results.map((row) => toManagedDelivery(env, row, user)));
  const nextCursor = results.length === limit ? `${results[results.length - 1]!.created_at}:${results[results.length - 1]!.id}` : undefined;
  return { items, nextCursor };
}

export async function getManagedDelivery(env: Env, user: User, id: string): Promise<ManagedDelivery> {
  const row = await env.DB.prepare("SELECT * FROM managed_deliveries WHERE id = ?").bind(id).first<ManagedRow>();
  if (!row) throw new HttpError(404, "managed delivery not found");
  await access(env, user, row.diagram_id, "read");
  return toManagedDelivery(env, row, user);
}

export async function revokeManagedDelivery(env: Env, user: User, id: string, value: unknown | (() => Promise<unknown>)): Promise<ManagedDelivery> {
  const row = await env.DB.prepare("SELECT * FROM managed_deliveries WHERE id = ?").bind(id).first<ManagedRow>();
  if (!row) throw new HttpError(404, "managed delivery not found");
  await access(env, user, row.diagram_id, "write");

  const body = await resolveBody(value);
  const input = readRevokeInput(body);

  const requestHash = await sha256(JSON.stringify([id, input.expectedGeneration]));

  // Authorized strict-body receipt replay before mutable generation check.
  if (input.idempotencyKey) {
    const cached = await checkIdempotency(env, user.id, input.idempotencyKey, "delivery-revoke", requestHash);
    if (cached !== undefined) {
      const deliveryId = (cached as { deliveryId: string }).deliveryId;
      return getManagedDelivery(env, user, deliveryId);
    }
  }

  if (input.expectedGeneration !== row.generation) throw new HttpError(409, "stale managed delivery generation");

  const now = Date.now();
  const newGeneration = row.generation + 1;
  const guard = crypto.randomUUID();
  const statements: any[] = [
    env.DB.prepare(
      `INSERT INTO diagram_write_guards(id, valid) VALUES (?, CASE WHEN
        (SELECT COUNT(*) FROM managed_deliveries WHERE id = ? AND generation = ?) = 1
        AND (SELECT COUNT(*) FROM diagrams WHERE id = ? AND space = ?) = 1
      THEN 1 ELSE 0 END)`,
    ).bind(guard, id, row.generation, row.diagram_id, row.space),
    env.DB.prepare(
      "UPDATE managed_deliveries SET lifecycle = 'revoked', generation = ?, updated_at = ?, artifact_key = NULL, artifact_sha256 = NULL, artifact_byte_count = NULL WHERE id = ? AND generation = ?",
    ).bind(newGeneration, now, id, row.generation),
  ];
  if (row.artifact_key) {
    statements.push(env.DB.prepare(
      `INSERT INTO delivery_cleanup (id, artifact_key, delivery_id, reason, created_at, eligible_at, status)
       VALUES (?, ?, ?, 'revoked', ?, ?, 'pending')`,
    ).bind(crypto.randomUUID(), row.artifact_key, id, now, now));
  }
  statements.push(deliveryAuditStatement(env, {
      actor: user.id,
      operation: "delivery-revoke",
      resource: id,
      space: row.space,
      result: "success",
      context: { deliveryId: id, snapshotId: row.snapshot_id, audience: row.audience, generation: newGeneration, reason: "revoked" },
      idempotencyKey: input.idempotencyKey,
      createdAt: now,
    }),
    ...idempotencyStatements(env, user.id, input.idempotencyKey, "delivery-revoke", id, { deliveryId: id }, requestHash),
    env.DB.prepare("DELETE FROM diagram_write_guards WHERE id = ?").bind(guard),
  );

  try {
    await env.DB.batch(statements);
  } catch (error) {
    if (input.idempotencyKey) {
      try {
        const cached = await checkIdempotency(env, user.id, input.idempotencyKey, "delivery-revoke", requestHash);
        if (cached !== undefined) {
          const deliveryId = (cached as { deliveryId: string }).deliveryId;
          return getManagedDelivery(env, user, deliveryId);
        }
      } catch (err) {
        if (err instanceof HttpError && err.status === 409) throw err;
      }
    }
    mapError(error);
  }

  if (row.artifact_key) {
    try {
      await env.BUCKET.delete(row.artifact_key);
      await env.DB.prepare("UPDATE delivery_cleanup SET status = 'completed', completed_at = ? WHERE artifact_key = ? AND status = 'pending'").bind(Date.now(), row.artifact_key).run();
    } catch {
      // Retain failed cleanup for later GC; durable row remains pending.
    }
  }

  return getManagedDelivery(env, user, id);
}

export async function readManagedDeliveryArtifact(env: Env, viewer: User | undefined, id: string): Promise<{ object: R2ObjectBody; etag: string }> {
  const row = await env.DB.prepare("SELECT * FROM managed_deliveries WHERE id = ?").bind(id).first<ManagedRow>();
  if (!row) throw new HttpError(404, "managed delivery not found");

  if (row.lifecycle === "revoked") throw new HttpError(410, "managed delivery unavailable");
  if (row.expires_at !== null && row.expires_at <= Date.now()) throw new HttpError(410, "managed delivery unavailable");
  if (row.audience !== "private") throw new HttpError(404, "managed delivery not found");

  const manifest = row.snapshot_id ? await readSnapshotIdentity(env, row.diagram_id, row.snapshot_id) : null;
  if (!manifest) throw new HttpError(404, "managed delivery not found");

  const result = await deliveryAccess(env, {
    creatorId: row.created_by,
    diagramId: row.diagram_id,
    space: row.space,
    snapshotRevision: row.snapshot_revision,
    capturedRendererVersion: row.renderer_version,
    manifest,
    audience: "private",
    viewer,
    parentShareHash: row.parent_share_hash,
  });

  if (!result.allowed) {
    if (result.state === "permission-denied") throw new HttpError(403, "forbidden");
    throw new HttpError(404, "managed delivery not found");
  }

  if (!row.artifact_key) throw new HttpError(410, "managed delivery unavailable");
  const object = await env.BUCKET.get(row.artifact_key);
  if (!object) throw new HttpError(410, "managed delivery unavailable");
  return { object, etag: object.etag ?? object.httpEtag ?? "" };
}

export async function getManagedDeliveryUrls(env: Env, user: User, id: string): Promise<{ viewerUrl: string; imageUrl: string; expiresAt: number; generation: number }> {
  const row = await env.DB.prepare("SELECT * FROM managed_deliveries WHERE id = ?").bind(id).first<ManagedRow>();
  if (!row) throw new HttpError(404, "managed delivery not found");

  await access(env, user, row.diagram_id, "write");

  if (row.audience !== "public") throw new HttpError(409, "managed delivery is not public");

  if (row.lifecycle === "revoked") throw new HttpError(410, "managed delivery unavailable");
  if (row.expires_at !== null && row.expires_at <= Date.now()) throw new HttpError(410, "managed delivery unavailable");

  const manifest = row.snapshot_id ? await readSnapshotIdentity(env, row.diagram_id, row.snapshot_id) : null;
  if (!manifest) throw new HttpError(404, "managed delivery not found");

  const policy = await deliveryAccess(env, {
    creatorId: row.created_by,
    diagramId: row.diagram_id,
    space: row.space,
    snapshotRevision: row.snapshot_revision,
    capturedRendererVersion: row.renderer_version,
    manifest,
    audience: "public",
    parentShareHash: row.parent_share_hash,
  });
  if (!policy.allowed) {
    if (policy.state === "permission-denied") throw new HttpError(403, "forbidden");
    throw new HttpError(404, "managed delivery not found");
  }

  const keyring = await readDeliveryKeyring(env);

  let envelope: unknown;
  try {
    envelope = JSON.parse(row.token_envelope as string);
  } catch {
    throw new HttpError(503, "Publication URL is unavailable. Reissue it.");
  }

  const token = await decryptDeliveryToken(keyring, envelope, { publicationId: row.id, diagramId: row.diagram_id });

  const viewerUrl = `${env.APP_URL}/p/${token}`;
  const imageUrl = `${env.APP_URL}/p/${token}.svg`;
  return { viewerUrl, imageUrl, expiresAt: row.expires_at as number, generation: row.generation };
}

export async function readPublicManagedDeliveryArtifact(env: Env, token: string): Promise<{ object: R2ObjectBody; etag: string }> {
  // Canonical 43-char 32-byte base64url validation before any DB/R2 access.
  if (typeof token !== "string" || token.length !== 43 || !/^[A-Za-z0-9_-]+$/.test(token)) {
    throw new HttpError(404, "managed delivery not found");
  }
  let decoded: Uint8Array;
  try {
    decoded = fromBase64url(token);
  } catch {
    throw new HttpError(404, "managed delivery not found");
  }
  if (decoded.length !== 32 || base64url(decoded) !== token) {
    throw new HttpError(404, "managed delivery not found");
  }

  const tokenHash = await sha256(token);
  const row = await env.DB.prepare("SELECT * FROM managed_deliveries WHERE token_hash = ? AND audience = 'public'").bind(tokenHash).first<ManagedRow>();
  if (!row) throw new HttpError(404, "managed delivery not found");

  if (row.lifecycle === "revoked") throw new HttpError(410, "managed delivery unavailable");
  if (row.expires_at !== null && row.expires_at <= Date.now()) throw new HttpError(410, "managed delivery unavailable");

  const manifest = row.snapshot_id ? await readSnapshotIdentity(env, row.diagram_id, row.snapshot_id) : null;
  if (!manifest) throw new HttpError(404, "managed delivery not found");

  const policy = await deliveryAccess(env, {
    creatorId: row.created_by,
    diagramId: row.diagram_id,
    space: row.space,
    snapshotRevision: row.snapshot_revision,
    capturedRendererVersion: row.renderer_version,
    manifest,
    audience: "public",
    parentShareHash: row.parent_share_hash,
  });
  if (!policy.allowed) throw new HttpError(404, "managed delivery not found");

  if (!row.artifact_key) throw new HttpError(410, "managed delivery unavailable");
  const object = await env.BUCKET.get(row.artifact_key);
  if (!object) throw new HttpError(410, "managed delivery unavailable");

  const etag = row.artifact_sha256 ? `"${row.artifact_sha256}"` : (object.httpEtag ?? (object.etag ? `"${object.etag}"` : ""));
  return { object, etag };
}

type RefreshInput = {
  snapshotId: string;
  label?: string;
  expectedRevision: string;
  expectedGeneration: number;
  expiresInDays?: number;
  idempotencyKey?: string;
};

function readRefreshInput(value: unknown): RefreshInput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new HttpError(400, "refresh body must be an object");
  const allowed = ["snapshotId", "label", "expectedRevision", "expectedGeneration", "expiresInDays", "idempotencyKey"];
  const keys = Object.keys(value);
  if (keys.some((key) => !allowed.includes(key))) throw new HttpError(400, "refresh body has an unknown field");
  const input = value as Record<string, unknown>;
  const snapshotId = input.snapshotId;
  if (typeof snapshotId !== "string" || !/^[\w-]{43}$/.test(snapshotId)) throw new HttpError(400, "snapshotId must be a frozen capture id");
  let label: string | undefined;
  if (input.label !== undefined) label = readPublicationLabel(input.label);
  const expectedRevision = input.expectedRevision;
  if (typeof expectedRevision !== "string" || expectedRevision.length === 0 || expectedRevision.length > 4096) throw new HttpError(400, "expectedRevision is required");
  const expectedGeneration = input.expectedGeneration;
  if (typeof expectedGeneration !== "number" || !Number.isInteger(expectedGeneration) || expectedGeneration < 1) throw new HttpError(400, "expectedGeneration must be a positive integer");
  let expiresInDays: number | undefined;
  if (input.expiresInDays !== undefined) {
    if (typeof input.expiresInDays !== "number" || !Number.isInteger(input.expiresInDays) || input.expiresInDays < 1 || input.expiresInDays > 30) throw new HttpError(400, "expiresInDays must be an integer from 1 to 30");
    expiresInDays = input.expiresInDays;
  }
  const idempotencyKey = readRequestKey(input.idempotencyKey);
  return { snapshotId, label, expectedRevision, expectedGeneration, expiresInDays, idempotencyKey };
}

type ReissueInput = {
  expectedGeneration: number;
  expiresInDays?: number;
  idempotencyKey?: string;
};

function readReissueInput(value: unknown): ReissueInput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new HttpError(400, "reissue body must be an object");
  const allowed = ["expectedGeneration", "expiresInDays", "idempotencyKey"];
  const keys = Object.keys(value);
  if (keys.some((key) => !allowed.includes(key))) throw new HttpError(400, "reissue body has an unknown field");
  const input = value as Record<string, unknown>;
  const expectedGeneration = input.expectedGeneration;
  if (typeof expectedGeneration !== "number" || !Number.isInteger(expectedGeneration) || expectedGeneration < 1) throw new HttpError(400, "expectedGeneration must be a positive integer");
  let expiresInDays: number | undefined;
  if (input.expiresInDays !== undefined) {
    if (typeof input.expiresInDays !== "number" || !Number.isInteger(input.expiresInDays) || input.expiresInDays < 1 || input.expiresInDays > 30) throw new HttpError(400, "expiresInDays must be an integer from 1 to 30");
    expiresInDays = input.expiresInDays;
  }
  const idempotencyKey = readRequestKey(input.idempotencyKey);
  return { expectedGeneration, expiresInDays, idempotencyKey };
}

export async function refreshManagedDelivery(env: Env, user: User, id: string, value: unknown | (() => Promise<unknown>)): Promise<ManagedDelivery> {
  const row = await env.DB.prepare("SELECT * FROM managed_deliveries WHERE id = ?").bind(id).first<ManagedRow>();
  if (!row) throw new HttpError(404, "managed delivery not found");

  const diagramRow = await access(env, user, row.diagram_id, "write");

  const body = await resolveBody(value);
  const input = readRefreshInput(body);

  const requestHash = await sha256(JSON.stringify([id, input.snapshotId, input.label ?? row.label, input.expectedRevision, input.expectedGeneration, input.expiresInDays ?? null]));

  if (input.idempotencyKey) {
    const cached = await checkIdempotency(env, user.id, input.idempotencyKey, "delivery-refresh", requestHash);
    if (cached !== undefined) {
      const deliveryId = (cached as { deliveryId: string }).deliveryId;
      return getManagedDelivery(env, user, deliveryId);
    }
  }

  if (input.expectedGeneration !== row.generation) throw new HttpError(409, "stale managed delivery generation");

  const now = Date.now();
  if (row.lifecycle === "revoked") throw new HttpError(410, "managed delivery unavailable");
  if (row.expires_at !== null && row.expires_at <= now) throw new HttpError(410, "managed delivery unavailable");

  // public parent binding must remain live; refresh never rebinds.
  if (row.audience === "public") {
    const currentShareHash = diagramRow.share_token ? await sha256(diagramRow.share_token) : null;
    if (!row.parent_share_hash || currentShareHash !== row.parent_share_hash) throw new HttpError(409, "this diagram changed somewhere else; reload it before publishing");
  }

  if (input.expectedRevision !== sourceRevision(diagramRow)) throw new HttpError(409, "this diagram changed somewhere else; reload it before publishing");

  const manifest = await readSnapshotIdentity(env, row.diagram_id, input.snapshotId);
  if (!manifest) throw new HttpError(409, "A fresh server-captured manifest is required.");

  const snap = await env.DB.prepare("SELECT revision, renderer_version FROM render_snapshots WHERE id = ? AND diagram_id = ?").bind(input.snapshotId, row.diagram_id).first<{ revision: string; renderer_version: string }>();
  if (!snap) throw new HttpError(409, "A fresh server-captured manifest is required.");

  const parentShareHash = row.parent_share_hash;

  const depResult = await deliveryAccess(env, {
    creatorId: row.created_by,
    diagramId: row.diagram_id,
    space: diagramRow.space,
    snapshotRevision: snap.revision,
    capturedRendererVersion: snap.renderer_version,
    manifest,
    audience: row.audience,
    viewer: row.audience === "private" ? user : undefined,
    parentShareHash,
  });
  if (!depResult.allowed) {
    if (depResult.state === "permission-denied") throw new HttpError(403, "forbidden");
    throw new HttpError(409, "A fresh server-captured manifest is required.");
  }

  // storage retention guard excluding current delivery
  const { svg, bytes } = await readSnapshotSvg(env, row.diagram_id, input.snapshotId);
  const charged = await chargedBytes(env, diagramRow.space);
  const oldBytes = row.artifact_byte_count ?? 0;
  if (charged - oldBytes + bytes > 64 * 1024 * 1024) throw new HttpError(413, "workspace managed delivery artifact storage limit reached");

  const idNew = crypto.randomUUID();
  const artifactKey = `renders/${row.diagram_id}/deliveries/${row.id}/${crypto.randomUUID()}.svg`;
  const artifactSha = await sha256(svg);

  const refreshCandidateCleanupId = await trackDeliveryCandidate(env, artifactKey, id, "candidate");
  try {
    await env.BUCKET.put(artifactKey, svg, { httpMetadata: { contentType: "image/svg+xml" } });
  } catch (error) {
    await cleanupCandidate(env, idNew, artifactKey);
    throw error;
  }

  const oldArtifactKey = row.artifact_key;

  try {
    const current = await access(env, user, row.diagram_id, "write");
    if (sourceRevision(current) !== input.expectedRevision) throw new HttpError(409, "this diagram changed somewhere else; reload it before publishing");
    if (row.audience === "public" && current.share_token !== diagramRow.share_token) throw new HttpError(409, "this diagram changed somewhere else; reload it before publishing");
    const manifestAgain = await readSnapshotIdentity(env, row.diagram_id, input.snapshotId);
    if (!manifestAgain) throw new HttpError(409, "A fresh server-captured manifest is required.");
    const depAgain = await deliveryAccess(env, {
      creatorId: row.created_by,
      diagramId: row.diagram_id,
      space: current.space,
      snapshotRevision: snap.revision,
      capturedRendererVersion: snap.renderer_version,
      manifest: manifestAgain,
      audience: row.audience,
      viewer: row.audience === "private" ? user : undefined,
      parentShareHash,
    });
    if (!depAgain.allowed) {
      if (depAgain.state === "permission-denied") throw new HttpError(403, "forbidden");
      throw new HttpError(409, "A fresh server-captured manifest is required.");
    }
    // ensure generation unchanged
    const currentRow = await env.DB.prepare("SELECT generation FROM managed_deliveries WHERE id = ?").bind(id).first<{ generation: number }>();
    if (!currentRow || currentRow.generation !== input.expectedGeneration) throw new HttpError(409, "stale managed delivery generation");
  } catch (error) {
    await cleanupCandidate(env, idNew, artifactKey);
    throw error;
  }

  const newGeneration = row.generation + 1;
  const label = input.label ?? row.label;
  const expiryDays = input.expiresInDays;
  const requestedExpiry = expiryDays ? now + expiryDays * 86400000 : row.expires_at;
  const retentionBound = row.created_at + 30 * 86400000;
  const expiresAt = requestedExpiry === null ? null : Math.min(requestedExpiry as number, retentionBound);
  const guard = crypto.randomUUID();
  const statements: any[] = [
    env.DB.prepare(
      `INSERT INTO diagram_write_guards(id, valid) VALUES (?, CASE WHEN
        (SELECT COUNT(*) FROM diagrams WHERE id = ? AND space = ?) = 1
        AND (SELECT COALESCE(source_key, 'users/' || user_id || '/diagrams/' || id || '/v' || version || '.dg') FROM diagrams WHERE id = ?) = ?
        AND EXISTS (SELECT 1 FROM render_snapshots WHERE id = ? AND diagram_id = ? AND dependency_manifest IS NOT NULL)
        AND (SELECT COUNT(*) FROM managed_deliveries WHERE id = ? AND generation = ?) = 1
        AND (? <> 'public' OR (SELECT share_token FROM diagrams WHERE id = ?) = ?)
        AND (SELECT COALESCE(SUM(artifact_byte_count),0) FROM managed_deliveries WHERE space = ? AND id <> ?) + ? <= 67108864
        AND EXISTS (SELECT 1 FROM delivery_cleanup WHERE id = ? AND status = 'pending' AND artifact_key = ?)
      THEN 1 ELSE 0 END)`,
    ).bind(
      guard, row.diagram_id, diagramRow.space, row.diagram_id, input.expectedRevision, input.snapshotId, row.diagram_id,
      id, input.expectedGeneration, row.audience, row.diagram_id, diagramRow.share_token,
      diagramRow.space, id, bytes, refreshCandidateCleanupId, artifactKey,
    ),
    env.DB.prepare(
      `UPDATE managed_deliveries SET snapshot_id = ?, snapshot_revision = ?, renderer_version = ?, label = ?, expires_at = ?, artifact_key = ?, artifact_sha256 = ?, artifact_byte_count = ?, generation = ?, updated_at = ?, refreshed_at = ? WHERE id = ? AND generation = ?`,
    ).bind(
      input.snapshotId, snap.revision, snap.renderer_version, label, expiresAt, artifactKey, artifactSha, bytes,
      newGeneration, now, now, id, input.expectedGeneration,
    ),
  ];
  if (oldArtifactKey && oldArtifactKey !== artifactKey) {
    statements.push(env.DB.prepare(
      `INSERT INTO delivery_cleanup (id, artifact_key, delivery_id, reason, created_at, eligible_at, status)
       VALUES (?, ?, ?, 'replaced', ?, ?, 'pending')`,
    ).bind(crypto.randomUUID(), oldArtifactKey, id, now, now));
  }
  statements.push(deliveryAuditStatement(env, {
      actor: user.id,
      operation: "delivery-refresh",
      resource: id,
      space: diagramRow.space,
      result: "success",
      context: { deliveryId: id, snapshotId: input.snapshotId, audience: row.audience, generation: newGeneration },
      idempotencyKey: input.idempotencyKey,
      createdAt: now,
    }),
    ...idempotencyStatements(env, user.id, input.idempotencyKey, "delivery-refresh", id, { deliveryId: id }, requestHash),
    env.DB.prepare("DELETE FROM diagram_write_guards WHERE id = ?").bind(guard),
  );

  try {
    await env.DB.batch(statements);
    await markDeliveryCleanupCompleted(env, refreshCandidateCleanupId).catch(() => {});
  } catch (error) {
    // Defer candidate cleanup to guarded drain; immediate deletion can race a committed reference.
    if (input.idempotencyKey) {
      try {
        const cached = await checkIdempotency(env, user.id, input.idempotencyKey, "delivery-refresh", requestHash);
        if (cached !== undefined) {
          const deliveryId = (cached as { deliveryId: string }).deliveryId;
          return getManagedDelivery(env, user, deliveryId);
        }
      } catch (err) {
        if (err instanceof HttpError && err.status === 409) throw err;
      }
    }
    mapError(error);
  }

  if (oldArtifactKey && oldArtifactKey !== artifactKey) {
    try {
      await env.BUCKET.delete(oldArtifactKey);
      await env.DB.prepare("UPDATE delivery_cleanup SET status = 'completed', completed_at = ? WHERE artifact_key = ? AND status = 'pending'").bind(Date.now(), oldArtifactKey).run();
    } catch {
      // retain failed cleanup; durable row remains pending.
    }
  }

  return getManagedDelivery(env, user, id);
}

export async function reissueManagedDelivery(env: Env, user: User, id: string, value: unknown | (() => Promise<unknown>)): Promise<ManagedDelivery> {
  const row = await env.DB.prepare("SELECT * FROM managed_deliveries WHERE id = ?").bind(id).first<ManagedRow>();
  if (!row) throw new HttpError(404, "managed delivery not found");

  await access(env, user, row.diagram_id, "write");

  const body = await resolveBody(value);
  const input = readReissueInput(body);

  const requestHash = await sha256(JSON.stringify([id, input.expectedGeneration, input.expiresInDays ?? null]));

  if (input.idempotencyKey) {
    const cached = await checkIdempotency(env, user.id, input.idempotencyKey, "delivery-reissue", requestHash);
    if (cached !== undefined) {
      const deliveryId = (cached as { deliveryId: string }).deliveryId;
      return getManagedDelivery(env, user, deliveryId);
    }
  }

  if (input.expectedGeneration !== row.generation) throw new HttpError(409, "stale managed delivery generation");

  const now = Date.now();
  if (row.lifecycle === "revoked") throw new HttpError(410, "managed delivery unavailable");
  if (row.expires_at !== null && row.expires_at <= now) throw new HttpError(410, "managed delivery unavailable");

  if (row.audience !== "public") throw new HttpError(409, "managed delivery is not public");

  const diagramRow = await access(env, user, row.diagram_id, "write");

  // original creator current permission + dependency policy
  const manifest = row.snapshot_id ? await readSnapshotIdentity(env, row.diagram_id, row.snapshot_id) : null;
  if (!manifest) throw new HttpError(404, "managed delivery not found");
  const snap = await env.DB.prepare("SELECT revision, renderer_version FROM render_snapshots WHERE id = ? AND diagram_id = ?").bind(row.snapshot_id, row.diagram_id).first<{ revision: string; renderer_version: string }>();
  if (!snap) throw new HttpError(404, "managed delivery not found");

  const keyring = await readDeliveryKeyring(env);

  const policy = await deliveryAccess(env, {
    creatorId: row.created_by,
    diagramId: row.diagram_id,
    space: diagramRow.space,
    snapshotRevision: row.snapshot_revision,
    capturedRendererVersion: row.renderer_version,
    manifest,
    audience: "public",
    parentShareHash: row.parent_share_hash,
  });
  if (!policy.allowed) {
    if (policy.state === "permission-denied") throw new HttpError(403, "forbidden");
    throw new HttpError(404, "managed delivery not found");
  }

  // require current live parent share to bind
  if (!diagramRow.share_token) throw new HttpError(409, "this diagram changed somewhere else; reload it before publishing");
  const parentShareHash = await sha256(diagramRow.share_token);

  const rawToken = randomToken(32);
  const envelope = await encryptDeliveryToken(keyring, rawToken, { publicationId: row.id, diagramId: row.diagram_id });
  const tokenHash = await sha256(rawToken);
  const tokenEnvelope = JSON.stringify(envelope);

  const requestedExpiry = input.expiresInDays ? now + input.expiresInDays * 86400000 : row.expires_at;
  const retentionBound = row.created_at + 30 * 86400000;
  const expiresAt = requestedExpiry === null ? null : Math.min(requestedExpiry as number, retentionBound);

  const guard = crypto.randomUUID();
  const newGeneration = row.generation + 1;
  const statements = [
    env.DB.prepare(
      `INSERT INTO diagram_write_guards(id, valid) VALUES (?, CASE WHEN
        (SELECT COUNT(*) FROM managed_deliveries WHERE id = ? AND generation = ?) = 1
        AND (SELECT COUNT(*) FROM diagrams WHERE id = ? AND space = ?) = 1
        AND (SELECT share_token FROM diagrams WHERE id = ?) = ?
      THEN 1 ELSE 0 END)`,
    ).bind(guard, id, row.generation, row.diagram_id, diagramRow.space, row.diagram_id, diagramRow.share_token),
    env.DB.prepare(
      `UPDATE managed_deliveries SET token_hash = ?, token_envelope = ?, parent_share_hash = ?, expires_at = ?, generation = ?, updated_at = ?, refreshed_at = ? WHERE id = ? AND generation = ?`,
    ).bind(tokenHash, tokenEnvelope, parentShareHash, expiresAt, newGeneration, now, now, id, row.generation),
    deliveryAuditStatement(env, {
      actor: user.id,
      operation: "delivery-reissue",
      resource: id,
      space: diagramRow.space,
      result: "success",
      context: { deliveryId: id, snapshotId: row.snapshot_id, audience: "public", generation: newGeneration },
      idempotencyKey: input.idempotencyKey,
      createdAt: now,
    }),
    ...idempotencyStatements(env, user.id, input.idempotencyKey, "delivery-reissue", id, { deliveryId: id }, requestHash),
    env.DB.prepare("DELETE FROM diagram_write_guards WHERE id = ?").bind(guard),
  ];

  try {
    await env.DB.batch(statements);
  } catch (error) {
    if (input.idempotencyKey) {
      try {
        const cached = await checkIdempotency(env, user.id, input.idempotencyKey, "delivery-reissue", requestHash);
        if (cached !== undefined) {
          const deliveryId = (cached as { deliveryId: string }).deliveryId;
          return getManagedDelivery(env, user, deliveryId);
        }
      } catch (err) {
        if (err instanceof HttpError && err.status === 409) throw err;
      }
    }
    mapError(error);
  }

  return getManagedDelivery(env, user, id);
}
