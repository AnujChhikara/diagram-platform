-- Admin writes use a NULL write_actor so ordinary daily allowances do not apply.
DROP TRIGGER IF EXISTS diagrams_create_allowance;
CREATE TRIGGER diagrams_create_allowance BEFORE INSERT ON diagrams BEGIN
  SELECT CASE WHEN (SELECT COUNT(*) FROM diagrams WHERE space = NEW.space) >= 500 THEN RAISE(ABORT, 'workspace_full') END;
  SELECT CASE WHEN (SELECT COALESCE(SUM(size), 0) FROM diagrams WHERE space = NEW.space) + NEW.size > 16777216 THEN RAISE(ABORT, 'workspace_source_bytes') END;
  SELECT CASE WHEN NEW.write_actor IS NOT NULL AND COALESCE((SELECT new_diagrams FROM account_daily_usage WHERE user_id = NEW.write_actor AND day = NEW.write_day), 0) >=
    (SELECT daily_new_diagrams FROM account_plans WHERE id = COALESCE((SELECT plan_id FROM account_plan_assignments WHERE user_id = NEW.write_actor), 'free'))
    THEN RAISE(ABORT, 'allowance_new_diagrams') END;
  INSERT INTO account_daily_usage (user_id, day, new_diagrams)
  SELECT NEW.write_actor, NEW.write_day, 1 WHERE NEW.write_actor IS NOT NULL
  ON CONFLICT(user_id, day) DO UPDATE SET new_diagrams = new_diagrams + 1;
END;

DROP TRIGGER IF EXISTS diagrams_edit_allowance;
CREATE TRIGGER diagrams_edit_allowance BEFORE UPDATE OF source_key ON diagrams WHEN NEW.source_key IS NOT OLD.source_key BEGIN
  SELECT CASE WHEN (SELECT COALESCE(SUM(size), 0) FROM diagrams WHERE space = NEW.space) - OLD.size + NEW.size > 16777216 THEN RAISE(ABORT, 'workspace_source_bytes') END;
  SELECT CASE WHEN NEW.write_actor IS NOT NULL AND COALESCE((SELECT saved_edits FROM account_daily_usage WHERE user_id = NEW.write_actor AND day = NEW.write_day), 0) >=
    (SELECT daily_saved_edits FROM account_plans WHERE id = COALESCE((SELECT plan_id FROM account_plan_assignments WHERE user_id = NEW.write_actor), 'free'))
    THEN RAISE(ABORT, 'allowance_saved_edits') END;
  INSERT INTO account_daily_usage (user_id, day, saved_edits)
  SELECT NEW.write_actor, NEW.write_day, 1 WHERE NEW.write_actor IS NOT NULL
  ON CONFLICT(user_id, day) DO UPDATE SET saved_edits = saved_edits + 1;
END;