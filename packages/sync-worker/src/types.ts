export interface Env {
  DB: D1Database;
  BLOBS: R2Bucket;
  /** "auto" (both single-token and multi-user OAuth), "single", or "multi" */
  AUTH_MODE?: string;
  /** Max total blob bytes stored per user (default 5 GiB). */
  MAX_USER_BYTES?: string;
  /** Max single blob size in bytes (default 128 MiB). */
  MAX_BLOB_BYTES?: string;
  /** Mode A: personal single-user bearer token (set via `wrangler secret put SYNC_TOKEN`). */
  SYNC_TOKEN?: string;
  /** Optional dedicated admin token for `/admin` dashboard (defaults to `SYNC_TOKEN` if unset). */
  ADMIN_TOKEN?: string;
  /** Mode B: GitHub OAuth credentials (set via `wrangler secret put`). */
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  /** HMAC signing key for OAuth state parameters (set via `wrangler secret put SESSION_SECRET`). */
  SESSION_SECRET?: string;
}

export type AuthIdentity = {
  userId: string;
  login: string;
  mode: "single" | "multi";
  tokenId?: string;
};

export type KvSyncEntry = {
  key: string;
  value: string | null;
  encrypted: boolean;
  updatedAt: number;
  deleted: boolean;
};

export type ManifestFile = {
  path: string;
  hash: string;
  size: number;
  mtime: number;
  encrypted: boolean;
};

export type ProjectManifestPayload = {
  name: string;
  baseRevision?: number;
  encrypted?: boolean;
  files: ManifestFile[];
};
