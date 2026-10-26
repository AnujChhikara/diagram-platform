import type { Env } from "./env.ts";

export const DELIVERY_CLEANUP_GRACE_MS = 60_000;
export const DELIVERY_CLEANUP_DEFAULT_LIMIT = 50;
export const DELIVERY_CLEANUP_LEASE_MS = 30_000;
export const DELIVERY_CLEANUP_RECHECK_MS = 5 * 60_000;
export const DELIVERY_CLEANUP_RETENTION_MS = 48 * 60 * 60_000;

export type DeliveryCleanupOptions = {
  limit?: number;
  batchSize?: number;
  max?: number;
  count?: number;
  now?: number;
  graceMs?: number;
};

export type DeliveryCleanupResult = {
  scanned: number;
  promoted: number;
  processed: number;
  deleted: number;
  skipped: number;
  failed: number;
  remaining: number;
};

function boundedLimit(value: number | undefined): number {
  const n = Number.isFinite(value as number) ? (value as number) : DELIVERY_CLEANUP_DEFAULT_LIMIT;
  return Math.min(Math.max(Math.trunc(n), 1), 200);
}

export async function isDeliveryArtifactReferenced(env: Env, artifactKey: string): Promise<boolean> {
  const row = await env.DB.prepare("SELECT 1 AS present FROM managed_deliveries WHERE artifact_key = ? LIMIT 1").bind(artifactKey).first<{ present: number }>();
  return !!row;
}

export async function trackDeliveryCandidate(
  env: Env,
  artifactKey: string,
  deliveryId: string | null = null,
  reason = "candidate",
  graceMs: number = DELIVERY_CLEANUP_GRACE_MS,
  id?: string,
): Promise<string> {
  const cleanupId = id ?? crypto.randomUUID();
  const now = Date.now();
  const eligibleAt = now + Math.max(0, graceMs);
  try {
    await env.DB.prepare(
      `INSERT INTO delivery_cleanup (id, artifact_key, delivery_id, reason, created_at, eligible_at, status)
       SELECT ?, ?, ?, ?, ?, ?, 'pending'
       WHERE NOT EXISTS (SELECT 1 FROM delivery_cleanup WHERE artifact_key = ? AND reason = 'candidate')`,
    ).bind(cleanupId, artifactKey, deliveryId, reason, now, eligibleAt, artifactKey).run();
  } catch {
    // Fall through to verification; if no durable row exists this must fail.
  }
  const row = await env.DB.prepare("SELECT id FROM delivery_cleanup WHERE artifact_key = ? AND reason = 'candidate' AND status = 'pending' ORDER BY created_at ASC, id ASC LIMIT 1").bind(artifactKey).first<{ id: string }>();
  if (!row) throw new Error("delivery cleanup intent was not persisted");
  return row.id;
}

export async function markDeliveryCleanupCompleted(env: Env, id: string, recheckCandidate = false, now = Date.now()): Promise<void> {
  await env.DB.prepare(
    "UPDATE delivery_cleanup SET status = 'completed', claimed_at = NULL, lease_expires_at = NULL, completed_at = ?, reconcile_at = CASE WHEN reason = 'candidate' AND ? = 1 THEN ? ELSE NULL END WHERE id = ?",
  ).bind(now, recheckCandidate ? 1 : 0, now + DELIVERY_CLEANUP_RECHECK_MS, id).run();
}

export async function markDeliveryCleanupFailed(env: Env, id: string, error: unknown, retryAfterMs = 0): Promise<void> {
  const now = Date.now();
  // Keep the row claimed so a late API commit cannot resurrect a missing artifact.
  await env.DB.prepare("UPDATE delivery_cleanup SET attempts = attempts + 1, last_error = ?, eligible_at = ?, lease_expires_at = NULL WHERE id = ?").bind(String(error).slice(0, 500), now + Math.max(0, retryAfterMs), id).run();
}

export async function enqueueDeliveryCleanup(env: Env, limit = DELIVERY_CLEANUP_DEFAULT_LIMIT): Promise<void> {
  const bounded = boundedLimit(limit);
  try {
    await env.JOBS?.send?.({ type: "delivery-cleanup", limit: bounded });
  } catch (error) {
    console.error(JSON.stringify({ event: "delivery-cleanup.enqueue.failed", error: String(error) }));
  }
}

