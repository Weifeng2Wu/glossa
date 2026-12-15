import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
// The real sync worker, running in-process on SQLite + an in-memory R2 bucket.
import worker from "../../sync-worker/src/index.ts";
import { createCtx, createMockEnv } from "../../sync-worker/test/mock-env.mjs";
import {
  decryptBytes,
  decryptText,
  E2EE_PARAMS_KEY,
  encryptBytes,
  encryptText,
  isSyncableSettingKey,
  runCloudSync,
  safeRelativePath,
  shouldIgnoreProjectFile,
} from "../src/cloud-sync.mjs";
import { AppDatabase } from "../src/storage.mjs";

const URL_BASE = "https://sync.test";
const scratch = await mkdtemp(path.join(tmpdir(), "glossa-sync-test-"));
after(() => rm(scratch, { recursive: true, force: true }));

const realFetch = globalThis.fetch;
let currentEnv = null;
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input.url;
  if (!url.startsWith(URL_BASE)) return realFetch(input, init);
  return worker.fetch(new Request(url, init), currentEnv, createCtx());
};
after(() => {
  globalThis.fetch = realFetch;
});

let counter = 0;
/** A simulated machine: its own app database and its own copy of the project folder. */
async function device(token, { passphrase = "", projectName = "paper" } = {}) {
  counter += 1;
  const dir = path.join(scratch, `device-${counter}`);
  const project = path.join(dir, projectName);
  await mkdir(project, { recursive: true });
  const dbFile = path.join(dir, "glossa.sqlite");
  const db = new AppDatabase(dbFile);
  db.close();
  const sync = (extra = {}) =>
    runCloudSync(
      { type: "sync_all", workerUrl: URL_BASE, token, passphrase, projectPath: project, ...extra },
      dbFile,
      { onProgress: () => {} },
    );
  const withDb = (fn) => {
    const handle = new AppDatabase(dbFile);
    try {
      return fn(handle);
    } finally {
      handle.close();
    }
  };
  return {
    project,
    sync,
    file: (rel) => path.join(project, ...rel.split("/")),
    write: async (rel, content, mtime) => {
      const target = path.join(project, ...rel.split("/"));
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content);
      if (mtime) await utimes(target, mtime / 1000, mtime / 1000);
    },
    read: (rel) => readFile(path.join(project, ...rel.split("/")), "utf8"),
    setSetting: (key, value) => withDb((d) => d.set(key, value)),
    getSetting: (key) => withDb((d) => d.settings()[key]),
    shareProjectId: async (other) => {
      await mkdir(path.join(other.project, ".glossa"), { recursive: true });
      await writeFile(
        path.join(other.project, ".glossa", "project.json"),
        await readFile(path.join(project, ".glossa", "project.json")),
      );
    },
  };
}

function freshServer(overrides) {
  const mock = createMockEnv(overrides);
  currentEnv = mock.env;
  return mock;
}

const OWNER_TOKEN = "test-secret-token-12345";

test("legacy E2EE text and binary envelopes still round-trip", () => {
  const encrypted = encryptText(JSON.stringify({ theme: "nord" }), "pw");
  assert.equal(decryptText(encrypted, "pw"), JSON.stringify({ theme: "nord" }));
  assert.throws(() => decryptText(encrypted, "wrong"), /SYNC_DECRYPT_FAILED/);
  const pdf = Buffer.from("%PDF-1.7 hello");
  assert.deepEqual(decryptBytes(encryptBytes(pdf, "pw"), "pw"), pdf);
});

test("syncable setting key allowlist includes preferences and memory, excludes secrets", () => {
  assert.equal(isSyncableSettingKey("theme"), true);
  assert.equal(isSyncableSettingKey("glossa-agent-memory-project-v1:%2Fpaper"), true);
  assert.equal(isSyncableSettingKey("glossa-cloud-sync-v1"), false);
  assert.equal(isSyncableSettingKey("recent-projects"), false);
  assert.equal(isSyncableSettingKey(E2EE_PARAMS_KEY), false);
});

test("manifest paths are checked for the local platform", () => {
  assert.equal(safeRelativePath("figures/plot.pdf", "linux"), true);
  assert.equal(safeRelativePath("../escape", "linux"), false);
  assert.equal(safeRelativePath(".git/config", "linux"), false);
  assert.equal(safeRelativePath("notes:stream", "linux"), true);
  assert.equal(safeRelativePath("notes:stream", "win32"), false);
  assert.equal(safeRelativePath("con.txt", "win32"), false);
  assert.equal(safeRelativePath("trailing.", "win32"), false);
});

