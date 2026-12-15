import assert from "node:assert/strict";
import test from "node:test";
import { sha256Hex, signOAuthState, verifyOAuthState } from "../src/crypto.ts";
import { collectUnreferencedBlobs } from "../src/gc.ts";
// Node 24 executes TypeScript directly with strip-types when importing .ts files.
import worker from "../src/index.ts";
import { createCtx, createMockEnv } from "./mock-env.mjs";

const OWNER = { Authorization: "Bearer test-secret-token-12345" };
const JSON_OWNER = { ...OWNER, "Content-Type": "application/json" };

async function call(env, path, init = {}, ctx = createCtx()) {
  return worker.fetch(new Request(`https://sync.example${path}`, init), env, ctx);
}

async function insertUser(db, id, login, token) {
  db.prepare(
    "INSERT INTO users (id, github_id, login, avatar_url, created_at, updated_at) VALUES (?, ?, ?, '', 1, 2)",
  ).run(id, `gh-${id}`, login);
  if (token) {
    db.prepare(
      "INSERT INTO sync_tokens (id, user_id, token_hash, label, created_at, last_used_at) VALUES (?, ?, ?, 'MacBook', 1, 2)",
    ).run(`tok_${id}`, id, await sha256Hex(token));
  }
}

async function putBlob(env, content, headers = OWNER) {
  const payload = Buffer.from(content);
  const hash = await sha256Hex(payload);
  const res = await call(env, `/v1/sync/blobs/${hash}`, {
    method: "PUT",
    headers: { ...headers, "Content-Length": String(payload.byteLength) },
    body: payload,
  });
  return { res, hash, payload };
}

function kvPush(env, entries, headers = JSON_OWNER) {
  return call(env, "/v1/sync/kv", {
    method: "POST",
    headers,
    body: JSON.stringify({ entries }),
  });
}

function commitManifest(env, projectId, body) {
  return call(env, `/v1/sync/projects/${projectId}/manifest`, {
    method: "POST",
    headers: JSON_OWNER,
    body: JSON.stringify(body),
  });
}

test("health endpoint reports capabilities, auth mode and limits", async () => {
  const { env } = createMockEnv({ MAX_USER_BYTES: "1048576" });
  const res = await call(env, "/v1/health");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.mode, "single");
  assert.equal(body.capabilities.d1, true);
  assert.equal(body.limits.maxUserBytes, 1048576);
});

test("rejects unauthorized requests and accepts Mode A SYNC_TOKEN", async () => {
  const { env } = createMockEnv();
  assert.equal((await call(env, "/v1/auth/me")).status, 401);
  const auth = await call(env, "/v1/auth/me", { headers: OWNER });
  assert.equal(auth.status, 200);
  const me = await auth.json();
  assert.equal(me.userId, "owner");
  assert.equal(me.mode, "single");
});

test("supports Mode B multi-user D1 hashed tokens with user isolation", async () => {
  const { env, db } = createMockEnv({
    AUTH_MODE: "multi",
    GITHUB_CLIENT_ID: "gh-id",
    GITHUB_CLIENT_SECRET: "gh-secret",
  });
  await insertUser(db, "usr_a", "alice", "glossa_user_a_secret");
  await insertUser(db, "usr_b", "bob", "glossa_user_b_secret");
  const alice = {
    Authorization: "Bearer glossa_user_a_secret",
    "Content-Type": "application/json",
  };
  const bob = { Authorization: "Bearer glossa_user_b_secret" };

  const me = await (await call(env, "/v1/auth/me", { headers: alice })).json();
  assert.equal(me.userId, "usr_a");
  assert.equal(me.login, "alice");

  await kvPush(env, [{ key: "theme", value: "nord", updatedAt: 10 }], alice);
  const bobPull = await (await call(env, "/v1/sync/kv?since=0", { headers: bob })).json();
  assert.equal(bobPull.entries.length, 0);

  // The single-token secret is not accepted when the server runs multi-user only.
  assert.equal((await call(env, "/v1/auth/me", { headers: OWNER })).status, 401);
});

test("KV sync applies LWW updates and reports conflicts for stale writes", async () => {
  const { env } = createMockEnv();
  const push1 = await kvPush(env, [{ key: "theme", value: "nord", updatedAt: 2000 }]);
  assert.equal(push1.status, 200);
  assert.deepEqual((await push1.json()).applied, ["theme"]);

  const res2 = await (
    await kvPush(env, [{ key: "theme", value: "light", updatedAt: 1000 }])
  ).json();
  assert.equal(res2.applied.length, 0);
  assert.equal(res2.conflicts.length, 1);
  assert.equal(res2.conflicts[0].value, "nord");

  const pulled = await (await call(env, "/v1/sync/kv?since=0", { headers: OWNER })).json();
  assert.equal(pulled.entries.length, 1);
  assert.equal(pulled.entries[0].value, "nord");
});

