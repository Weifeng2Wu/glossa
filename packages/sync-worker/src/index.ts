import {
  authenticateAdmin,
  handleAdminDeleteUser,
  handleAdminOverview,
  handleAdminRevokeToken,
  renderAdminHtml,
} from "./admin.ts";
import {
  authCapabilities,
  authenticateRequest,
  handleGithubCallback,
  handleGithubStart,
} from "./auth.ts";
import { generateSyncToken, sha256Hex } from "./crypto.ts";
import {
  handleAccountOverview,
  handleUserAccountDelete,
  handleUserKvWipe,
  handleUserProjectDelete,
  handleUserTokenList,
  handleUserTokenRevoke,
} from "./portal.ts";
import { renderUserPortalHtml } from "./portal-html.ts";
import type { AuthIdentity, Env, KvSyncEntry, ProjectManifestPayload } from "./types.ts";

const WORKER_VERSION = "1.0.13";
const DEFAULT_MAX_BLOB_BYTES = 128 * 1024 * 1024; // 128 MiB
const MAX_KV_BATCH = 200;
const MAX_KV_VALUE_BYTES = 2 * 1024 * 1024;
const HASH_RE = /^[a-f0-9]{64}$/;
const PROJECT_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

function parseLimit(raw: string | undefined, fallback: number): number {
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** Optional per-user quota: unset or <= 0 means unlimited (default for self-hosted deployments). */
function parseOptionalLimit(raw: string | undefined): number | null {
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function logEvent(level: "info" | "warn" | "error", event: string, data: Record<string, unknown>) {
  console.log(JSON.stringify({ level, event, ts: Date.now(), ...data }));
}

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

async function readJsonBody<T>(request: Request, maxBytes = 4 * 1024 * 1024): Promise<T> {
  const lenHeader = request.headers.get("Content-Length");
  if (lenHeader && Number.parseInt(lenHeader, 10) > maxBytes) {
    throw new HttpError(413, "PAYLOAD_TOO_LARGE");
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new HttpError(413, "PAYLOAD_TOO_LARGE");
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(400, "INVALID_JSON");
  }
}

class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

async function userBlobUsage(env: Env, userId: string): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT COALESCE(SUM(size), 0) AS total FROM blobs WHERE user_id = ?",
  )
    .bind(userId)
    .first<{ total: number }>();
  return Number(row?.total ?? 0);
}

async function handleKvGet(url: URL, env: Env, identity: AuthIdentity): Promise<Response> {
  const sinceRaw = url.searchParams.get("since") ?? "0";
  const since = Math.max(0, Number.parseInt(sinceRaw, 10) || 0);
  const { results } = await env.DB.prepare(
    `SELECT key, value, encrypted, updated_at, deleted
     FROM kv_entries
     WHERE user_id = ? AND updated_at > ?
     ORDER BY updated_at ASC
     LIMIT 1000`,
  )
    .bind(identity.userId, since)
    .all<{
      key: string;
      value: string | null;
      encrypted: number;
      updated_at: number;
      deleted: number;
    }>();

  const entries: KvSyncEntry[] = (results ?? []).map((row) => ({
    key: row.key,
    value: row.value,
    encrypted: row.encrypted === 1,
    updatedAt: row.updated_at,
    deleted: row.deleted === 1,
  }));
  const cursor = entries.reduce((max, entry) => Math.max(max, entry.updatedAt), since);
  return jsonResponse({ entries, cursor, serverTime: Date.now() });
}

