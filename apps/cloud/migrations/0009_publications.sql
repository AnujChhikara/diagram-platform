-- Draft destination metadata only. A row never proves that any host received a publication.
-- Request keys are stored only as SHA-256 hashes scoped to the creating actor; the record cap and diagram deletion bound their lifetime.
CREATE TABLE publication_drafts (
 id TEXT PRIMARY KEY,
 diagram_id TEXT NOT NULL REFERENCES diagrams(id) ON DELETE CASCADE,
 space TEXT NOT NULL,
 destination_type TEXT NOT NULL CHECK (destination_type IN ('website','github','google-docs','confluence','notion')),
 label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 100),
 revision_policy TEXT NOT NULL CHECK (revision_policy IN ('latest','pinned')),
 snapshot_id TEXT,
 snapshot_available INTEGER NOT NULL DEFAULT 1 CHECK (snapshot_available IN (0,1)),
 actor TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 request_key_hash TEXT,
 request_hash TEXT,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 CHECK ((request_key_hash IS NULL) = (request_hash IS NULL)),
 CHECK ((revision_policy = 'latest' AND snapshot_id IS NULL AND snapshot_available = 1) OR (revision_policy = 'pinned' AND snapshot_id IS NOT NULL))
);
CREATE INDEX publication_drafts_diagram ON publication_drafts(diagram_id, created_at);
CREATE INDEX publication_drafts_space ON publication_drafts(space, diagram_id, created_at);
CREATE UNIQUE INDEX publication_drafts_request_key ON publication_drafts(request_key_hash);

CREATE TRIGGER publication_draft_limit BEFORE INSERT ON publication_drafts
BEGIN
 SELECT RAISE(ABORT, 'publication:draft-limit') WHERE (SELECT COUNT(*) FROM publication_drafts WHERE diagram_id = NEW.diagram_id) >= 20;
END;

CREATE TRIGGER publication_snapshot_same_diagram BEFORE INSERT ON publication_drafts
WHEN NEW.snapshot_id IS NOT NULL
BEGIN
 SELECT RAISE(ABORT, 'publication:snapshot-mismatch') WHERE NOT EXISTS (SELECT 1 FROM render_snapshots WHERE id = NEW.snapshot_id AND diagram_id = NEW.diagram_id);
END;

-- Deleting a frozen capture must never make a pinned draft silently follow latest.
CREATE TRIGGER publication_snapshot_deleted AFTER DELETE ON render_snapshots
BEGIN
 UPDATE publication_drafts SET snapshot_available = 0 WHERE snapshot_id = OLD.id;
END;
