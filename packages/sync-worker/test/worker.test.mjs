import assert from "node:assert/strict";
import test from "node:test";
import { sha256Hex, signOAuthState, verifyOAuthState } from "../src/crypto.ts";
// Node 24 executes TypeScript directly with strip-types when importing .ts files.
import worker from "../src/index.ts";

/** Minimal in-memory D1 + R2 mocks for Worker handler unit tests. */
function createMockEnv(overrides = {}) {
  const tables = {
    users: new Map(),
    sync_tokens: new Map(),
    kv_entries: new Map(),
    projects: new Map(),
    blobs: new Map(),
  };
  const r2 = new Map();

  const DB = {
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, " ").trim();
      const makeStatement = (params) => ({
        async first() {
          if (normalized.startsWith("SELECT (SELECT COUNT(*) FROM users) AS users")) {
            let total_bytes = 0;
            for (const row of tables.blobs.values()) total_bytes += row.size;
            return {
              users: tables.users.size,
              active_tokens: [...tables.sync_tokens.values()].filter((t) => t.revoked_at === null)
                .length,
              kv_entries: [...tables.kv_entries.values()].filter((k) => k.deleted === 0).length,
              kv_encrypted: [...tables.kv_entries.values()].filter(
                (k) => k.deleted === 0 && k.encrypted === 1,
              ).length,
              projects: tables.projects.size,
              projects_encrypted: [...tables.projects.values()].filter((p) => p.encrypted === 1)
                .length,
              blobs: tables.blobs.size,
              total_bytes,
            };
          }
          if (normalized.startsWith("SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN encrypted")) {
            const mine = [...tables.kv_entries.values()].filter(
              (k) => k.user_id === params[0] && k.deleted === 0,
            );
            return {
              total: mine.length,
              encrypted_count: mine.filter((k) => k.encrypted === 1).length,
              last_updated_at: mine.reduce((m, k) => Math.max(m, k.updated_at), 0),
            };
          }
          if (
            normalized.startsWith(
              "SELECT key, value, encrypted, updated_at, deleted FROM kv_entries",
            )
          ) {
            return tables.kv_entries.get(`${params[0]}:${params[1]}`) ?? null;
          }
          if (normalized.startsWith("SELECT COALESCE(SUM(size), 0) AS total FROM blobs")) {
            let total = 0;
            for (const row of tables.blobs.values()) {
              if (row.user_id === params[0]) total += row.size;
            }
            return { total };
          }
          if (normalized.startsWith("SELECT size FROM blobs")) {
            return tables.blobs.get(`${params[0]}:${params[1]}`) ?? null;
          }
          if (normalized.startsWith("SELECT revision, manifest_json, updated_at FROM projects")) {
            return tables.projects.get(`${params[0]}:${params[1]}`) ?? null;
          }
          if (normalized.startsWith("SELECT project_id, name, revision, manifest_json")) {
            return tables.projects.get(`${params[0]}:${params[1]}`) ?? null;
          }
          if (
            normalized.startsWith("SELECT t.id AS token_id, t.user_id, u.login FROM sync_tokens")
          ) {
            for (const tok of tables.sync_tokens.values()) {
              if (tok.token_hash === params[0] && tok.revoked_at === null) {
                const user = tables.users.get(tok.user_id);
                if (user) return { token_id: tok.id, user_id: tok.user_id, login: user.login };
              }
            }
            return null;
          }
          return null;
        },
        async all() {
          if (normalized.startsWith("SELECT u.id, u.login, u.created_at")) {
            return { results: [...tables.users.values()] };
          }
          if (normalized.startsWith("SELECT t.id, t.user_id, u.login, t.label")) {
            return {
              results: [...tables.sync_tokens.values()].filter((t) => t.revoked_at === null),
            };
          }
          if (normalized.startsWith("SELECT id, label, created_at, last_used_at, revoked_at")) {
            return {
              results: [...tables.sync_tokens.values()].filter(
                (t) => t.user_id === params[0] && t.revoked_at === null,
              ),
            };
          }
          if (normalized.startsWith("SELECT p.project_id, p.user_id, p.name")) {
            return { results: [...tables.projects.values()] };
          }
          if (
            normalized.startsWith(
              "SELECT key, value, encrypted, updated_at, deleted FROM kv_entries",
            )
          ) {
            const results = [...tables.kv_entries.values()]
              .filter((r) => r.user_id === params[0] && r.updated_at > params[1])
              .sort((a, b) => a.updated_at - b.updated_at);
            return { results };
          }
          if (normalized.startsWith("SELECT hash FROM blobs WHERE user_id = ? AND hash IN")) {
            const userId = params[0];
            const wanted = new Set(params.slice(1));
            const results = [...tables.blobs.values()]
              .filter((r) => r.user_id === userId && wanted.has(r.hash))
              .map((r) => ({ hash: r.hash }));
            return { results };
          }
          if (normalized.startsWith("SELECT manifest_json FROM projects WHERE user_id = ?")) {
            return {
              results: [...tables.projects.values()]
                .filter((p) => p.user_id === params[0])
                .map((p) => ({ manifest_json: p.manifest_json })),
            };
          }
          if (normalized.startsWith("SELECT hash FROM blobs WHERE user_id = ?")) {
            return {
              results: [...tables.blobs.values()]
                .filter((b) => b.user_id === params[0])
                .map((b) => ({ hash: b.hash })),
            };
          }
          if (normalized.startsWith("SELECT project_id, name, revision, file_count")) {
            const results = [...tables.projects.values()].filter((r) => r.user_id === params[0]);
            return { results };
          }
          return { results: [] };
        },
        async run() {
          if (normalized.startsWith("UPDATE sync_tokens SET revoked_at = ? WHERE id = ?")) {
            const tok = tables.sync_tokens.get(params[1]);
            if (tok && (params.length < 3 || tok.user_id === params[2])) tok.revoked_at = params[0];
          } else if (
            normalized.startsWith("DELETE FROM projects WHERE user_id = ? AND project_id = ?")
          ) {
            tables.projects.delete(`${params[0]}:${params[1]}`);
          } else if (normalized.startsWith("DELETE FROM blobs WHERE user_id = ? AND hash = ?")) {
            tables.blobs.delete(`${params[0]}:${params[1]}`);
          } else if (normalized.startsWith("DELETE FROM kv_entries WHERE user_id = ?")) {
            for (const key of [...tables.kv_entries.keys()]) {
              if (key.startsWith(`${params[0]}:`)) tables.kv_entries.delete(key);
            }
          } else if (normalized.startsWith("INSERT INTO kv_entries")) {
            tables.kv_entries.set(`${params[0]}:${params[1]}`, {
              user_id: params[0],
              key: params[1],
              value: params[2],
              encrypted: params[3],
              updated_at: params[4],
              deleted: params[5],
            });
          } else if (normalized.startsWith("INSERT INTO projects")) {
            tables.projects.set(`${params[0]}:${params[1]}`, {
              user_id: params[0],
              project_id: params[1],
              name: params[2],
              revision: params[3],
              manifest_json: params[4],
              file_count: params[5],
              total_bytes: params[6],
              encrypted: params[7],
              updated_at: params[8],
            });
          } else if (normalized.startsWith("INSERT OR IGNORE INTO blobs")) {
            const key = `${params[0]}:${params[1]}`;
            if (!tables.blobs.has(key)) {
              tables.blobs.set(key, {
                user_id: params[0],
                hash: params[1],
                size: params[2],
                created_at: params[3],
              });
            }
          }
          return { success: true };
        },
      });
      return {
        bind(...params) {
          return makeStatement(params);
        },
        first() {
          return makeStatement([]).first();
        },
        all() {
          return makeStatement([]).all();
        },
        run() {
          return makeStatement([]).run();
        },
      };
    },
  };

  const BLOBS = {
    async put(key, body) {
      const chunks = [];
      for await (const chunk of body) chunks.push(chunk);
      const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c)));
      r2.set(key, buffer);
      return { size: buffer.byteLength, httpEtag: `"${key}"` };
    },
    async get(key) {
      const buffer = r2.get(key);
      if (!buffer) return null;
      return {
        size: buffer.byteLength,
        httpEtag: `"${key}"`,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(buffer);
            controller.close();
          },
        }),
      };
    },
    async delete(key) {
      r2.delete(key);
    },
  };

  return {
    env: {
      DB,
      BLOBS,
      AUTH_MODE: "auto",
      SYNC_TOKEN: "test-secret-token-12345",
      ...overrides,
    },
    tables,
    r2,
  };
}

