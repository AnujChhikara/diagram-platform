-- Bind retry keys to their request and commit receipts atomically with diagram writes.
ALTER TABLE idempotency_keys ADD COLUMN request_hash TEXT;
