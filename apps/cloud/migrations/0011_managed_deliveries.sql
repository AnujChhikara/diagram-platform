-- Bounded managed delivery registry: private website vertical only in this slice.
-- Public token columns are nullable future scaffolding; private rows must leave them NULL.

ALTER TABLE audit_log ADD COLUMN context_json TEXT;

CREATE TABLE IF NOT EXISTS managed_deliveries (
  id TEXT PRIMARY KEY,
  diagram_id TEXT NOT NULL REFERENCES diagrams(id) ON DELETE CASCADE,
  space TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  snapshot_id TEXT REFERENCES render_snapshots(id) ON DELETE SET NULL,
  snapshot_revision TEXT NOT NULL,
  renderer_version TEXT NOT NULL,
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 100),
  audience TEXT NOT NULL CHECK (audience IN ('private', 'public')),
  lifecycle TEXT NOT NULL CHECK (lifecycle IN ('active', 'revoked')) DEFAULT 'active',
  generation INTEGER NOT NULL CHECK (generation >= 1) DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  refreshed_at INTEGER NOT NULL,
  expires_at INTEGER,
  artifact_key TEXT UNIQUE,
  artifact_sha256 TEXT,
  artifact_byte_count INTEGER CHECK (artifact_byte_count IS NULL OR (artifact_byte_count > 0 AND artifact_byte_count <= 8388608)),
  token_hash TEXT,
  token_envelope TEXT,
  parent_share_hash TEXT,
  CHECK (
    (audience = 'private' AND token_hash IS NULL AND token_envelope IS NULL AND parent_share_hash IS NULL)
    OR
    (audience = 'public' AND token_hash IS NOT NULL AND token_envelope IS NOT NULL AND parent_share_hash IS NOT NULL AND expires_at IS NOT NULL)
  )
);

CREATE INDEX managed_deliveries_diagram ON managed_deliveries(diagram_id, created_at);
CREATE INDEX managed_deliveries_space ON managed_deliveries(space, created_at);
CREATE INDEX managed_deliveries_snapshot ON managed_deliveries(snapshot_id);

CREATE TRIGGER managed_delivery_total_limit BEFORE INSERT ON managed_deliveries
BEGIN
  SELECT RAISE(ABORT, 'managed-delivery:diagram-total-limit') WHERE (SELECT COUNT(*) FROM managed_deliveries WHERE diagram_id = NEW.diagram_id) >= 200;
END;

CREATE TRIGGER managed_delivery_active_limit BEFORE INSERT ON managed_deliveries
WHEN NEW.lifecycle = 'active'
BEGIN
  SELECT RAISE(ABORT, 'managed-delivery:diagram-active-limit') WHERE (SELECT COUNT(*) FROM managed_deliveries WHERE diagram_id = NEW.diagram_id AND lifecycle = 'active' AND (expires_at IS NULL OR expires_at > (unixepoch() * 1000))) >= 20;
END;

CREATE TRIGGER managed_delivery_storage_limit BEFORE INSERT ON managed_deliveries
BEGIN
  SELECT RAISE(ABORT, 'managed-delivery:workspace-storage-limit') WHERE (SELECT COALESCE(SUM(artifact_byte_count), 0) FROM managed_deliveries WHERE space = NEW.space) + COALESCE(NEW.artifact_byte_count, 0) > 67108864;
END;

CREATE TRIGGER managed_delivery_no_reactivate BEFORE UPDATE OF lifecycle ON managed_deliveries
WHEN OLD.lifecycle = 'revoked' AND NEW.lifecycle = 'active'
BEGIN
  SELECT RAISE(ABORT, 'managed-delivery:no-reactivation');
END;

CREATE TRIGGER managed_delivery_snapshot_pin BEFORE DELETE ON render_snapshots
WHEN EXISTS (
  SELECT 1 FROM managed_deliveries
  WHERE snapshot_id = OLD.id
    AND lifecycle = 'active'
    AND (expires_at IS NULL OR expires_at > (unixepoch() * 1000))
)
BEGIN
  SELECT RAISE(ABORT, 'managed-delivery:snapshot-pinned');
END;
