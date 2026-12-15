import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const MIGRATIONS = new URL("../migrations/", import.meta.url);

/** D1 on top of a real in-memory SQLite database with every migration applied. */
export function createD1() {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    db.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));
  }
  const plain = (row) => (row ? { ...row } : null);
  const statement = (sql, params = []) => ({
    bind: (...next) => statement(sql, next),
    async first() {
      return plain(db.prepare(sql).get(...params));
    },
    async all() {
      return {
        success: true,
        results: db
          .prepare(sql)
          .all(...params)
          .map(plain),
      };
    },
    async run() {
      const result = db.prepare(sql).run(...params);
      return { success: true, meta: { changes: Number(result.changes) } };
    },
  });
  return {
    db,
    prepare: (sql) => statement(sql),
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const results = [];
        for (const stmt of statements) results.push(await stmt.run());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

/** R2 bucket mock that, like R2, verifies a provided SHA-256 checksum. */
export function createR2() {
  const objects = new Map();
  return {
    objects,
    async put(key, body, options = {}) {
      const chunks = [];
      if (body && typeof body.getReader === "function") {
        for await (const chunk of body) chunks.push(Buffer.from(chunk));
      } else if (body) {
        chunks.push(Buffer.from(body));
      }
      const buffer = Buffer.concat(chunks);
      if (options.sha256) {
        const actual = createHash("sha256").update(buffer).digest("hex");
        if (actual !== options.sha256) {
          throw new Error(
            "put: The SHA-256 checksum you specified did not match what we received.",
          );
        }
      }
      objects.set(key, buffer);
      return { key, size: buffer.byteLength, httpEtag: `"${key}"` };
    },
    async get(key) {
      const buffer = objects.get(key);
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
    async delete(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key);
    },
    async list({ prefix = "", cursor, limit = 1000 } = {}) {
      const all = [...objects.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = all.slice(start, start + limit);
      const truncated = start + limit < all.length;
      return {
        objects: page.map((key) => ({ key })),
        truncated,
        cursor: truncated ? String(start + limit) : undefined,
      };
    },
  };
}

export function createMockEnv(overrides = {}) {
  const DB = createD1();
  const BLOBS = createR2();
  return {
    env: {
      DB,
      BLOBS,
      AUTH_MODE: "auto",
      SYNC_TOKEN: "test-secret-token-12345",
      ...overrides,
    },
    db: DB.db,
    r2: BLOBS.objects,
  };
}

export function createCtx() {
  const pending = [];
  return {
    waitUntil(promise) {
      pending.push(promise);
    },
    passThroughOnException() {},
    settle: () => Promise.all(pending),
  };
}
