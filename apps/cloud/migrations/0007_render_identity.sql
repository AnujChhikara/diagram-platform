-- Explicit frozen captures; ordinary autosaves do not duplicate dependency bundles.
CREATE TABLE render_snapshots (
 id TEXT PRIMARY KEY,
 diagram_id TEXT NOT NULL REFERENCES diagrams(id) ON DELETE CASCADE,
 space TEXT NOT NULL,
 revision TEXT NOT NULL,
 dependency_digest TEXT NOT NULL,
 renderer_version TEXT NOT NULL,
 theme TEXT NOT NULL CHECK (theme IN ('light','dark','auto')),
 share_hash TEXT,
 storage_key TEXT NOT NULL,
 size INTEGER NOT NULL CHECK (size > 0),
 created_at INTEGER NOT NULL
);
CREATE INDEX render_snapshots_diagram ON render_snapshots(diagram_id, created_at);
CREATE INDEX render_snapshots_space ON render_snapshots(space);
CREATE TRIGGER render_snapshot_limit BEFORE INSERT ON render_snapshots
WHEN NOT EXISTS (SELECT 1 FROM render_snapshots WHERE id = NEW.id)
BEGIN
 SELECT RAISE(ABORT, 'snapshot_limit') WHERE (SELECT COUNT(*) FROM render_snapshots WHERE diagram_id = NEW.diagram_id) >= 50;
 SELECT RAISE(ABORT, 'snapshot_storage_limit') WHERE (SELECT COALESCE(SUM(size),0) FROM render_snapshots WHERE space = NEW.space) + NEW.size > 67108864;
END;