async function handleKvPost(request: Request, env: Env, identity: AuthIdentity): Promise<Response> {
  const payload = await readJsonBody<{ entries?: unknown[] }>(request, 8 * 1024 * 1024);
  if (!Array.isArray(payload.entries) || payload.entries.length > MAX_KV_BATCH) {
    throw new HttpError(400, "INVALID_KV_BATCH");
  }
  const encoder = new TextEncoder();
  const applied: string[] = [];
  const conflicts: KvSyncEntry[] = [];
  let cursor = 0;

  for (const raw of payload.entries) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const key = typeof item.key === "string" ? item.key.trim() : "";
    if (!key || key.length > 512) throw new HttpError(400, "INVALID_KV_KEY");
    const deleted = item.deleted === true;
    const encrypted = item.encrypted === true;
    const value = deleted ? null : typeof item.value === "string" ? item.value : null;
    if (value !== null && encoder.encode(value).byteLength > MAX_KV_VALUE_BYTES) {
      throw new HttpError(413, "KV_VALUE_TOO_LARGE");
    }
    const updatedAt =
      typeof item.updatedAt === "number" && Number.isFinite(item.updatedAt) && item.updatedAt > 0
        ? Math.floor(item.updatedAt)
        : Date.now();

    const existing = await env.DB.prepare(
      "SELECT key, value, encrypted, updated_at, deleted FROM kv_entries WHERE user_id = ? AND key = ? LIMIT 1",
    )
      .bind(identity.userId, key)
      .first<{
        key: string;
        value: string | null;
        encrypted: number;
        updated_at: number;
        deleted: number;
      }>();

    if (existing && existing.updated_at > updatedAt) {
      conflicts.push({
        key: existing.key,
        value: existing.value,
        encrypted: existing.encrypted === 1,
        updatedAt: existing.updated_at,
        deleted: existing.deleted === 1,
      });
      cursor = Math.max(cursor, existing.updated_at);
      continue;
    }

    await env.DB.prepare(
      `INSERT INTO kv_entries (user_id, key, value, encrypted, updated_at, deleted)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET
         value = excluded.value,
         encrypted = excluded.encrypted,
         updated_at = excluded.updated_at,
         deleted = excluded.deleted`,
    )
      .bind(identity.userId, key, value, encrypted ? 1 : 0, updatedAt, deleted ? 1 : 0)
      .run();
    applied.push(key);
    cursor = Math.max(cursor, updatedAt);
  }

  return jsonResponse({ applied, conflicts, cursor, serverTime: Date.now() });
}

