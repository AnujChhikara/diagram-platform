-- Derived from migrations 0001–0005; no production data.

CREATE INDEX api_tokens_user ON api_tokens (user_id);

CREATE INDEX diagram_versions_source_key ON diagram_versions(source_key);

CREATE INDEX diagrams_source_key ON diagrams(source_key);

CREATE INDEX diagrams_space ON diagrams (space);

CREATE UNIQUE INDEX diagrams_space_name ON diagrams (space, name);

CREATE INDEX sessions_user ON sessions (user_id);

CREATE INDEX team_invites_team ON team_invites (team_id);

CREATE INDEX team_members_user ON team_members (user_id);

CREATE TABLE account_daily_usage (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  new_diagrams INTEGER NOT NULL DEFAULT 0 CHECK (new_diagrams >= 0),
  saved_edits INTEGER NOT NULL DEFAULT 0 CHECK (saved_edits >= 0),
  PRIMARY KEY (user_id, day)
);

CREATE TABLE account_plan_assignments (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES account_plans(id)
);

CREATE TABLE account_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  daily_new_diagrams INTEGER NOT NULL CHECK (daily_new_diagrams >= 0),
  daily_saved_edits INTEGER NOT NULL CHECK (daily_saved_edits >= 0)
);

CREATE TABLE api_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);

CREATE TABLE diagram_versions (
  diagram_id TEXT NOT NULL REFERENCES diagrams (id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL, source_key TEXT,
  PRIMARY KEY (diagram_id, version)
);

CREATE TABLE diagram_write_guards (
 id TEXT PRIMARY KEY,
 valid INTEGER NOT NULL CONSTRAINT diagram_write_conflict CHECK (valid = 1)
);

CREATE TABLE diagrams (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT,
  version INTEGER NOT NULL,
  size INTEGER NOT NULL,
  share_token TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
, space TEXT NOT NULL DEFAULT '', source_key TEXT, write_actor TEXT REFERENCES users(id), write_day TEXT);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE team_invites (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
  created_by TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE team_members (
  team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (team_id, user_id)
);

CREATE TABLE teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at INTEGER NOT NULL
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT,
  avatar_url TEXT,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER NOT NULL
);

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

CREATE TRIGGER security_invite_cap BEFORE INSERT ON team_invites
BEGIN
  DELETE FROM team_invites WHERE team_id = NEW.team_id AND expires_at <= NEW.created_at;
  SELECT RAISE(ABORT, 'security:invite-limit') WHERE (SELECT COUNT(*) FROM team_invites WHERE team_id = NEW.team_id) >= 20;
END;

CREATE TRIGGER security_last_owner_delete BEFORE DELETE ON team_members
WHEN OLD.role = 'owner' AND EXISTS (SELECT 1 FROM teams WHERE id = OLD.team_id)
BEGIN
  SELECT RAISE(ABORT, 'security:last-owner') WHERE (SELECT COUNT(*) FROM team_members WHERE team_id = OLD.team_id AND role = 'owner') <= 1;
END;

CREATE TRIGGER security_last_owner_update BEFORE UPDATE OF role ON team_members
WHEN OLD.role = 'owner' AND NEW.role != 'owner' AND EXISTS (SELECT 1 FROM teams WHERE id = OLD.team_id)
BEGIN
  SELECT RAISE(ABORT, 'security:last-owner') WHERE (SELECT COUNT(*) FROM team_members WHERE team_id = OLD.team_id AND role = 'owner') <= 1;
END;

CREATE TRIGGER security_membership_cap BEFORE INSERT ON team_members
BEGIN
  SELECT RAISE(ABORT, 'security:user-team-limit') WHERE (SELECT COUNT(*) FROM team_members WHERE user_id = NEW.user_id) >= 20;
  SELECT RAISE(ABORT, 'security:member-limit') WHERE (SELECT COUNT(*) FROM team_members WHERE team_id = NEW.team_id) >= 100;
END;

CREATE TRIGGER security_session_cap BEFORE INSERT ON sessions
BEGIN
  DELETE FROM sessions WHERE user_id = NEW.user_id AND expires_at <= NEW.created_at;
  DELETE FROM sessions WHERE user_id = NEW.user_id AND id NOT IN (SELECT id FROM sessions WHERE user_id = NEW.user_id ORDER BY created_at DESC, rowid DESC LIMIT 19);
END;

CREATE TRIGGER security_token_cap BEFORE INSERT ON api_tokens
WHEN (SELECT COUNT(*) FROM api_tokens WHERE user_id = NEW.user_id) >= 20
BEGIN
  SELECT RAISE(ABORT, 'security:token-limit');
END;