export async function claimDeliveryCandidate(env: Env, artifactKey: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT id FROM delivery_cleanup WHERE artifact_key = ? AND reason = 'candidate' AND status = 'pending' ORDER BY created_at ASC, id ASC LIMIT 1").bind(artifactKey).first<{ id: string }>();
  if (!row) return null;
  await env.DB.prepare("UPDATE delivery_cleanup SET status = 'claimed', claimed_at = ?, lease_expires_at = ? WHERE id = ? AND status = 'pending' AND NOT EXISTS (SELECT 1 FROM managed_deliveries WHERE artifact_key = ?)").bind(Date.now(), Date.now() + DELIVERY_CLEANUP_LEASE_MS, row.id, artifactKey).run();
  const claimed = await env.DB.prepare("SELECT status FROM delivery_cleanup WHERE id = ?").bind(row.id).first<{ status: string }>();
  if (claimed?.status !== "claimed") return null;
  return row.id;
}

export async function reconcileCompletedCandidate(env: Env, artifactKey: string): Promise<void> {
  const row = await env.DB.prepare("SELECT id FROM delivery_cleanup WHERE artifact_key = ? AND status = 'completed' AND reason = 'candidate' LIMIT 1").bind(artifactKey).first<{ id: string }>();
  if (!row) return;
  if (await isDeliveryArtifactReferenced(env, artifactKey)) return;
  try {
    await env.BUCKET.delete(artifactKey);
  } catch {
    // Leave the tombstone in place for the next bounded drain.
  }
}

export async function deleteDeliveryArtifactIfUnreferenced(env: Env, artifactKey: string): Promise<boolean> {
  if (await isDeliveryArtifactReferenced(env, artifactKey)) return false;
  try {
    await env.BUCKET.delete(artifactKey);
    return true;
  } catch {
    return false;
  }
}

