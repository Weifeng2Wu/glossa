import {
  authenticateAdmin,
  handleAdminDeleteUser,
  handleAdminOverview,
  handleAdminRevokeToken,
} from "./admin.ts";
import {
  authCapabilities,
  authenticateRequest,
  handleGithubCallback,
  handleGithubStart,
} from "./auth.ts";
import { generateSyncToken, sha256Hex } from "./crypto.ts";
import { blobKey, collectUnreferencedBlobs } from "./gc.ts";
import {
  DEFAULT_MAX_BLOB_BYTES,
  decodePathSegment,
  HASH_RE,
  HttpError,
  jsonResponse,
  PROJECT_ID_RE,
  parseLimit,
  parseOptionalLimit,
  readJsonBody,
} from "./http.ts";
import {
  handleAccountOverview,
  handleUserAccountDelete,
  handleUserKvWipe,
  handleUserProjectDelete,
  handleUserTokenList,
  handleUserTokenRevoke,
} from "./portal.ts";
import type { AuthIdentity, Env, KvSyncEntry, ProjectManifestPayload } from "./types.ts";

const WORKER_VERSION = "1.0.13";
const MAX_KV_BATCH = 200;
const MAX_KV_VALUE_BYTES = 2 * 1024 * 1024;
const KV_PAGE_SIZE = 1000;
const MAX_MANIFEST_FILES = 50_000;
const D1_IN_CHUNK = 90;

function logEvent(level: "info" | "warn" | "error", event: string, data: Record<string, unknown>) {
  console.log(JSON.stringify({ level, event, ts: Date.now(), ...data }));
}

async function userBlobUsage(env: Env, userId: string): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT COALESCE(SUM(size), 0) AS total FROM blobs WHERE user_id = ?",
  )
    .bind(userId)
    .first<{ total: number }>();
  return Number(row?.total ?? 0);
}

type KvRow = {
  key: string;
  value: string | null;
  encrypted: number;
  updated_at: number;
  deleted: number;
  seq: number;
};

function kvEntryFromRow(row: KvRow): KvSyncEntry {
  return {
    key: row.key,
    value: row.value,
    encrypted: row.encrypted === 1,
    updatedAt: row.updated_at,
    deleted: row.deleted === 1,
  };
}

async function loadKvRows(env: Env, userId: string, keys: string[]): Promise<Map<string, KvRow>> {
  const rows = new Map<string, KvRow>();
  for (let start = 0; start < keys.length; start += D1_IN_CHUNK) {
    const slice = keys.slice(start, start + D1_IN_CHUNK);
    const { results } = await env.DB.prepare(
      `SELECT key, value, encrypted, updated_at, deleted, seq FROM kv_entries
       WHERE user_id = ? AND key IN (${slice.map(() => "?").join(",")})`,
    )
      .bind(userId, ...slice)
      .all<KvRow>();
    for (const row of results ?? []) rows.set(row.key, row);
  }
  return rows;
}

/**
 * Pull KV changes. `since` is the server-assigned `seq` cursor from a previous pull, never a
 * client timestamp; `hasMore` tells the client to pull again with the returned cursor.
 */
async function handleKvGet(url: URL, env: Env, identity: AuthIdentity): Promise<Response> {
  const since = Math.max(0, Number.parseInt(url.searchParams.get("since") ?? "0", 10) || 0);
  const { results } = await env.DB.prepare(
    `SELECT key, value, encrypted, updated_at, deleted, seq
     FROM kv_entries
     WHERE user_id = ? AND seq > ?
     ORDER BY seq ASC
     LIMIT ?`,
  )
    .bind(identity.userId, since, KV_PAGE_SIZE + 1)
    .all<KvRow>();

  const rows = results ?? [];
  const hasMore = rows.length > KV_PAGE_SIZE;
  const page = hasMore ? rows.slice(0, KV_PAGE_SIZE) : rows;
  const cursor = page.length ? (page[page.length - 1]?.seq ?? since) : since;
  return jsonResponse({
    entries: page.map(kvEntryFromRow),
    cursor,
    hasMore,
    serverTime: Date.now(),
  });
}