const dummyCtx = {
  waitUntil() {},
  passThroughOnException() {},
};

test("health endpoint reports capabilities and auth mode", async () => {
  const { env } = createMockEnv();
  const res = await worker.fetch(new Request("https://sync.example/v1/health"), env, dummyCtx);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.mode, "single");
  assert.equal(body.capabilities.d1, true);
  assert.equal(body.capabilities.r2, true);
});

test("rejects unauthorized requests and accepts Mode A SYNC_TOKEN", async () => {
  const { env } = createMockEnv();
  const unauth = await worker.fetch(new Request("https://sync.example/v1/auth/me"), env, dummyCtx);
  assert.equal(unauth.status, 401);

  const auth = await worker.fetch(
    new Request("https://sync.example/v1/auth/me", {
      headers: { Authorization: "Bearer test-secret-token-12345" },
    }),
    env,
    dummyCtx,
  );
  assert.equal(auth.status, 200);
  const me = await auth.json();
  assert.equal(me.userId, "owner");
  assert.equal(me.mode, "single");
});

test("supports Mode B multi-user D1 hashed tokens with user isolation", async () => {
  const { env, tables } = createMockEnv({
    AUTH_MODE: "multi",
    GITHUB_CLIENT_ID: "gh-id",
    GITHUB_CLIENT_SECRET: "gh-secret",
  });
  const token = "glossa_user_a_secret";
  tables.users.set("usr_a", { id: "usr_a", login: "alice" });
  tables.sync_tokens.set("tok_a", {
    id: "tok_a",
    user_id: "usr_a",
    token_hash: await sha256Hex(token),
    revoked_at: null,
  });

  const meRes = await worker.fetch(
    new Request("https://sync.example/v1/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    }),
    env,
    dummyCtx,
  );
  assert.equal(meRes.status, 200);
  const me = await meRes.json();
  assert.equal(me.userId, "usr_a");
  assert.equal(me.login, "alice");
  assert.equal(me.mode, "multi");
});

test("KV sync applies LWW updates and reports conflicts for stale writes", async () => {
  const { env } = createMockEnv();
  const headers = {
    Authorization: "Bearer test-secret-token-12345",
    "Content-Type": "application/json",
  };

  const push1 = await worker.fetch(
    new Request("https://sync.example/v1/sync/kv", {
      method: "POST",
      headers,
      body: JSON.stringify({
        entries: [
          { key: "theme", value: "nord", encrypted: false, updatedAt: 2000, deleted: false },
        ],
      }),
    }),
    env,
    dummyCtx,
  );
  assert.equal(push1.status, 200);
  assert.deepEqual((await push1.json()).applied, ["theme"]);

  // Stale write with older timestamp produces a conflict instead of overwriting.
  const push2 = await worker.fetch(
    new Request("https://sync.example/v1/sync/kv", {
      method: "POST",
      headers,
      body: JSON.stringify({
        entries: [
          { key: "theme", value: "light", encrypted: false, updatedAt: 1000, deleted: false },
        ],
      }),
    }),
    env,
    dummyCtx,
  );
  const res2 = await push2.json();
  assert.equal(res2.applied.length, 0);
  assert.equal(res2.conflicts.length, 1);
  assert.equal(res2.conflicts[0].value, "nord");

  const pull = await worker.fetch(
    new Request("https://sync.example/v1/sync/kv?since=0", { headers }),
    env,
    dummyCtx,
  );
  const pulled = await pull.json();
  assert.equal(pulled.entries.length, 1);
  assert.equal(pulled.entries[0].value, "nord");
});

test("project diff, R2 blob streaming, and manifest revision concurrency", async () => {
  const { env } = createMockEnv();
  const headers = { Authorization: "Bearer test-secret-token-12345" };
  const payload = Buffer.from("%PDF-1.7 sample content");
  const hash = await sha256Hex(payload);

  const diff1 = await worker.fetch(
    new Request("https://sync.example/v1/sync/projects/proj-1/diff", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ hashes: [hash] }),
    }),
    env,
    dummyCtx,
  );
  assert.deepEqual((await diff1.json()).needed, [hash]);

  const putRes = await worker.fetch(
    new Request(`https://sync.example/v1/sync/blobs/${hash}`, {
      method: "PUT",
      headers: { ...headers, "Content-Length": String(payload.byteLength) },
      body: payload,
    }),
    env,
    dummyCtx,
  );
  assert.equal(putRes.status, 201);

  const getRes = await worker.fetch(
    new Request(`https://sync.example/v1/sync/blobs/${hash}`, { headers }),
    env,
    dummyCtx,
  );
  assert.equal(getRes.status, 200);
  assert.deepEqual(Buffer.from(await getRes.arrayBuffer()), payload);

  const manifestRes = await worker.fetch(
    new Request("https://sync.example/v1/sync/projects/proj-1/manifest", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "ACL Paper",
        baseRevision: 0,
        encrypted: false,
        files: [
          { path: "main.pdf", hash, size: payload.byteLength, mtime: 1000, encrypted: false },
        ],
      }),
    }),
    env,
    dummyCtx,
  );
  assert.equal(manifestRes.status, 200);
  assert.equal((await manifestRes.json()).revision, 1);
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

