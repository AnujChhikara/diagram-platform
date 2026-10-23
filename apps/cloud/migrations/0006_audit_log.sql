-- Non-destructive: adds audit logging and idempotency support for write endpoints.

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  operation TEXT NOT NULL,
  resource TEXT NOT NULL,
  space TEXT NOT NULL,
  revision_before TEXT,
  revision_after TEXT,
  result TEXT NOT NULL,
  idempotency_key TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS audit_actor_time ON audit_log(actor, operation, created_at);
CREATE INDEX IF NOT EXISTS audit_resource_time ON audit_log(resource, created_at);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  actor TEXT NOT NULL,
  key TEXT NOT NULL,
  operation TEXT NOT NULL,
  resource TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (actor, key, operation)
);

CREATE INDEX IF NOT EXISTS idempotency_expires ON idempotency_keys(expires_at);
