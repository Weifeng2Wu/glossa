-- Server-assigned change sequence for KV pulls.
--
-- `updated_at` comes from the client's clock and decides last-write-wins, but it cannot be
-- a pull cursor: a device whose clock runs behind writes rows "in the past", and every
-- other device that already holds a later cursor would never see them. `seq` is assigned
-- by the server on every write and only grows, so `?since=<seq>` never skips a change.
ALTER TABLE kv_entries ADD COLUMN seq INTEGER NOT NULL DEFAULT 0;

-- Existing rows keep their order; new writes continue above the largest value.
UPDATE kv_entries SET seq = updated_at;

CREATE INDEX IF NOT EXISTS idx_kv_entries_seq ON kv_entries(user_id, seq);

-- Speeds up garbage collection of blobs no manifest references.
CREATE INDEX IF NOT EXISTS idx_blobs_user_created ON blobs(user_id, created_at);
