-- Existing diagrams have no source_key and continue to read their legacy object.
ALTER TABLE diagrams ADD COLUMN source_key TEXT;
ALTER TABLE diagrams ADD COLUMN write_actor TEXT REFERENCES users(id);
ALTER TABLE diagrams ADD COLUMN write_day TEXT;
ALTER TABLE diagram_versions ADD COLUMN source_key TEXT;
CREATE INDEX diagrams_source_key ON diagrams(source_key);
CREATE INDEX diagram_versions_source_key ON diagram_versions(source_key);

CREATE TABLE account_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  daily_new_diagrams INTEGER NOT NULL CHECK (daily_new_diagrams >= 0),
  daily_saved_edits INTEGER NOT NULL CHECK (daily_saved_edits >= 0)
);
INSERT INTO account_plans VALUES ('free', 'Free', 20, 1000);
CREATE TABLE account_plan_assignments (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES account_plans(id)
);
CREATE TABLE account_daily_usage (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  new_diagrams INTEGER NOT NULL DEFAULT 0 CHECK (new_diagrams >= 0),
  saved_edits INTEGER NOT NULL DEFAULT 0 CHECK (saved_edits >= 0),
  PRIMARY KEY (user_id, day)
);

-- SQLite serializes these checks and increments with the surrounding write/batch.
-- RAISE(ABORT) rolls back the whole D1 batch, including earlier files in a copy.
CREATE TRIGGER diagrams_create_allowance BEFORE INSERT ON diagrams BEGIN
  SELECT CASE WHEN NEW.write_actor IS NULL OR NEW.write_day IS NULL THEN RAISE(ABORT, 'missing_write_actor') END;
  SELECT CASE WHEN (SELECT COUNT(*) FROM diagrams WHERE space = NEW.space) >= 500 THEN RAISE(ABORT, 'workspace_full') END;
  SELECT CASE WHEN (SELECT COALESCE(SUM(size), 0) FROM diagrams WHERE space = NEW.space) + NEW.size > 16777216 THEN RAISE(ABORT, 'workspace_source_bytes') END;
  SELECT CASE WHEN COALESCE((SELECT new_diagrams FROM account_daily_usage WHERE user_id = NEW.write_actor AND day = NEW.write_day), 0) >=
    (SELECT daily_new_diagrams FROM account_plans WHERE id = COALESCE((SELECT plan_id FROM account_plan_assignments WHERE user_id = NEW.write_actor), 'free'))
    THEN RAISE(ABORT, 'allowance_new_diagrams') END;
  INSERT INTO account_daily_usage (user_id, day, new_diagrams) VALUES (NEW.write_actor, NEW.write_day, 1)
    ON CONFLICT(user_id, day) DO UPDATE SET new_diagrams = new_diagrams + 1;
END;

CREATE TRIGGER diagrams_edit_allowance BEFORE UPDATE OF source_key ON diagrams WHEN NEW.source_key IS NOT OLD.source_key BEGIN
  SELECT CASE WHEN NEW.write_actor IS NULL OR NEW.write_day IS NULL THEN RAISE(ABORT, 'missing_write_actor') END;
  SELECT CASE WHEN (SELECT COALESCE(SUM(size), 0) FROM diagrams WHERE space = NEW.space) - OLD.size + NEW.size > 16777216 THEN RAISE(ABORT, 'workspace_source_bytes') END;
  SELECT CASE WHEN COALESCE((SELECT saved_edits FROM account_daily_usage WHERE user_id = NEW.write_actor AND day = NEW.write_day), 0) >=
    (SELECT daily_saved_edits FROM account_plans WHERE id = COALESCE((SELECT plan_id FROM account_plan_assignments WHERE user_id = NEW.write_actor), 'free'))
    THEN RAISE(ABORT, 'allowance_saved_edits') END;
  INSERT INTO account_daily_usage (user_id, day, saved_edits) VALUES (NEW.write_actor, NEW.write_day, 1)
    ON CONFLICT(user_id, day) DO UPDATE SET saved_edits = saved_edits + 1;
END;

-- Ephemeral transaction assertions; a completed batch removes its assertion row.
CREATE TABLE diagram_write_guards (
 id TEXT PRIMARY KEY,
 valid INTEGER NOT NULL CONSTRAINT diagram_write_conflict CHECK (valid = 1)
);