async function handleProjectsList(env: Env, identity: AuthIdentity): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT project_id, name, revision, file_count, total_bytes, encrypted, updated_at
     FROM projects
     WHERE user_id = ?
     ORDER BY updated_at DESC`,
  )
    .bind(identity.userId)
    .all<{
      project_id: string;
      name: string;
      revision: number;
      file_count: number;
      total_bytes: number;
      encrypted: number;
      updated_at: number;
    }>();

  const usedBytes = await userBlobUsage(env, identity.userId);
  const maxBytes = parseOptionalLimit(env.MAX_USER_BYTES);
  return jsonResponse({
    projects: (results ?? []).map((row) => ({
      projectId: row.project_id,
      name: row.name,
      revision: row.revision,
      fileCount: row.file_count,
      totalBytes: row.total_bytes,
      encrypted: row.encrypted === 1,
      updatedAt: row.updated_at,
    })),
    quota: { usedBytes, maxBytes },
  });
}

async function handleManifestGet(
  projectId: string,
  env: Env,
  identity: AuthIdentity,
): Promise<Response> {
  if (!PROJECT_ID_RE.test(projectId)) throw new HttpError(400, "INVALID_PROJECT_ID");
  const row = await env.DB.prepare(
    `SELECT project_id, name, revision, manifest_json, file_count, total_bytes, encrypted, updated_at
     FROM projects
     WHERE user_id = ? AND project_id = ?
     LIMIT 1`,
  )
    .bind(identity.userId, projectId)
    .first<{
      project_id: string;
      name: string;
      revision: number;
      manifest_json: string;
      file_count: number;
      total_bytes: number;
      encrypted: number;
      updated_at: number;
    }>();

  if (!row) {
    return jsonResponse({
      projectId,
      name: "",
      revision: 0,
      encrypted: false,
      files: [],
      updatedAt: 0,
    });
  }
  return jsonResponse({
    projectId: row.project_id,
    name: row.name,
    revision: row.revision,
    encrypted: row.encrypted === 1,
    files: JSON.parse(row.manifest_json),
    fileCount: row.file_count,
    totalBytes: row.total_bytes,
    updatedAt: row.updated_at,
  });
}

async function handleManifestPost(
  projectId: string,
  request: Request,
  env: Env,
  identity: AuthIdentity,
): Promise<Response> {
  if (!PROJECT_ID_RE.test(projectId)) throw new HttpError(400, "INVALID_PROJECT_ID");
  const payload = await readJsonBody<ProjectManifestPayload>(request, 8 * 1024 * 1024);
  if (!Array.isArray(payload.files) || payload.files.length > 50_000) {
    throw new HttpError(400, "INVALID_MANIFEST");
  }
  const name =
    typeof payload.name === "string" && payload.name.trim()
      ? payload.name.trim().slice(0, 120)
      : projectId;
  let totalBytes = 0;
  for (const file of payload.files) {
    if (
      !file ||
      typeof file.path !== "string" ||
      !file.path ||
      file.path.length > 1024 ||
      !HASH_RE.test(file.hash) ||
      typeof file.size !== "number" ||
      file.size < 0
    ) {
      throw new HttpError(400, "INVALID_MANIFEST_ENTRY");
    }
    totalBytes += file.size;
  }

  const existing = await env.DB.prepare(
    "SELECT revision, manifest_json, updated_at FROM projects WHERE user_id = ? AND project_id = ? LIMIT 1",
  )
    .bind(identity.userId, projectId)
    .first<{ revision: number; manifest_json: string; updated_at: number }>();

  const currentRev = existing?.revision ?? 0;
  if (payload.baseRevision !== undefined && payload.baseRevision !== currentRev) {
    return jsonResponse(
      {
        error: "REVISION_CONFLICT",
        revision: currentRev,
        files: existing ? JSON.parse(existing.manifest_json) : [],
      },
      409,
    );
  }

  const nextRev = currentRev + 1;
  const now = Date.now();
  const manifestJson = JSON.stringify(payload.files);
  await env.DB.prepare(
    `INSERT INTO projects (user_id, project_id, name, revision, manifest_json, file_count, total_bytes, encrypted, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, project_id) DO UPDATE SET
       name = excluded.name,
       revision = excluded.revision,
       manifest_json = excluded.manifest_json,
       file_count = excluded.file_count,
       total_bytes = excluded.total_bytes,
       encrypted = excluded.encrypted,
       updated_at = excluded.updated_at`,
  )
    .bind(
      identity.userId,
      projectId,
      name,
      nextRev,
      manifestJson,
      payload.files.length,
      totalBytes,
      payload.encrypted ? 1 : 0,
      now,
    )
    .run();

  return jsonResponse({ projectId, revision: nextRev, updatedAt: now });
}

async function handleBlobDiff(
  request: Request,
  env: Env,
  identity: AuthIdentity,
): Promise<Response> {
  const payload = await readJsonBody<{ hashes?: unknown[] }>(request, 4 * 1024 * 1024);
  if (!Array.isArray(payload.hashes) || payload.hashes.length > 5000) {
    throw new HttpError(400, "INVALID_HASH_LIST");
  }
  const unique = [
    ...new Set(payload.hashes.filter((h): h is string => typeof h === "string" && HASH_RE.test(h))),
  ];
  if (!unique.length) return jsonResponse({ needed: [] });

  const existing = new Set<string>();
  const CHUNK = 80;
  for (let start = 0; start < unique.length; start += CHUNK) {
    const slice = unique.slice(start, start + CHUNK);
    const placeholders = slice.map(() => "?").join(",");
    const { results } = await env.DB.prepare(
      `SELECT hash FROM blobs WHERE user_id = ? AND hash IN (${placeholders})`,
    )
      .bind(identity.userId, ...slice)
      .all<{ hash: string }>();
    for (const row of results ?? []) existing.add(row.hash);
  }
  return jsonResponse({ needed: unique.filter((hash) => !existing.has(hash)) });
}

async function handleBlobPut(
  hash: string,
  request: Request,
  env: Env,
  identity: AuthIdentity,
): Promise<Response> {
  if (!HASH_RE.test(hash)) throw new HttpError(400, "INVALID_BLOB_HASH");
  if (!request.body) throw new HttpError(400, "EMPTY_BODY");

  const maxBlob = parseLimit(env.MAX_BLOB_BYTES, DEFAULT_MAX_BLOB_BYTES);
  const maxUser = parseOptionalLimit(env.MAX_USER_BYTES);
  const contentLength = Number.parseInt(request.headers.get("Content-Length") ?? "", 10);
  if (Number.isFinite(contentLength) && contentLength > maxBlob) {
    throw new HttpError(413, "BLOB_TOO_LARGE");
  }

  const already = await env.DB.prepare(
    "SELECT size FROM blobs WHERE user_id = ? AND hash = ? LIMIT 1",
  )
    .bind(identity.userId, hash)
    .first<{ size: number }>();
  if (already) {
    // Drain/cancel body to avoid resource leaks; blob is immutable and already stored.
    await request.body.cancel().catch(() => {});
    return jsonResponse({ hash, size: already.size, deduplicated: true });
  }

  const used = await userBlobUsage(env, identity.userId);
  const expectedSize = Number.isFinite(contentLength) && contentLength >= 0 ? contentLength : 0;
  if (maxUser !== null && used + expectedSize > maxUser) {
    await request.body.cancel().catch(() => {});
    throw new HttpError(413, "QUOTA_EXCEEDED");
  }

  const r2Key = `${identity.userId}/blobs/${hash}`;
  const stored = await env.BLOBS.put(r2Key, request.body, {
    httpMetadata: {
      contentType: "application/octet-stream",
    },
    customMetadata: {
      userId: identity.userId,
      hash,
    },
  });
  if (!stored) throw new HttpError(500, "R2_WRITE_FAILED");
  if (stored.size > maxBlob || (maxUser !== null && used + stored.size > maxUser)) {
    await env.BLOBS.delete(r2Key);
    throw new HttpError(413, stored.size > maxBlob ? "BLOB_TOO_LARGE" : "QUOTA_EXCEEDED");
  }

  await env.DB.prepare(
    "INSERT OR IGNORE INTO blobs (user_id, hash, size, created_at) VALUES (?, ?, ?, ?)",
  )
    .bind(identity.userId, hash, stored.size, Date.now())
    .run();

  return jsonResponse({ hash, size: stored.size, deduplicated: false }, 201);
}

async function handleBlobGet(hash: string, env: Env, identity: AuthIdentity): Promise<Response> {
  if (!HASH_RE.test(hash)) throw new HttpError(400, "INVALID_BLOB_HASH");
  const object = await env.BLOBS.get(`${identity.userId}/blobs/${hash}`);
  if (!object) throw new HttpError(404, "BLOB_NOT_FOUND");
  return new Response(object.body, {
    status: 200,
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(object.size),
      ETag: object.httpEtag,
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}

async function handleTokenCreate(
  request: Request,
  env: Env,
  identity: AuthIdentity,
): Promise<Response> {
  if (identity.mode !== "multi") {
    throw new HttpError(400, "TOKENS_REQUIRE_MULTI_MODE");
  }
  const body = await readJsonBody<{ label?: string }>(request, 4096);
  const label =
    typeof body.label === "string" && body.label.trim()
      ? body.label.trim().slice(0, 64)
      : "Desktop";
  const rawToken = generateSyncToken();
  const tokenHash = await sha256Hex(rawToken);
  const id = `tok_${crypto.randomUUID().replace(/-/g, "")}`;
  const now = Date.now();
  await env.DB.prepare(
    "INSERT INTO sync_tokens (id, user_id, token_hash, label, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(id, identity.userId, tokenHash, label, now, now)
    .run();
  return jsonResponse({ id, label, token: rawToken, createdAt: now }, 201);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    try {
      // Public endpoints
      if (method === "GET" && (pathname === "/account" || pathname === "/account/")) {
        return renderUserPortalHtml();
      }
      if (method === "GET" && pathname === "/") {
        const accept = request.headers.get("Accept") ?? "";
        if (accept.includes("text/html")) {
          return renderUserPortalHtml();
        }
      }
      if (method === "GET" && (pathname === "/v1/health" || pathname === "/")) {
        const caps = authCapabilities(env);
        return jsonResponse({
          ok: true,
          service: "glossa-sync",
          version: WORKER_VERSION,
          mode: caps.mode,
          githubOAuth: caps.githubOAuth,
          capabilities: { d1: Boolean(env.DB), r2: Boolean(env.BLOBS) },
          serverTime: Date.now(),
        });
      }
      if (method === "GET" && pathname === "/v1/auth/github/start") {
        return handleGithubStart(request, env);
      }
      if (method === "GET" && pathname === "/v1/auth/github/callback") {
        return handleGithubCallback(request, env);
      }
      if (method === "GET" && (pathname === "/admin" || pathname === "/admin/")) {
        return renderAdminHtml();
      }
      if (pathname.startsWith("/v1/admin/")) {
        if (!(await authenticateAdmin(request, env))) {
          return jsonResponse({ error: "UNAUTHORIZED" }, 401);
        }
        if (method === "GET" && pathname === "/v1/admin/overview") {
          return handleAdminOverview(env);
        }
        const revokeMatch = /^\/v1\/admin\/tokens\/([^/]+)\/revoke$/.exec(pathname);
        if (method === "POST" && revokeMatch?.[1]) {
          return handleAdminRevokeToken(decodeURIComponent(revokeMatch[1]), env);
        }
        const deleteUserMatch = /^\/v1\/admin\/users\/([^/]+)$/.exec(pathname);
        if (method === "DELETE" && deleteUserMatch?.[1]) {
          return handleAdminDeleteUser(decodeURIComponent(deleteUserMatch[1]), env);
        }
        return jsonResponse({ error: "NOT_FOUND" }, 404);
      }

      // Authenticated endpoints
      const identity = await authenticateRequest(request, env, ctx);
      if (!identity) {
        return jsonResponse({ error: "UNAUTHORIZED" }, 401);
      }

      if (method === "GET" && pathname === "/v1/auth/me") {
        const usedBytes = await userBlobUsage(env, identity.userId);
        const maxBytes = parseOptionalLimit(env.MAX_USER_BYTES);
        return jsonResponse({
          userId: identity.userId,
          login: identity.login,
          mode: identity.mode,
          quota: { usedBytes, maxBytes },
        });
      }
      if (method === "GET" && pathname === "/v1/account/overview") {
        return handleAccountOverview(env, identity);
      }
      if (method === "DELETE" && pathname === "/v1/account/kv") {
        return handleUserKvWipe(env, identity);
      }
      if (method === "DELETE" && pathname === "/v1/account") {
        return handleUserAccountDelete(env, identity);
      }
      if (method === "GET" && pathname === "/v1/auth/tokens") {
        return handleUserTokenList(env, identity);
      }
      if (method === "POST" && pathname === "/v1/auth/tokens") {
        return handleTokenCreate(request, env, identity);
      }
      const userTokenMatch = /^\/v1\/auth\/tokens\/([^/]+)$/.exec(pathname);
      if (method === "DELETE" && userTokenMatch?.[1]) {
        return handleUserTokenRevoke(decodeURIComponent(userTokenMatch[1]), env, identity);
      }
      if (method === "GET" && pathname === "/v1/sync/kv") {
        return handleKvGet(url, env, identity);
      }
      if (method === "POST" && pathname === "/v1/sync/kv") {
        return handleKvPost(request, env, identity);
      }
      if (method === "GET" && pathname === "/v1/sync/projects") {
        return handleProjectsList(env, identity);
      }
      const deleteProjectMatch = /^\/v1\/sync\/projects\/([^/]+)$/.exec(pathname);
      if (method === "DELETE" && deleteProjectMatch?.[1]) {
        return handleUserProjectDelete(decodeURIComponent(deleteProjectMatch[1]), env, identity);
      }

      const manifestMatch = /^\/v1\/sync\/projects\/([^/]+)\/manifest$/.exec(pathname);
      if (manifestMatch?.[1]) {
        const projectId = decodeURIComponent(manifestMatch[1]);
        if (method === "GET") return handleManifestGet(projectId, env, identity);
        if (method === "POST") return handleManifestPost(projectId, request, env, identity);
      }

      const diffMatch = /^\/v1\/sync\/projects\/([^/]+)\/diff$/.exec(pathname);
      if (diffMatch?.[1] && method === "POST") {
        return handleBlobDiff(request, env, identity);
      }

      const blobMatch = /^\/v1\/sync\/blobs\/([a-f0-9]{64})$/.exec(pathname);
      if (blobMatch?.[1]) {
        if (method === "PUT") return handleBlobPut(blobMatch[1], request, env, identity);
        if (method === "GET") return handleBlobGet(blobMatch[1], env, identity);
      }

      return jsonResponse({ error: "NOT_FOUND" }, 404);
    } catch (error) {
      if (error instanceof HttpError) {
        return jsonResponse({ error: error.code }, error.status);
      }
      logEvent("error", "sync_worker_unhandled", {
        method,
        pathname,
        message: error instanceof Error ? error.message : String(error),
      });
      return jsonResponse({ error: "INTERNAL_ERROR" }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
