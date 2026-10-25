ALTER TABLE account_plans ADD COLUMN team_workspaces INTEGER NOT NULL DEFAULT 0 CHECK (team_workspaces IN (0, 1));

INSERT OR IGNORE INTO account_plans (id, name, daily_new_diagrams, daily_saved_edits, team_workspaces)
VALUES ('contact', 'Contact', 20, 1000, 1);