test("KV pull cursor is server-assigned, so a device with a slow clock is not skipped", async () => {
  const { env } = createMockEnv();
  await kvPush(env, [{ key: "a", value: "1", updatedAt: 5_000_000 }]);
  const first = await (await call(env, "/v1/sync/kv?since=0", { headers: OWNER })).json();
  assert.equal(first.entries.length, 1);

  // Another device whose clock is far behind writes a different key afterwards.
  await kvPush(env, [{ key: "b", value: "2", updatedAt: 1_000 }]);
  const next = await (
    await call(env, `/v1/sync/kv?since=${first.cursor}`, { headers: OWNER })
  ).json();
  assert.deepEqual(
    next.entries.map((e) => e.key),
    ["b"],
  );
  assert.equal(next.hasMore, false);
});

test("KV pull pages without losing entries", async () => {
  const { env } = createMockEnv();
  for (let batch = 0; batch < 6; batch += 1) {
    const entries = Array.from({ length: 200 }, (_, i) => ({
      key: `k${batch * 200 + i}`,
      value: "v",
      updatedAt: 42, // identical timestamps used to drop rows at a page boundary
    }));
    assert.equal((await kvPush(env, entries)).status, 200);
  }
  const seen = new Set();
  let cursor = 0;
  let pages = 0;
  for (;;) {
    const page = await (await call(env, `/v1/sync/kv?since=${cursor}`, { headers: OWNER })).json();
    for (const entry of page.entries) seen.add(entry.key);
    cursor = page.cursor;
    pages += 1;
    if (!page.hasMore) break;
  }
  assert.equal(seen.size, 1200);
  assert.equal(pages, 2);
});

test("KV push validates the whole batch before writing anything", async () => {
  const { env } = createMockEnv();
  const res = await kvPush(env, [
    { key: "ok", value: "1", updatedAt: 1 },
    { key: "", value: "bad", updatedAt: 1 },
  ]);
  assert.equal(res.status, 400);
  const pulled = await (await call(env, "/v1/sync/kv?since=0", { headers: OWNER })).json();
  assert.equal(pulled.entries.length, 0);
});

test("handler errors become 4xx responses instead of unhandled rejections", async () => {
  const { env } = createMockEnv();
  const badId = await call(env, "/v1/sync/projects/x/manifest", { headers: OWNER });
  assert.equal(badId.status, 400);
  assert.equal((await badId.json()).error, "INVALID_PROJECT_ID");

  const badJson = await call(env, "/v1/sync/kv", {
    method: "POST",
    headers: JSON_OWNER,
    body: "{",
  });
  assert.equal(badJson.status, 400);

  const badEscape = await call(env, "/v1/auth/tokens/%E0%A4%A", {
    method: "DELETE",
    headers: OWNER,
  });
  assert.equal(badEscape.status, 400);
});

test("project diff, R2 blob streaming, and manifest revision concurrency", async () => {
  const { env } = createMockEnv();
  const payload = Buffer.from("%PDF-1.7 sample content");
  const hash = await sha256Hex(payload);

  const diff1 = await call(env, "/v1/sync/projects/proj-1/diff", {
    method: "POST",
    headers: JSON_OWNER,
    body: JSON.stringify({ hashes: [hash] }),
  });
  assert.deepEqual((await diff1.json()).needed, [hash]);

  const { res: putRes } = await putBlob(env, payload);
  assert.equal(putRes.status, 201);
  const again = await putBlob(env, payload);
  assert.equal((await again.res.json()).deduplicated, true);

  const getRes = await call(env, `/v1/sync/blobs/${hash}`, { headers: OWNER });
  assert.equal(getRes.status, 200);
  assert.deepEqual(Buffer.from(await getRes.arrayBuffer()), payload);

  const files = [
    { path: "main.pdf", hash, size: payload.byteLength, mtime: 1000, encrypted: false },
  ];
  const first = await commitManifest(env, "proj-1", { name: "ACL Paper", baseRevision: 0, files });
  assert.equal(first.status, 200);
  assert.equal((await first.json()).revision, 1);

  // A second device still on revision 0 must not overwrite revision 1.
  const stale = await commitManifest(env, "proj-1", {
    name: "ACL Paper",
    baseRevision: 0,
    files: [],
  });
  assert.equal(stale.status, 409);
  const conflict = await stale.json();
  assert.equal(conflict.revision, 1);
  assert.equal(conflict.files.length, 1);

  const second = await commitManifest(env, "proj-1", { name: "ACL Paper", baseRevision: 1, files });
  assert.equal((await second.json()).revision, 2);
});

