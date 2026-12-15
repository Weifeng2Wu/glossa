-- Glossa Sync D1 Schema (supports both Mode A single-token and Mode B multi-user OAuth)

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  github_id TEXT UNIQUE,
  login TEXT NOT NULL,
  avatar_url TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT 'Desktop',
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  revoked_at INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sync_tokens_user ON sync_tokens(user_id);

-- Settings, Global/Project Memory, Feeds, Saved Searches, and E2EE Vault entries.
-- Last-Write-Wins (LWW) by updated_at with soft-delete tombstones (deleted = 1).
CREATE TABLE IF NOT EXISTS kv_entries (
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT,
  encrypted INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, key)
);

CREATE INDEX IF NOT EXISTS idx_kv_entries_updated ON kv_entries(user_id, updated_at);

-- Project file manifests (JSON array/map of project-relative paths to content-addressed SHA-256 hashes).
CREATE TABLE IF NOT EXISTS projects (
  user_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  manifest_json TEXT NOT NULL,
  file_count INTEGER NOT NULL DEFAULT 0,
  total_bytes INTEGER NOT NULL DEFAULT 0,
  encrypted INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, project_id)
);

CREATE INDEX IF NOT EXISTS idx_projects_updated ON projects(user_id, updated_at);

-- Per-user content-addressed R2 blob inventory (for fast diffing and quota accounting).
CREATE TABLE IF NOT EXISTS blobs (
  user_id TEXT NOT NULL,
  hash TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, hash)
);

CREATE INDEX IF NOT EXISTS idx_blobs_user ON blobs(user_id);
