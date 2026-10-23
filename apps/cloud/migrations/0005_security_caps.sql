CREATE TRIGGER security_token_cap BEFORE INSERT ON api_tokens
WHEN (SELECT COUNT(*) FROM api_tokens WHERE user_id = NEW.user_id) >= 20
BEGIN
  SELECT RAISE(ABORT, 'security:token-limit');
END;

CREATE TRIGGER security_membership_cap BEFORE INSERT ON team_members
BEGIN
  SELECT RAISE(ABORT, 'security:user-team-limit') WHERE (SELECT COUNT(*) FROM team_members WHERE user_id = NEW.user_id) >= 20;
  SELECT RAISE(ABORT, 'security:member-limit') WHERE (SELECT COUNT(*) FROM team_members WHERE team_id = NEW.team_id) >= 100;
END;

CREATE TRIGGER security_last_owner_update BEFORE UPDATE OF role ON team_members
WHEN OLD.role = 'owner' AND NEW.role != 'owner' AND EXISTS (SELECT 1 FROM teams WHERE id = OLD.team_id)
BEGIN
  SELECT RAISE(ABORT, 'security:last-owner') WHERE (SELECT COUNT(*) FROM team_members WHERE team_id = OLD.team_id AND role = 'owner') <= 1;
END;

CREATE TRIGGER security_last_owner_delete BEFORE DELETE ON team_members
WHEN OLD.role = 'owner' AND EXISTS (SELECT 1 FROM teams WHERE id = OLD.team_id)
BEGIN
  SELECT RAISE(ABORT, 'security:last-owner') WHERE (SELECT COUNT(*) FROM team_members WHERE team_id = OLD.team_id AND role = 'owner') <= 1;
END;

CREATE TRIGGER security_invite_cap BEFORE INSERT ON team_invites
BEGIN
  DELETE FROM team_invites WHERE team_id = NEW.team_id AND expires_at <= NEW.created_at;
  SELECT RAISE(ABORT, 'security:invite-limit') WHERE (SELECT COUNT(*) FROM team_invites WHERE team_id = NEW.team_id) >= 20;
END;

CREATE TRIGGER security_session_cap BEFORE INSERT ON sessions
BEGIN
  DELETE FROM sessions WHERE user_id = NEW.user_id AND expires_at <= NEW.created_at;
  DELETE FROM sessions WHERE user_id = NEW.user_id AND id NOT IN (SELECT id FROM sessions WHERE user_id = NEW.user_id ORDER BY created_at DESC, rowid DESC LIMIT 19);
END;