test("blob uploads must match their hash and declare their length", async () => {
  const { env } = createMockEnv();
  const wrongHash = "a".repeat(64);
  const mismatch = await call(env, `/v1/sync/blobs/${wrongHash}`, {
    method: "PUT",
    headers: { ...OWNER, "Content-Length": "5" },
    body: Buffer.from("hello"),
  });
  assert.equal(mismatch.status, 400);
  assert.equal((await mismatch.json()).error, "BLOB_HASH_MISMATCH");

  const tooBig = await call(env, `/v1/sync/blobs/${wrongHash}`, {
    method: "PUT",
    headers: { ...OWNER, "Content-Length": String(200 * 1024 * 1024) },
    body: Buffer.from("hello"),
  });
  assert.equal(tooBig.status, 413);
});

test("per-user quota is enforced before the upload is stored", async () => {
  const { env, r2 } = createMockEnv({ MAX_USER_BYTES: "10" });
  assert.equal((await putBlob(env, "12345678")).res.status, 201);
  const over = await putBlob(env, "abcdefgh");
  assert.equal(over.res.status, 413);
  assert.equal((await over.res.json()).error, "QUOTA_EXCEEDED");
  assert.equal(r2.size, 1);
});

test("manifests refuse paths that could escape the project root", async () => {
  const { env } = createMockEnv();
  const hash = "b".repeat(64);
  for (const path of ["../evil.txt", "/etc/passwd", "a\\b.txt", "a//b", "./x", "a/\u0000"]) {
    const res = await commitManifest(env, "proj-1", {
      name: "P",
      files: [{ path, hash, size: 1, mtime: 1 }],
    });
    assert.equal(res.status, 400, path);
  }
  const dup = await commitManifest(env, "proj-1", {
    name: "P",
    files: [
      { path: "a.tex", hash, size: 1, mtime: 1 },
      { path: "a.tex", hash, size: 1, mtime: 2 },
    ],
  });
  assert.equal(dup.status, 400);
});

test("blobs dropped from every manifest are collected after the grace period", async () => {
  const { env, db, r2 } = createMockEnv();
  const kept = await putBlob(env, "kept");
  const dropped = await putBlob(env, "dropped");
  const fresh = await putBlob(env, "fresh, manifest not committed yet");
  db.prepare("UPDATE blobs SET created_at = 1 WHERE hash IN (?, ?)").run(kept.hash, dropped.hash);

  const ctx = createCtx();
  const res = await call(
    env,
    "/v1/sync/projects/proj-1/manifest",
    {
      method: "POST",
      headers: JSON_OWNER,
      body: JSON.stringify({
        name: "P",
        files: [{ path: "a.tex", hash: kept.hash, size: 4, mtime: 1 }],
      }),
    },
    ctx,
  );
  assert.equal(res.status, 200);
  await ctx.settle();

  assert.equal(r2.has(`owner/blobs/${kept.hash}`), true);
  assert.equal(r2.has(`owner/blobs/${dropped.hash}`), false);
  assert.equal(r2.has(`owner/blobs/${fresh.hash}`), true);
  assert.equal(
    await collectUnreferencedBlobs(env, "owner", { graceMs: 0, now: Date.now() + 1 }),
    1,
  );
  assert.equal(r2.has(`owner/blobs/${fresh.hash}`), false);
});

test("OAuth state signing verifies valid tokens and rejects tampering", async () => {
  const state = await signOAuthState("my-secret", 1_700_000_000_000);
  assert.equal(await verifyOAuthState("my-secret", state, 1_700_000_005_000), true);
  assert.equal(
    await verifyOAuthState("my-secret", `${state.slice(0, -1)}0`, 1_700_000_005_000),
    false,
  );
  assert.equal(await verifyOAuthState("my-secret", state, 1_700_000_900_000), false);
});

test("the worker serves no HTML; the root answers health checks", async () => {
  const { env } = createMockEnv();
  for (const path of ["/account", "/admin", "/auth/done"]) {
    const res = await call(env, path, { headers: { Accept: "text/html" } });
    assert.equal(res.status, 401, path); // Pages are static assets, never served by the worker.
  }
  const root = await call(env, "/", { headers: { Accept: "text/html" } });
  assert.equal((await root.json()).service, "glossa-sync");
});