export async function drainDeliveryCleanup(env: Env, options: DeliveryCleanupOptions | number = {}): Promise<DeliveryCleanupResult> {
  if (typeof options === "number") options = { limit: options };
  const now = options.now ?? Date.now();
  const limit = boundedLimit(options.batchSize ?? options.max ?? options.count ?? options.limit);
  const leaseMs = Math.max(1_000, options.graceMs ?? DELIVERY_CLEANUP_LEASE_MS);
  let promoted = 0;
  let processed = 0;
  let deleted = 0;
  let skipped = 0;
  let failed = 0;

  // Promote committed revoked/expired artifacts with a still-present key into the durable queue.
  // Insertion and pointer clearing are committed in one D1 batch so a transient failure cannot unlink an untracked key.
  const candidates = await env.DB.prepare(
    `SELECT id, artifact_key, lifecycle FROM managed_deliveries
     WHERE artifact_key IS NOT NULL
       AND (lifecycle = 'revoked' OR (lifecycle = 'active' AND expires_at IS NOT NULL AND expires_at <= ?))
     ORDER BY updated_at ASC
     LIMIT ?`,
  ).bind(now, limit).all<{ id: string; artifact_key: string; lifecycle: string }>();

  for (const row of candidates.results) {
    const reason = row.lifecycle === "revoked" ? "revoked" : "expired";
    try {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO delivery_cleanup (id, artifact_key, delivery_id, reason, created_at, eligible_at, status)
           SELECT ?, ?, ?, ?, ?, ?, 'pending'
           WHERE NOT EXISTS (SELECT 1 FROM delivery_cleanup WHERE artifact_key = ? AND status = 'pending')`,
        ).bind(crypto.randomUUID(), row.artifact_key, row.id, reason, now, now, row.artifact_key),
        env.DB.prepare("UPDATE delivery_cleanup SET eligible_at = CASE WHEN eligible_at > ? THEN ? ELSE eligible_at END WHERE artifact_key = ? AND status = 'pending'").bind(now, now, row.artifact_key),
        env.DB.prepare("UPDATE managed_deliveries SET artifact_key = NULL, artifact_sha256 = NULL, artifact_byte_count = NULL, updated_at = ? WHERE id = ? AND artifact_key = ?").bind(now, row.id, row.artifact_key),
      ]);
      promoted++;
    } catch {
      // Preserve the pointer if the transactional promotion fails.
    }
  }

  const dueRecheck = await env.DB.prepare(
    `SELECT 1 AS present FROM delivery_cleanup
     WHERE status = 'completed' AND reason = 'candidate'
       AND reconcile_at IS NOT NULL AND reconcile_at <= ?
       AND completed_at > ? LIMIT 1`,
  ).bind(now, now - DELIVERY_CLEANUP_RETENTION_MS).first<{ present: number }>();
  const pendingLimit = dueRecheck ? Math.max(1, Math.floor(limit * 0.75)) : limit;
  const pending = await env.DB.prepare(
    `SELECT id, artifact_key, delivery_id, attempts, status, eligible_at FROM delivery_cleanup
     WHERE status IN ('pending', 'claimed')
       AND eligible_at <= ?
       AND (status = 'pending' OR lease_expires_at IS NULL OR lease_expires_at <= ?)
     ORDER BY eligible_at ASC, created_at ASC
     LIMIT ?`,
  ).bind(now, now, pendingLimit).all<{ id: string; artifact_key: string; delivery_id: string | null; attempts: number; status: string; eligible_at: number }>();


  for (const row of pending.results) {
    // Atomically claim the row before any R2 work. A dead worker's expired lease can be reclaimed.
    await env.DB.prepare(
      `UPDATE delivery_cleanup
       SET status = 'claimed', claimed_at = ?, lease_expires_at = ?
       WHERE id = ?
         AND (
           (status = 'pending' AND eligible_at <= ?)
           OR (status = 'claimed' AND (lease_expires_at IS NULL OR lease_expires_at <= ?))
         )`,
    ).bind(now, now + leaseMs, row.id, now, now).run();

    const claimed = await env.DB.prepare("SELECT status FROM delivery_cleanup WHERE id = ?").bind(row.id).first<{ status: string }>();
    if (claimed?.status !== "claimed") continue;

    processed++;
    let referenced = false;
    try {
      referenced = await isDeliveryArtifactReferenced(env, row.artifact_key);
    } catch {
      failed++;
      await markDeliveryCleanupFailed(env, row.id, new Error("reference check failed"));
      continue;
    }
    if (referenced) {
      skipped++;
      await markDeliveryCleanupCompleted(env, row.id, false, now).catch(() => {});
      continue;
    }

    try {
      await env.BUCKET.delete(row.artifact_key);
      deleted++;
      await markDeliveryCleanupCompleted(env, row.id, true, now);
    } catch (error) {
      failed++;
      await markDeliveryCleanupFailed(env, row.id, error);
    }
  }

  // A put can finish after an earlier delete of an absent candidate. Keep a
  // bounded, indexed tombstone recheck window; never reopen the commit fence.
  const recheckLimit = limit - pending.results.length;
  if (recheckLimit > 0) {
    const rechecks = await env.DB.prepare(
      `SELECT id, artifact_key FROM delivery_cleanup
       WHERE status = 'completed' AND reason = 'candidate'
         AND reconcile_at IS NOT NULL AND reconcile_at <= ?
         AND completed_at > ?
       ORDER BY reconcile_at ASC, id ASC LIMIT ?`,
    ).bind(now, now - DELIVERY_CLEANUP_RETENTION_MS, recheckLimit).all<{ id: string; artifact_key: string }>();
    for (const row of rechecks.results) {
      const next = now + DELIVERY_CLEANUP_RECHECK_MS;
      const claim = await env.DB.prepare(
        "UPDATE delivery_cleanup SET reconcile_at = ? WHERE id = ? AND status = 'completed' AND reconcile_at <= ?",
      ).bind(next, row.id, now).run();
      if (!claim.meta.changes) continue;
      processed++;
      try {
        if (await isDeliveryArtifactReferenced(env, row.artifact_key)) {
          skipped++;
          await env.DB.prepare("UPDATE delivery_cleanup SET reconcile_at = NULL WHERE id = ?").bind(row.id).run();
          continue;
        }
        await env.BUCKET.delete(row.artifact_key);
        deleted++;
      } catch (error) {
        failed++;
        await env.DB.prepare("UPDATE delivery_cleanup SET attempts = attempts + 1, last_error = ? WHERE id = ?")
          .bind(String(error).slice(0, 500), row.id).run();
      }
    }
  }

  // Exact keys are random and never reused. Bound ledger growth after the
  // recheck window; an arbitrarily late upload remains an explicit limit.
  await env.DB.prepare(
    `DELETE FROM delivery_cleanup WHERE id IN (
       SELECT id FROM delivery_cleanup
       WHERE status = 'completed' AND completed_at <= ?
       ORDER BY completed_at ASC LIMIT ?
     )`,
  ).bind(now - DELIVERY_CLEANUP_RETENTION_MS, limit).run();

  const remainingRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM delivery_cleanup WHERE status IN ('pending', 'claimed')").first<{ c: number }>();
  return {
    scanned: candidates.results.length + pending.results.length,
    promoted,
    processed,
    deleted,
    skipped,
    failed,
    remaining: remainingRow?.c ?? 0,
  };
}