type KvWrite = {
  key: string;
  value: string | null;
  encrypted: boolean;
  updatedAt: number;
  deleted: boolean;
};

function parseKvWrite(raw: unknown, encoder: TextEncoder, now: number): KvWrite | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const key = typeof item.key === "string" ? item.key.trim() : "";
  if (!key || key.length > 512) throw new HttpError(400, "INVALID_KV_KEY");
  const deleted = item.deleted === true;
  const value = deleted ? null : typeof item.value === "string" ? item.value : null;
  if (value !== null && encoder.encode(value).byteLength > MAX_KV_VALUE_BYTES) {
    throw new HttpError(413, "KV_VALUE_TOO_LARGE");
  }
  const updatedAt =
    typeof item.updatedAt === "number" && Number.isFinite(item.updatedAt) && item.updatedAt > 0
      ? Math.floor(item.updatedAt)
      : now;
  return { key, value, encrypted: item.encrypted === true, updatedAt, deleted };
}

/**
 * Push KV writes with last-write-wins on the client's `updatedAt`. The whole batch costs a
 * handful of D1 queries (one lookup per 90 keys plus one batched upsert), and the upsert's
 * `WHERE` re-checks the timestamp so two devices racing on the same key cannot both win.
 */
async function handleKvPost(request: Request, env: Env, identity: AuthIdentity): Promise<Response> {
  const payload = await readJsonBody<{ entries?: unknown[] }>(request, 8 * 1024 * 1024);
  if (!Array.isArray(payload.entries) || payload.entries.length > MAX_KV_BATCH) {
    throw new HttpError(400, "INVALID_KV_BATCH");
  }
  const encoder = new TextEncoder();
  const now = Date.now();

  // Validate everything before writing anything; a repeated key keeps its newest write.
  const writes = new Map<string, KvWrite>();
  for (const raw of payload.entries) {
    const write = parseKvWrite(raw, encoder, now);
    if (!write) continue;
    const prior = writes.get(write.key);
    if (!prior || write.updatedAt >= prior.updatedAt) writes.set(write.key, write);
  }

  const existing = await loadKvRows(env, identity.userId, [...writes.keys()]);
  const conflicts: KvSyncEntry[] = [];
  const pending: KvWrite[] = [];
  for (const write of writes.values()) {
    const current = existing.get(write.key);
    if (current && current.updated_at > write.updatedAt) {
      conflicts.push(kvEntryFromRow(current));
    } else {
      pending.push(write);
    }
  }

  const applied: string[] = [];
  if (pending.length) {
    const statements = pending.map((write) =>
      env.DB.prepare(
        `INSERT INTO kv_entries (user_id, key, value, encrypted, updated_at, deleted, seq)
         VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM kv_entries WHERE user_id = ?))
         ON CONFLICT(user_id, key) DO UPDATE SET
           value = excluded.value,
           encrypted = excluded.encrypted,
           updated_at = excluded.updated_at,
           deleted = excluded.deleted,
           seq = excluded.seq
         WHERE excluded.updated_at >= kv_entries.updated_at`,
      ).bind(
        identity.userId,
        write.key,
        write.value,
        write.encrypted ? 1 : 0,
        write.updatedAt,
        write.deleted ? 1 : 0,
        identity.userId,
      ),
    );
    const results = await env.DB.batch(statements);
    const lost: string[] = [];
    results.forEach((result, index) => {
      const key = pending[index]?.key;
      if (!key) return;
      if ((result.meta?.changes ?? 0) > 0) applied.push(key);
      else lost.push(key);
    });
    // A concurrent newer write won the race: report it like any other conflict.
    if (lost.length) {
      const winners = await loadKvRows(env, identity.userId, lost);
      for (const row of winners.values()) conflicts.push(kvEntryFromRow(row));
    }
  }

  return jsonResponse({ applied, conflicts, serverTime: Date.now() });
}

