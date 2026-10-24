-- Stable, captured dependency identity for frozen captures created after this migration.
-- Legacy captures keep NULL and remain readable; they are not eligible for managed
-- publication because no stable dependency proof was captured with their bytes.
ALTER TABLE render_snapshots ADD COLUMN dependency_manifest TEXT;