test("admin dashboard UI and protected overview/revoke APIs", async () => {
  const { env, tables } = createMockEnv({ ADMIN_TOKEN: "super-admin-secret" });
  tables.users.set("usr_1", { id: "usr_1", login: "alice", created_at: 1, updated_at: 2 });
  tables.sync_tokens.set("tok_1", {
    id: "tok_1",
    user_id: "usr_1",
    token_hash: "abc",
    label: "MacBook",
    created_at: 1,
    last_used_at: 2,
    revoked_at: null,
  });

  const htmlRes = await worker.fetch(new Request("https://sync.example/admin"), env, dummyCtx);
  assert.equal(htmlRes.status, 200);
  assert.match(await htmlRes.text(), /Glossa Sync Admin/);

  const unauth = await worker.fetch(
    new Request("https://sync.example/v1/admin/overview"),
    env,
    dummyCtx,
  );
  assert.equal(unauth.status, 401);

  const overview = await worker.fetch(
    new Request("https://sync.example/v1/admin/overview", {
      headers: { Authorization: "Bearer super-admin-secret" },
    }),
    env,
    dummyCtx,
  );
  assert.equal(overview.status, 200);
  const data = await overview.json();
  assert.equal(data.counts.users, 1);
  assert.equal(data.counts.active_tokens, 1);
  // Privacy-by-design: admin overview must NEVER expose private project lists.
  assert.equal("projects" in data, false);

  const revoke = await worker.fetch(
    new Request("https://sync.example/v1/admin/tokens/tok_1/revoke", {
      method: "POST",
      headers: { Authorization: "Bearer super-admin-secret" },
    }),
    env,
    dummyCtx,
  );
  assert.equal(revoke.status, 200);
  assert.ok(tables.sync_tokens.get("tok_1").revoked_at > 0);
});

