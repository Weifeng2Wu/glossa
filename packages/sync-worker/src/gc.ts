import type { Env } from "./types.ts";

/**
 * Blobs uploaded within this window are never collected: a client uploads blobs first and
 * commits the manifest that references them afterwards, so a young unreferenced blob is
 * usually one whose manifest is still on its way.
 */
export const BLOB_GC_GRACE_MS = 24 * 60 * 60 * 1000;

const R2_DELETE_CHUNK = 1000;
const D1_IN_CHUNK = 90; // D1 allows at most 100 bound parameters per statement.

export function blobKey(userId: string, hash: string): string {
  return `${userId}/blobs/${hash}`;
}

async function deleteR2Keys(env: Env, keys: string[]): Promise<void> {
  for (let start = 0; start < keys.length; start += R2_DELETE_CHUNK) {
    await env.BLOBS.delete(keys.slice(start, start + R2_DELETE_CHUNK));
  }
}

async function deleteBlobRows(env: Env, userId: string, hashes: string[]): Promise<void> {
  const statements: D1PreparedStatement[] = [];
  for (let start = 0; start < hashes.length; start += D1_IN_CHUNK) {
    const slice = hashes.slice(start, start + D1_IN_CHUNK);
    statements.push(
      env.DB.prepare(
        `DELETE FROM blobs WHERE user_id = ? AND hash IN (${slice.map(() => "?").join(",")})`,
      ).bind(userId, ...slice),
    );
  }
  if (statements.length) await env.DB.batch(statements);
}

/**
 * Deletes a user's blobs that no project manifest references any more and that are older
 * than the grace window. Returns the number of blobs freed.
 */
export async function collectUnreferencedBlobs(
  env: Env,
  userId: string,
  { graceMs = BLOB_GC_GRACE_MS, now = Date.now() }: { graceMs?: number; now?: number } = {},
): Promise<number> {
  const [manifests, candidates] = await Promise.all([
    env.DB.prepare("SELECT manifest_json FROM projects WHERE user_id = ?")
      .bind(userId)
      .all<{ manifest_json: string }>(),
    env.DB.prepare("SELECT hash FROM blobs WHERE user_id = ? AND created_at < ?")
      .bind(userId, now - graceMs)
      .all<{ hash: string }>(),
  ]);

  const referenced = new Set<string>();
  for (const row of manifests.results ?? []) {
    try {
      const files = JSON.parse(row.manifest_json) as Array<{ hash?: unknown }>;
      for (const file of files) {
        if (typeof file?.hash === "string") referenced.add(file.hash);
      }
    } catch {
      // A malformed manifest cannot prove a blob unused: keep everything.
      return 0;
    }
  }

  const orphans = (candidates.results ?? [])
    .map((row) => row.hash)
    .filter((hash) => !referenced.has(hash));
  if (!orphans.length) return 0;

  await deleteR2Keys(
    env,
    orphans.map((hash) => blobKey(userId, hash)),
  );
  await deleteBlobRows(env, userId, orphans);
  return orphans.length;
}

/**
 * Removes every byte a user stored: all R2 objects under their prefix (including any not
 * tracked in D1), blob rows, project manifests and KV entries. With `removeIdentity`, the
 * user row and their tokens go too.
 */
export async function purgeUserData(
  env: Env,
  userId: string,
  { removeIdentity }: { removeIdentity: boolean },
): Promise<void> {
  let cursor: string | undefined;
  do {
    const listing = await env.BLOBS.list({ prefix: `${userId}/`, cursor, limit: 1000 });
    const keys = listing.objects.map((object) => object.key);
    if (keys.length) await env.BLOBS.delete(keys);
    cursor = listing.truncated ? listing.cursor : undefined;
  } while (cursor);

  const statements = [
    env.DB.prepare("DELETE FROM blobs WHERE user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM projects WHERE user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM kv_entries WHERE user_id = ?").bind(userId),
  ];
  if (removeIdentity) {
    statements.push(
      env.DB.prepare("DELETE FROM sync_tokens WHERE user_id = ?").bind(userId),
      env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId),
    );
  }
  await env.DB.batch(statements);
}
