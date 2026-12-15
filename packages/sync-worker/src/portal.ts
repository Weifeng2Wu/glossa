import { collectUnreferencedBlobs, purgeUserData } from "./gc.ts";
import { PROJECT_ID_RE, parseOptionalLimit } from "./http.ts";
import type { AuthIdentity, Env } from "./types.ts";

export async function handleAccountOverview(env: Env, identity: AuthIdentity): Promise<Response> {
  const [blobStats, kvStats, projects, tokens, profile] = await Promise.all([
    env.DB.prepare("SELECT COALESCE(SUM(size), 0) AS total FROM blobs WHERE user_id = ?")
      .bind(identity.userId)
      .first<{ total: number }>(),
    env.DB.prepare(
      `SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN encrypted = 1 THEN 1 ELSE 0 END), 0) AS encrypted_count,
        COALESCE(MAX(updated_at), 0) AS last_updated_at
       FROM kv_entries
       WHERE user_id = ? AND deleted = 0`,
    )
      .bind(identity.userId)
      .first<{ total: number; encrypted_count: number; last_updated_at: number }>(),
    env.DB.prepare(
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
      }>(),
    identity.mode === "multi"
      ? env.DB.prepare(
          `SELECT id, label, created_at, last_used_at, revoked_at
           FROM sync_tokens
           WHERE user_id = ? AND revoked_at IS NULL
           ORDER BY last_used_at DESC
           LIMIT 100`,
        )
          .bind(identity.userId)
          .all<{
            id: string;
            label: string;
            created_at: number;
            last_used_at: number;
            revoked_at: number | null;
          }>()
      : Promise.resolve({ results: [] }),
    identity.mode === "multi"
      ? env.DB.prepare("SELECT avatar_url FROM users WHERE id = ? LIMIT 1")
          .bind(identity.userId)
          .first<{ avatar_url: string }>()
      : Promise.resolve(null),
  ]);

  const maxBytes = parseOptionalLimit(env.MAX_USER_BYTES);
  const usedBytes = Number(blobStats?.total ?? 0);

  return Response.json(
    {
      userId: identity.userId,
      login: identity.login,
      mode: identity.mode,
      avatarUrl: profile?.avatar_url || null,
      quota: { usedBytes, maxBytes },
      kv: {
        total: Number(kvStats?.total ?? 0),
        encrypted: Number(kvStats?.encrypted_count ?? 0),
        lastUpdatedAt: Number(kvStats?.last_updated_at ?? 0),
      },
      projects: (projects.results ?? []).map((row) => ({
        projectId: row.project_id,
        name: row.name,
        revision: row.revision,
        fileCount: row.file_count,
        totalBytes: row.total_bytes,
        encrypted: row.encrypted === 1,
        updatedAt: row.updated_at,
      })),
      tokens: (tokens.results ?? []).map((t) => ({
        id: t.id,
        label: t.label,
        createdAt: t.created_at,
        lastUsedAt: t.last_used_at,
        revokedAt: t.revoked_at,
        current: Boolean(identity.tokenId && t.id === identity.tokenId),
      })),
      serverTime: Date.now(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function handleUserTokenList(env: Env, identity: AuthIdentity): Promise<Response> {
  if (identity.mode !== "multi") {
    return Response.json({ tokens: [] }, { headers: { "Cache-Control": "no-store" } });
  }
  const { results } = await env.DB.prepare(
    `SELECT id, label, created_at, last_used_at, revoked_at
     FROM sync_tokens
     WHERE user_id = ? AND revoked_at IS NULL
     ORDER BY last_used_at DESC
     LIMIT 100`,
  )
    .bind(identity.userId)
    .all<{
      id: string;
      label: string;
      created_at: number;
      last_used_at: number;
      revoked_at: number | null;
    }>();

  return Response.json(
    {
      tokens: (results ?? []).map((t) => ({
        id: t.id,
        label: t.label,
        createdAt: t.created_at,
        lastUsedAt: t.last_used_at,
        revokedAt: t.revoked_at,
        current: Boolean(identity.tokenId && t.id === identity.tokenId),
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function handleUserTokenRevoke(
  tokenId: string,
  env: Env,
  identity: AuthIdentity,
): Promise<Response> {
  if (identity.mode !== "multi") {
    return Response.json({ error: "TOKENS_REQUIRE_MULTI_MODE" }, { status: 400 });
  }
  await env.DB.prepare("UPDATE sync_tokens SET revoked_at = ? WHERE id = ? AND user_id = ?")
    .bind(Date.now(), tokenId, identity.userId)
    .run();
  return Response.json({ ok: true, id: tokenId }, { headers: { "Cache-Control": "no-store" } });
}

export async function handleUserProjectDelete(
  projectId: string,
  env: Env,
  identity: AuthIdentity,
): Promise<Response> {
  if (!PROJECT_ID_RE.test(projectId)) {
    return Response.json({ error: "INVALID_PROJECT_ID" }, { status: 400 });
  }
  await env.DB.prepare("DELETE FROM projects WHERE user_id = ? AND project_id = ?")
    .bind(identity.userId, projectId)
    .run();

  // Free blobs that no remaining project references. The grace window still protects
  // blobs another device uploaded moments ago for a manifest it has not committed yet.
  const freedBlobs = await collectUnreferencedBlobs(env, identity.userId, {
    graceMs: 60 * 60 * 1000,
  });

  return Response.json(
    { ok: true, projectId, freedBlobs },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function handleUserKvWipe(env: Env, identity: AuthIdentity): Promise<Response> {
  await env.DB.prepare("DELETE FROM kv_entries WHERE user_id = ?").bind(identity.userId).run();
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export async function handleUserAccountDelete(env: Env, identity: AuthIdentity): Promise<Response> {
  await purgeUserData(env, identity.userId, { removeIdentity: identity.mode === "multi" });
  return Response.json(
    { ok: true, userId: identity.userId },
    { headers: { "Cache-Control": "no-store" } },
  );
}
