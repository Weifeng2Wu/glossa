import { authCapabilities } from "./auth.ts";
import { timingSafeEqualString } from "./crypto.ts";
import { purgeUserData } from "./gc.ts";
import { DEFAULT_MAX_BLOB_BYTES, parseLimit, parseOptionalLimit } from "./http.ts";
import type { Env } from "./types.ts";

export async function authenticateAdmin(request: Request, env: Env): Promise<boolean> {
  const secret = env.ADMIN_TOKEN?.trim() || env.SYNC_TOKEN?.trim() || "";
  if (!secret) return false;
  const header = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  if (!token) return false;
  return timingSafeEqualString(token, secret);
}

/**
 * Privacy-by-design admin overview:
 * Returns ONLY aggregate counters, per-user storage quotas, and token status.
 * Never returns project names, project IDs, file paths, or KV keys/values.
 */
export async function handleAdminOverview(env: Env): Promise<Response> {
  const [counts, users, tokens, owner] = await Promise.all([
    env.DB.prepare(
      `SELECT
        (SELECT COUNT(*) FROM users) AS users,
        (SELECT COUNT(*) FROM sync_tokens WHERE revoked_at IS NULL) AS active_tokens,
        (SELECT COUNT(*) FROM kv_entries WHERE deleted = 0) AS kv_entries,
        (SELECT COUNT(*) FROM kv_entries WHERE deleted = 0 AND encrypted = 1) AS kv_encrypted,
        (SELECT COUNT(*) FROM projects) AS projects,
        (SELECT COUNT(*) FROM projects WHERE encrypted = 1) AS projects_encrypted,
        (SELECT COUNT(*) FROM blobs) AS blobs,
        (SELECT COALESCE(SUM(size), 0) FROM blobs) AS total_bytes`,
    ).first<{
      users: number;
      active_tokens: number;
      kv_entries: number;
      kv_encrypted: number;
      projects: number;
      projects_encrypted: number;
      blobs: number;
      total_bytes: number;
    }>(),
    env.DB.prepare(
      `SELECT u.id, u.login, u.created_at, u.updated_at,
        (SELECT COUNT(*) FROM projects p WHERE p.user_id = u.id) AS project_count,
        (SELECT COUNT(*) FROM kv_entries k WHERE k.user_id = u.id AND k.deleted = 0) AS kv_count,
        (SELECT COALESCE(SUM(b.size), 0) FROM blobs b WHERE b.user_id = u.id) AS used_bytes
       FROM users u
       ORDER BY u.updated_at DESC
       LIMIT 100`,
    ).all(),
    env.DB.prepare(
      `SELECT t.id, t.user_id, u.login, t.label, t.created_at, t.last_used_at, t.revoked_at
       FROM sync_tokens t
       LEFT JOIN users u ON u.id = t.user_id
       ORDER BY t.revoked_at IS NOT NULL, t.last_used_at DESC
       LIMIT 200`,
    ).all(),
    // The single-token owner has no row in `users`; report its footprint separately.
    env.DB.prepare(
      `SELECT
        (SELECT COUNT(*) FROM projects WHERE user_id = 'owner') AS project_count,
        (SELECT COUNT(*) FROM kv_entries WHERE user_id = 'owner' AND deleted = 0) AS kv_count,
        (SELECT COALESCE(SUM(size), 0) FROM blobs WHERE user_id = 'owner') AS used_bytes,
        (SELECT COALESCE(MAX(updated_at), 0) FROM projects WHERE user_id = 'owner') AS updated_at`,
    ).first<{ project_count: number; kv_count: number; used_bytes: number; updated_at: number }>(),
  ]);

  const caps = authCapabilities(env);
  return Response.json(
    {
      counts: counts ?? {
        users: 0,
        active_tokens: 0,
        kv_entries: 0,
        kv_encrypted: 0,
        projects: 0,
        projects_encrypted: 0,
        blobs: 0,
        total_bytes: 0,
      },
      config: {
        mode: caps.mode,
        githubOAuth: caps.githubOAuth,
        maxUserBytes: parseOptionalLimit(env.MAX_USER_BYTES),
        maxBlobBytes: parseLimit(env.MAX_BLOB_BYTES, DEFAULT_MAX_BLOB_BYTES),
      },
      users: users.results ?? [],
      owner:
        owner && (owner.project_count > 0 || owner.kv_count > 0 || owner.used_bytes > 0)
          ? { id: "owner", login: "owner", ...owner }
          : null,
      tokens: tokens.results ?? [],
      serverTime: Date.now(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function handleAdminRevokeToken(tokenId: string, env: Env): Promise<Response> {
  await env.DB.prepare("UPDATE sync_tokens SET revoked_at = ? WHERE id = ?")
    .bind(Date.now(), tokenId)
    .run();
  return Response.json({ ok: true, id: tokenId }, { headers: { "Cache-Control": "no-store" } });
}

export async function handleAdminDeleteUser(userId: string, env: Env): Promise<Response> {
  await purgeUserData(env, userId, { removeIdentity: true });
  return Response.json({ ok: true, userId }, { headers: { "Cache-Control": "no-store" } });
}