type ProjectRow = {
  project_id: string;
  name: string;
  revision: number;
  manifest_json: string;
  file_count: number;
  total_bytes: number;
  encrypted: number;
  updated_at: number;
};

async function handleProjectsList(env: Env, identity: AuthIdentity): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT project_id, name, revision, file_count, total_bytes, encrypted, updated_at
     FROM projects
     WHERE user_id = ?
     ORDER BY updated_at DESC`,
  )
    .bind(identity.userId)
    .all<Omit<ProjectRow, "manifest_json">>();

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

async function loadProject(
  env: Env,
  userId: string,
  projectId: string,
): Promise<ProjectRow | null> {
  return env.DB.prepare(
    `SELECT project_id, name, revision, manifest_json, file_count, total_bytes, encrypted, updated_at
     FROM projects
     WHERE user_id = ? AND project_id = ?
     LIMIT 1`,
  )
    .bind(userId, projectId)
    .first<ProjectRow>();
}

function parseManifestFiles(json: string): unknown[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function handleManifestGet(
  projectId: string,
  env: Env,
  identity: AuthIdentity,
): Promise<Response> {
  if (!PROJECT_ID_RE.test(projectId)) throw new HttpError(400, "INVALID_PROJECT_ID");
  const row = await loadProject(env, identity.userId, projectId);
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
    files: parseManifestFiles(row.manifest_json),
    fileCount: row.file_count,
    totalBytes: row.total_bytes,
    updatedAt: row.updated_at,
  });
}

/**
 * Manifest paths are written to disk by every device that pulls the project, so the server
 * refuses anything that could escape the project root on any platform.
 */
export function isSafeManifestPath(path: string): boolean {
  if (!path || path.length > 1024) return false;
  if (path.startsWith("/") || path.includes("\\")) return false;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point.
  if (/[\u0000-\u001f]/.test(path)) return false;
  return path.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

async function handleManifestPost(
  projectId: string,
  request: Request,
  env: Env,
  identity: AuthIdentity,
  ctx: ExecutionContext,
): Promise<Response> {
  if (!PROJECT_ID_RE.test(projectId)) throw new HttpError(400, "INVALID_PROJECT_ID");
  const payload = await readJsonBody<ProjectManifestPayload>(request, 8 * 1024 * 1024);
  if (!Array.isArray(payload.files) || payload.files.length > MAX_MANIFEST_FILES) {
    throw new HttpError(400, "INVALID_MANIFEST");
  }
  const name =
    typeof payload.name === "string" && payload.name.trim()
      ? payload.name.trim().slice(0, 120)
      : projectId;
  let totalBytes = 0;
  const seen = new Set<string>();
  for (const file of payload.files) {
    if (
      !file ||
      typeof file.path !== "string" ||
      !isSafeManifestPath(file.path) ||
      seen.has(file.path) ||
      typeof file.hash !== "string" ||
      !HASH_RE.test(file.hash) ||
      typeof file.size !== "number" ||
      !Number.isFinite(file.size) ||
      file.size < 0 ||
      (file.mtime !== undefined && (typeof file.mtime !== "number" || !Number.isFinite(file.mtime)))
    ) {
      throw new HttpError(400, "INVALID_MANIFEST_ENTRY");
    }
    seen.add(file.path);
    totalBytes += file.size;
  }

  const existing = await loadProject(env, identity.userId, projectId);
  const currentRev = existing?.revision ?? 0;
  const conflict = (row: ProjectRow | null) =>
    jsonResponse(
      {
        error: "REVISION_CONFLICT",
        revision: row?.revision ?? 0,
        files: row ? parseManifestFiles(row.manifest_json) : [],
      },
      409,
    );
  if (payload.baseRevision !== undefined && payload.baseRevision !== currentRev) {
    return conflict(existing);
  }

  const now = Date.now();
  const manifestJson = JSON.stringify(payload.files);
  const encrypted = payload.encrypted ? 1 : 0;
  // Compare-and-swap on the revision we just read, so two devices committing on the same
  // base cannot both succeed.
  const result = existing
    ? await env.DB.prepare(
        `UPDATE projects
         SET name = ?, revision = revision + 1, manifest_json = ?, file_count = ?,
             total_bytes = ?, encrypted = ?, updated_at = ?
         WHERE user_id = ? AND project_id = ? AND revision = ?`,
      )
        .bind(
          name,
          manifestJson,
          payload.files.length,
          totalBytes,
          encrypted,
          now,
          identity.userId,
          projectId,
          currentRev,
        )
        .run()
    : await env.DB.prepare(
        `INSERT INTO projects (user_id, project_id, name, revision, manifest_json, file_count, total_bytes, encrypted, updated_at)
         VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, project_id) DO NOTHING`,
      )
        .bind(
          identity.userId,
          projectId,
          name,
          manifestJson,
          payload.files.length,
          totalBytes,
          encrypted,
          now,
        )
        .run();

  if ((result.meta?.changes ?? 0) === 0) {
    return conflict(await loadProject(env, identity.userId, projectId));
  }

  // Blobs dropped from this manifest stop counting against the quota once they age out.
  ctx.waitUntil(
    collectUnreferencedBlobs(env, identity.userId).catch((error) =>
      logEvent("warn", "blob_gc_failed", {
        message: error instanceof Error ? error.message : String(error),
      }),
    ),
  );

  return jsonResponse({ projectId, revision: currentRev + 1, updatedAt: now });
}

async function handleBlobDiff(
  projectId: string,
  request: Request,
  env: Env,
  identity: AuthIdentity,
): Promise<Response> {
  if (!PROJECT_ID_RE.test(projectId)) throw new HttpError(400, "INVALID_PROJECT_ID");
  const payload = await readJsonBody<{ hashes?: unknown[] }>(request, 4 * 1024 * 1024);
  if (!Array.isArray(payload.hashes) || payload.hashes.length > 5000) {
    throw new HttpError(400, "INVALID_HASH_LIST");
  }
  const unique = [
    ...new Set(payload.hashes.filter((h): h is string => typeof h === "string" && HASH_RE.test(h))),
  ];
  if (!unique.length) return jsonResponse({ needed: [] });

  const existing = new Set<string>();
  for (let start = 0; start < unique.length; start += D1_IN_CHUNK) {
    const slice = unique.slice(start, start + D1_IN_CHUNK);
    const { results } = await env.DB.prepare(
      `SELECT hash FROM blobs WHERE user_id = ? AND hash IN (${slice.map(() => "?").join(",")})`,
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
  // R2 needs a known length to stream a body, and the quota check needs it up front.
  const contentLength = Number.parseInt(request.headers.get("Content-Length") ?? "", 10);
  if (!Number.isFinite(contentLength) || contentLength < 0) {
    await request.body.cancel().catch(() => {});
    throw new HttpError(411, "LENGTH_REQUIRED");
  }
  if (contentLength > maxBlob) {
    await request.body.cancel().catch(() => {});
    throw new HttpError(413, "BLOB_TOO_LARGE");
  }

  const already = await env.DB.prepare(
    "SELECT size FROM blobs WHERE user_id = ? AND hash = ? LIMIT 1",
  )
    .bind(identity.userId, hash)
    .first<{ size: number }>();
  if (already) {
    // Blobs are immutable and content-addressed: nothing to store.
    await request.body.cancel().catch(() => {});
    return jsonResponse({ hash, size: already.size, deduplicated: true });
  }

  const used = await userBlobUsage(env, identity.userId);
  if (maxUser !== null && used + contentLength > maxUser) {
    await request.body.cancel().catch(() => {});
    throw new HttpError(413, "QUOTA_EXCEEDED");
  }

  const r2Key = blobKey(identity.userId, hash);
  let stored: R2Object | null;
  try {
    // R2 verifies the SHA-256 itself and rejects the write on mismatch, so a blob's
    // address always matches its bytes.
    stored = await env.BLOBS.put(r2Key, request.body, {
      sha256: hash,
      httpMetadata: { contentType: "application/octet-stream" },
      customMetadata: { userId: identity.userId, hash },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/sha-?256|checksum|digest/i.test(message)) {
      throw new HttpError(400, "BLOB_HASH_MISMATCH");
    }
    throw error;
  }
  if (!stored) throw new HttpError(500, "R2_WRITE_FAILED");
  if (stored.size > maxBlob) {
    await env.BLOBS.delete(r2Key);
    throw new HttpError(413, "BLOB_TOO_LARGE");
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
  const object = await env.BLOBS.get(blobKey(identity.userId, hash));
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

function handleHealth(env: Env): Response {
  const caps = authCapabilities(env);
  return jsonResponse({
    ok: true,
    service: "glossa-sync",
    version: WORKER_VERSION,
    mode: caps.mode,
    githubOAuth: caps.githubOAuth,
    capabilities: { d1: Boolean(env.DB), r2: Boolean(env.BLOBS) },
    limits: {
      maxUserBytes: parseOptionalLimit(env.MAX_USER_BYTES),
      maxBlobBytes: parseLimit(env.MAX_BLOB_BYTES, DEFAULT_MAX_BLOB_BYTES),
    },
    serverTime: Date.now(),
  });
}

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method.toUpperCase();

  // Pages are static assets (web/dist) served before the worker runs; only /v1 reaches it.
  // The root still answers health checks for deployments without the assets binding.
  if (method === "GET" && (pathname === "/" || pathname === "/v1/health")) {
    return handleHealth(env);
  }
  if (method === "GET" && pathname === "/v1/auth/github/start") {
    return handleGithubStart(request, env);
  }
  if (method === "GET" && pathname === "/v1/auth/github/callback") {
    return handleGithubCallback(request, env);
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
      return handleAdminRevokeToken(decodePathSegment(revokeMatch[1]), env);
    }
    const deleteUserMatch = /^\/v1\/admin\/users\/([^/]+)$/.exec(pathname);
    if (method === "DELETE" && deleteUserMatch?.[1]) {
      return handleAdminDeleteUser(decodePathSegment(deleteUserMatch[1]), env);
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
    return handleUserTokenRevoke(decodePathSegment(userTokenMatch[1]), env, identity);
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
    return handleUserProjectDelete(decodePathSegment(deleteProjectMatch[1]), env, identity);
  }

  const manifestMatch = /^\/v1\/sync\/projects\/([^/]+)\/manifest$/.exec(pathname);
  if (manifestMatch?.[1]) {
    const projectId = decodePathSegment(manifestMatch[1]);
    if (method === "GET") return handleManifestGet(projectId, env, identity);
    if (method === "POST") {
      return handleManifestPost(projectId, request, env, identity, ctx);
    }
  }

  const diffMatch = /^\/v1\/sync\/projects\/([^/]+)\/diff$/.exec(pathname);
  if (diffMatch?.[1] && method === "POST") {
    return handleBlobDiff(decodePathSegment(diffMatch[1]), request, env, identity);
  }

  const blobMatch = /^\/v1\/sync\/blobs\/([a-f0-9]{64})$/.exec(pathname);
  if (blobMatch?.[1]) {
    if (method === "PUT") return handleBlobPut(blobMatch[1], request, env, identity);
    if (method === "GET") return handleBlobGet(blobMatch[1], env, identity);
  }

  return jsonResponse({ error: "NOT_FOUND" }, 404);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      // Awaited so that errors thrown inside any handler reach the catch below.
      return await route(request, env, ctx);
    } catch (error) {
      if (error instanceof HttpError) {
        return jsonResponse({ error: error.code }, error.status);
      }
      logEvent("error", "sync_worker_unhandled", {
        method: request.method,
        pathname: new URL(request.url).pathname,
        message: error instanceof Error ? error.message : String(error),
      });
      return jsonResponse({ error: "INTERNAL_ERROR" }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