test("GitHub callback reports its outcome to the portal in the URL fragment", async () => {
  const { env } = createMockEnv({
    GITHUB_CLIENT_ID: "id",
    GITHUB_CLIENT_SECRET: "secret",
    SESSION_SECRET: "session-secret",
  });
  const bad = await call(env, "/v1/auth/github/callback?code=abc&state=forged");
  assert.equal(bad.status, 302);
  const location = new URL(bad.headers.get("Location") ?? "");
  assert.equal(location.pathname, "/auth/done");
  assert.equal(location.search, "");
  assert.equal(location.hash, "#error=STATE");

  const disabled = await call(createMockEnv().env, "/v1/auth/github/callback?code=a&state=b");
  assert.equal(new URL(disabled.headers.get("Location") ?? "").hash, "#error=DISABLED");
});

test("admin overview is protected, private, and lists revoked tokens and the owner", async () => {
  const { env, db } = createMockEnv({ ADMIN_TOKEN: "super-admin-secret" });
  await insertUser(db, "usr_1", "alice", "glossa_alice");
  db.prepare(
    "INSERT INTO sync_tokens (id, user_id, token_hash, label, created_at, last_used_at, revoked_at) VALUES ('tok_old', 'usr_1', 'x', 'Old PC', 1, 1, 5)",
  ).run();
  await kvPush(env, [{ key: "theme", value: "nord", updatedAt: 1 }]);

  assert.equal((await call(env, "/v1/admin/overview")).status, 401);

  const admin = { Authorization: "Bearer super-admin-secret" };
  const data = await (await call(env, "/v1/admin/overview", { headers: admin })).json();
  assert.equal(data.counts.users, 1);
  assert.equal(data.counts.active_tokens, 1);
  assert.equal(data.tokens.length, 2);
  assert.equal(data.owner.kv_count, 1);
  assert.equal("projects" in data, false);

  const revoke = await call(env, "/v1/admin/tokens/tok_usr_1/revoke", {
    method: "POST",
    headers: admin,
  });
  assert.equal(revoke.status, 200);
  const row = db.prepare("SELECT revoked_at FROM sync_tokens WHERE id = 'tok_usr_1'").get();
  assert.ok(row.revoked_at > 0);
});

test("admin delete removes every trace of a user, including untracked R2 objects", async () => {
  const { env, db, r2 } = createMockEnv({ ADMIN_TOKEN: "super-admin-secret" });
  await insertUser(db, "usr_9", "mallory", "glossa_m");
  const m = { Authorization: "Bearer glossa_m" };
  await putBlob(env, "data", m);
  r2.set("usr_9/blobs/orphan", Buffer.from("x"));
  r2.set("usr_90/blobs/other-user", Buffer.from("y"));

  const res = await call(env, "/v1/admin/users/usr_9", {
    method: "DELETE",
    headers: { Authorization: "Bearer super-admin-secret" },
  });
  assert.equal(res.status, 200);
  assert.deepEqual([...r2.keys()], ["usr_90/blobs/other-user"]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sync_tokens").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM blobs").get().n, 0);
});

test("user self-service portal: overview, project removal and account deletion", async () => {
  const { env, db, r2 } = createMockEnv();
  const { hash } = await putBlob(env, "sample");
  db.prepare("UPDATE blobs SET created_at = 1").run();
  await commitManifest(env, "proj-alpha", {
    name: "Private Paper",
    encrypted: true,
    files: [{ path: "a.tex", hash, size: 6, mtime: 1 }],
  });

  const acc = await (await call(env, "/v1/account/overview", { headers: OWNER })).json();
  assert.equal(acc.projects.length, 1);
  assert.equal(acc.projects[0].name, "Private Paper");
  assert.equal(acc.projects[0].encrypted, true);
  assert.equal(acc.quota.usedBytes, 6);

  const del = await call(env, "/v1/sync/projects/proj-alpha", { method: "DELETE", headers: OWNER });
  assert.equal(del.status, 200);
  assert.equal((await del.json()).freedBlobs, 1);
  assert.equal(r2.size, 0);

  await putBlob(env, "more");
  await kvPush(env, [{ key: "theme", value: "nord", updatedAt: 1 }]);
  const wipe = await call(env, "/v1/account", { method: "DELETE", headers: OWNER });
  assert.equal(wipe.status, 200);
  assert.equal(r2.size, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM kv_entries").get().n, 0);
});