test("settings changes on either device reach the other, including deletions", async () => {
  freshServer();
  const a = await device(OWNER_TOKEN);
  const b = await device(OWNER_TOKEN);

  a.setSetting("theme", "nord");
  a.setSetting("glossa-locale", "zh");
  await a.sync({ syncProject: false });
  const first = await b.sync({ syncProject: false });
  assert.equal(b.getSetting("theme"), "nord");
  assert.equal(first.settings.pulled, 2);

  // B changes one key; A, which changed nothing, must pick it up instead of overwriting it.
  b.setSetting("theme", "dracula");
  await b.sync({ syncProject: false });
  const again = await a.sync({ syncProject: false });
  assert.equal(a.getSetting("theme"), "dracula");
  assert.equal(again.settings.pushed, 0);

  // Independent edits to different keys both survive.
  a.setSetting("glossa-locale", "ko");
  b.setSetting("theme", "nord");
  await a.sync({ syncProject: false });
  await b.sync({ syncProject: false });
  await a.sync({ syncProject: false });
  assert.equal(a.getSetting("theme"), "nord");
  assert.equal(b.getSetting("glossa-locale"), "ko");

  // A deletion travels too.
  a.setSetting("glossa-locale", null);
  await a.sync({ syncProject: false });
  await b.sync({ syncProject: false });
  assert.equal(b.getSetting("glossa-locale"), undefined);

  // A sync with nothing to do sends nothing.
  const idle = await b.sync({ syncProject: false });
  assert.equal(idle.settings.pushed, 0);
  assert.equal(idle.settings.pulled, 0);
});

test("project files sync both ways; deletions propagate to the trash; conflicts keep both", async () => {
  freshServer();
  const a = await device(OWNER_TOKEN);
  await a.write("main.tex", "\\section{Intro}");
  await a.write("figures/plot.svg", "<svg/>");
  const first = await a.sync({ syncSettings: false });
  assert.equal(first.project.uploaded, 2);

  const b = await device(OWNER_TOKEN);
  await a.shareProjectId(b);
  const pulled = await b.sync({ syncSettings: false });
  assert.equal(pulled.project.downloaded, 2);
  assert.equal(await b.read("figures/plot.svg"), "<svg/>");

  // Unchanged files are not uploaded again.
  const idle = await a.sync({ syncSettings: false });
  assert.equal(idle.project.uploaded, 0);
  assert.equal(idle.project.downloaded, 0);

  // B edits, A receives.
  await b.write("main.tex", "\\section{Introduction}");
  await b.sync({ syncSettings: false });
  await a.sync({ syncSettings: false });
  assert.equal(await a.read("main.tex"), "\\section{Introduction}");

  // A deletes; B's copy moves to the sync trash instead of coming back to A.
  await rm(a.file("figures/plot.svg"));
  await a.sync({ syncSettings: false });
  const removed = await b.sync({ syncSettings: false });
  assert.equal(removed.project.deleted, 1);
  assert.equal(existsSync(b.file("figures/plot.svg")), false);
  const trash = path.join(b.project, ".glossa", "sync-trash");
  assert.equal((await readdir(trash)).length, 1);
  await a.sync({ syncSettings: false });
  assert.equal(existsSync(a.file("figures/plot.svg")), false);

  // Both edit the same file: each keeps its own, the other version sits beside it.
  await a.write("main.tex", "A's version");
  await b.write("main.tex", "B's version");
  await a.sync({ syncSettings: false });
  const conflict = await b.sync({ syncSettings: false });
  assert.equal(conflict.project.conflicts, 1);
  assert.equal(await b.read("main.tex"), "B's version");
  const copies = (await readdir(b.project)).filter((n) => n.includes("cloud conflict"));
  assert.equal(copies.length, 1);
  assert.equal(await b.read(copies[0]), "A's version");
  await a.sync({ syncSettings: false });
  assert.equal(await a.read("main.tex"), "B's version");
  assert.equal(await a.read(copies[0]), "A's version");
});

test("a second machine joins the cloud project of the same name", async () => {
  freshServer();
  const a = await device(OWNER_TOKEN, { projectName: "thesis" });
  await a.write("ch1.md", "# One");
  await a.sync({ syncSettings: false });
  const b = await device(OWNER_TOKEN, { projectName: "thesis" });
  const res = await b.sync({ syncSettings: false });
  assert.equal(res.project.adopted, true);
  assert.equal(await b.read("ch1.md"), "# One");
});