test("user self-service portal UI and account overview / project deletion APIs", async () => {
  const { env, tables, r2 } = createMockEnv();
  const headers = { Authorization: "Bearer test-secret-token-12345" };

  const portalRes = await worker.fetch(new Request("https://sync.example/account"), env, dummyCtx);
  assert.equal(portalRes.status, 200);
  assert.match(await portalRes.text(), /Glossa/);

  const rootHtml = await worker.fetch(
    new Request("https://sync.example/", { headers: { Accept: "text/html" } }),
    env,
    dummyCtx,
  );
  assert.equal(rootHtml.status, 200);
  assert.match(rootHtml.headers.get("Content-Type") ?? "", /text\/html/);

  const hash = await sha256Hex("sample");
  tables.blobs.set(`owner:${hash}`, { user_id: "owner", hash, size: 6, created_at: 1 });
  r2.set(`owner/blobs/${hash}`, Buffer.from("sample"));
  tables.projects.set("owner:proj-alpha", {
    user_id: "owner",
    project_id: "proj-alpha",
    name: "Private Paper",
    revision: 1,
    manifest_json: JSON.stringify([{ path: "a.tex", hash, size: 6 }]),
    file_count: 1,
    total_bytes: 6,
    encrypted: 1,
    updated_at: 100,
  });

  const accRes = await worker.fetch(
    new Request("https://sync.example/v1/account/overview", { headers }),
    env,
    dummyCtx,
  );
  assert.equal(accRes.status, 200);
  const acc = await accRes.json();
  assert.equal(acc.projects.length, 1);
  assert.equal(acc.projects[0].name, "Private Paper");

  const delRes = await worker.fetch(
    new Request("https://sync.example/v1/sync/projects/proj-alpha", {
      method: "DELETE",
      headers,
    }),
    env,
    dummyCtx,
  );
  assert.equal(delRes.status, 200);
  const delBody = await delRes.json();
  assert.equal(delBody.freedBlobs, 1);
  assert.equal(tables.projects.size, 0);
  assert.equal(r2.size, 0);
});
