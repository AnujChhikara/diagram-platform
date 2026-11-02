-- Separate credential metadata preserves existing session and API-token schemas.
CREATE TABLE admin_session_credentials (
 session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
 fingerprint TEXT NOT NULL
);
CREATE TABLE admin_token_credentials (
 token_id TEXT PRIMARY KEY REFERENCES api_tokens(id) ON DELETE CASCADE,
 fingerprint TEXT NOT NULL
);