test("encryption is per account: any device with the password can read, others are told why", async () => {
  const { env, db, r2 } = freshServer({
    AUTH_MODE: "multi",
    GITHUB_CLIENT_ID: "id",
    GITHUB_CLIENT_SECRET: "secret",
  });
  const { sha256Hex } = await import("../../sync-worker/src/crypto.ts");
  db.prepare(
    "INSERT INTO users (id, github_id, login, avatar_url, created_at, updated_at) VALUES ('usr_1','1','alice','',1,1)",
  ).run();
  for (const [id, token] of [
    ["tok_mac", "glossa_mac"],
    ["tok_pc", "glossa_pc"],
  ]) {
    db.prepare(
      "INSERT INTO sync_tokens (id, user_id, token_hash, label, created_at, last_used_at) VALUES (?, 'usr_1', ?, 'x', 1, 1)",
    ).run(id, await sha256Hex(token));
  }
  assert.ok(env);

  // Two machines with different tokens and the same password.
  const mac = await device("glossa_mac", { passphrase: "correct horse" });
  mac.setSetting("glossa-agent-memory-global-v1", "secret research notes");
  await mac.write("draft.md", "unpublished result");
  await mac.sync();

  for (const object of r2.values()) {
    assert.equal(object.toString("utf8").includes("unpublished result"), false);
  }
  const stored = db
    .prepare("SELECT value, encrypted FROM kv_entries WHERE key = 'glossa-agent-memory-global-v1'")
    .get();
  assert.equal(stored.encrypted, 1);
  assert.equal(stored.value.includes("secret research notes"), false);

  const pc = await device("glossa_pc", { passphrase: "correct horse" });
  await mac.shareProjectId(pc);
  await pc.sync();
  assert.equal(pc.getSetting("glossa-agent-memory-global-v1"), "secret research notes");
  assert.equal(await pc.read("draft.md"), "unpublished result");

  // Deterministic file encryption: a second sync uploads nothing.
  const idle = await mac.sync();
  assert.equal(idle.project.uploaded, 0);

  const noPassword = await device("glossa_pc");
  await assert.rejects(noPassword.sync(), /SYNC_PASSPHRASE_REQUIRED/);
  const wrong = await device("glossa_pc", { passphrase: "wrong" });
  await assert.rejects(wrong.sync(), /SYNC_WRONG_PASSPHRASE/);
});

test("data written by the old client with the token-derived key is still read", async () => {
  const { env } = freshServer();
  const legacyKey = `glossa-auto-e2ee-v1:${OWNER_TOKEN}`;
  await worker.fetch(
    new Request(`${URL_BASE}/v1/sync/kv`, {
      method: "POST",
      headers: { Authorization: `Bearer ${OWNER_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        entries: [
          {
            key: "theme",
            value: encryptText("caffeine", legacyKey),
            encrypted: true,
            updatedAt: 5,
          },
        ],
      }),
    }),
    env,
    createCtx(),
  );
  const a = await device(OWNER_TOKEN);
  await a.sync({ syncProject: false });
  assert.equal(a.getSetting("theme"), "caffeine");
});

test("a remote manifest entry this platform cannot write is kept, never deleted", async () => {
  const { env } = freshServer();
  const a = await device(OWNER_TOKEN);
  await a.write("ok.txt", "fine");
  await a.sync({ syncSettings: false });
  const { createHash } = await import("node:crypto");
  const projectId = JSON.parse(
    await readFile(path.join(a.project, ".glossa", "project.json"), "utf8"),
  ).id;
  const manifest = await (
    await worker.fetch(
      new Request(`${URL_BASE}/v1/sync/projects/${projectId}/manifest`, {
        headers: { Authorization: `Bearer ${OWNER_TOKEN}` },
      }),
      env,
      createCtx(),
    )
  ).json();
  const odd = {
    path: ".git/hooks/post-checkout",
    hash: createHash("sha256").update("x").digest("hex"),
    size: 1,
    mtime: 1,
    encrypted: false,
  };
  await worker.fetch(
    new Request(`${URL_BASE}/v1/sync/projects/${projectId}/manifest`, {
      method: "POST",
      headers: { Authorization: `Bearer ${OWNER_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "paper",
        baseRevision: manifest.revision,
        files: [...manifest.files, odd],
      }),
    }),
    env,
    createCtx(),
  );
  await a.sync({ syncSettings: false });
  assert.equal(existsSync(path.join(a.project, ".git", "hooks", "post-checkout")), false);
  const after = await (
    await worker.fetch(
      new Request(`${URL_BASE}/v1/sync/projects/${projectId}/manifest`, {
        headers: { Authorization: `Bearer ${OWNER_TOKEN}` },
      }),
      env,
      createCtx(),
    )
  ).json();
  assert.ok(after.files.some((f) => f.path === odd.path));
});

test("project sync exclusion rules skip ML weights, archives, LaTeX aux, and optional PDFs", () => {
  assert.equal(shouldIgnoreProjectFile("paper/main.tex"), false);
  assert.equal(shouldIgnoreProjectFile("refs.bib"), false);
  assert.equal(shouldIgnoreProjectFile("papers/smith2025.pdf"), false);
  assert.equal(shouldIgnoreProjectFile("papers/smith2025.pdf", { includePdfs: false }), true);
  assert.equal(shouldIgnoreProjectFile("a100_backup/model.safetensors"), true);
  assert.equal(shouldIgnoreProjectFile("checkpoints/epoch1.pt"), true);
  assert.equal(shouldIgnoreProjectFile("data/archive.tar.gz"), true);
  assert.equal(shouldIgnoreProjectFile("paper/main.aux"), true);
  assert.equal(shouldIgnoreProjectFile("paper/main.synctex.gz"), true);
  assert.equal(
    shouldIgnoreProjectFile("a100_backup/results.json", {
      ignoreRules: [{ pattern: "a100_backup", dirOnly: true }],
    }),
    true,
  );
});
