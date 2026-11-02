-- Persistent admin-only IP lockout. IP addresses are stored as keyed hashes.
CREATE TABLE admin_login_attempts (
 ip_hash TEXT PRIMARY KEY,
 failures INTEGER NOT NULL CHECK (failures BETWEEN 1 AND 3),
 locked_until INTEGER NOT NULL DEFAULT 0,
 expires_at INTEGER NOT NULL
);
CREATE INDEX admin_login_attempts_expiry ON admin_login_attempts(expires_at);
