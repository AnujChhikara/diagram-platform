-- Durable exact-key cleanup for managed delivery artifacts.
-- Rows are deletion intents; R2 deletes are idempotent and retried by drain.

CREATE TABLE IF NOT EXISTS delivery_cleanup (
  id TEXT PRIMARY KEY,
  artifact_key TEXT NOT NULL,
  delivery_id TEXT,
  reason TEXT NOT NULL CHECK (reason IN ('candidate', 'replaced', 'revoked', 'expired', 'abandoned')),
  created_at INTEGER NOT NULL,
  eligible_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'claimed', 'completed', 'failed')) DEFAULT 'pending',
  claimed_at INTEGER,
  lease_expires_at INTEGER,
  completed_at INTEGER,
  reconcile_at INTEGER
);

CREATE INDEX delivery_cleanup_status_eligible ON delivery_cleanup(status, eligible_at);
CREATE INDEX delivery_cleanup_key ON delivery_cleanup(artifact_key, status);
CREATE INDEX delivery_cleanup_reconcile ON delivery_cleanup(status, reconcile_at);
CREATE INDEX delivery_cleanup_completed ON delivery_cleanup(status, completed_at);

CREATE TRIGGER managed_delivery_candidate_pending_insert BEFORE INSERT ON managed_deliveries
WHEN NEW.artifact_key IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'managed-delivery:candidate-not-pending') WHERE NOT EXISTS (
    SELECT 1 FROM delivery_cleanup WHERE artifact_key = NEW.artifact_key AND reason = 'candidate' AND status = 'pending'
  );
END;

CREATE TRIGGER managed_delivery_candidate_pending_update BEFORE UPDATE OF artifact_key ON managed_deliveries
WHEN NEW.artifact_key IS NOT NULL AND NEW.artifact_key IS NOT OLD.artifact_key
BEGIN
  SELECT RAISE(ABORT, 'managed-delivery:candidate-not-pending') WHERE NOT EXISTS (
    SELECT 1 FROM delivery_cleanup WHERE artifact_key = NEW.artifact_key AND reason = 'candidate' AND status = 'pending'
  );
END;
