import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
// The real sync worker, running in-process on SQLite + an in-memory R2 bucket.
import worker from "../../sync-worker/src/index.ts";
import { createCtx, createMockEnv } from "../../sync-worker/test/mock-env.mjs";
import {
  credentialAccount,
  decryptBytes,
  decryptText,
  E2EE_PARAMS_KEY,
  encryptBytes,
  encryptText,
  isSyncableSettingKey,
  projectFolderName,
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
    setKey: (account, apiKey) =>
      withDb((d) => d.request({ type: "credential_write", account, apiKey })),
    getKey: (account) => withDb((d) => d.request({ type: "credential_read", account }).value),
    deleteKey: (account) => withDb((d) => d.request({ type: "credential_delete", account })),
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

test("a device's first sync follows the cloud, and keeps list entries from both sides", async () => {
  freshServer();
  const memory = "glossa-agent-memory-global-v1";
  const a = await device(OWNER_TOKEN);
  a.setSetting("theme", "nord");
  a.setSetting(memory, JSON.stringify([{ id: "m1", title: "from A" }]));
  await a.sync({ syncProject: false });

  // B is started later, so its default theme is newer than A's choice.
  await new Promise((resolve) => setTimeout(resolve, 5));
  const b = await device(OWNER_TOKEN);
  b.setSetting("theme", "light");
  b.setSetting("glossa-locale", "ko");
  b.setSetting(memory, JSON.stringify([{ id: "m2", title: "from B" }]));
  await b.sync({ syncProject: false });
  assert.equal(b.getSetting("theme"), "nord");
  assert.equal(b.getSetting("glossa-locale"), "ko");

  await a.sync({ syncProject: false });
  assert.equal(a.getSetting("theme"), "nord");
  assert.equal(a.getSetting("glossa-locale"), "ko");
  for (const side of [a, b]) {
    const ids = JSON.parse(side.getSetting(memory)).map((item) => item.id);
    assert.deepEqual(ids, ["m1", "m2"]);
  }

  // Afterwards B's own changes win again.
  b.setSetting("theme", "dracula");
  await b.sync({ syncProject: false });
  await a.sync({ syncProject: false });
  assert.equal(a.getSetting("theme"), "dracula");
  assert.equal((await b.sync({ syncProject: false })).settings.pushed, 0);
});

test("a listed cloud project downloads into a new folder, on any device", async () => {
  freshServer();
  const a = await device(OWNER_TOKEN, { projectName: "thesis" });
  await a.write("ch1.md", "# One");
  await a.write("papers/p.pdf", "%PDF");
  await a.sync({ syncSettings: false });

  const b = await device(OWNER_TOKEN, { projectName: "other" });
  const listed = await b.sync({ type: "list_projects" });
  assert.equal(listed.currentProjectId, null);
  assert.deepEqual(
    listed.projects.map((p) => [p.name, p.fileCount]),
    [["thesis", 2]],
  );
  const { projectId } = listed.projects[0];
  const own = await a.sync({ type: "list_projects" });
  assert.equal(own.currentProjectId, projectId);

  // The first device already synced this project elsewhere: that must not read as deletions.
  for (const side of [a, b]) {
    const destination = path.join(path.dirname(side.project), "downloads");
    await mkdir(destination);
    const { project } = await side.sync({ type: "download_project", destination, projectId });
    assert.equal(project.downloaded, 2);
    assert.equal(project.path, path.join(await realpath(destination), "thesis"));
    assert.equal(await readFile(path.join(project.path, "ch1.md"), "utf8"), "# One");
    await assert.rejects(
      side.sync({ type: "download_project", destination, projectId }),
      /SYNC_FOLDER_EXISTS/,
    );

    // The copy syncs like any other folder afterwards.
    const next = await side.sync({ projectPath: project.path, syncSettings: false });
    assert.equal(next.project.uploaded + next.project.downloaded + next.project.deleted, 0);
    assert.equal(next.project.totalFiles, 2);
  }
  const original = await a.sync({ syncSettings: false });
  assert.equal(original.project.deleted, 0);
  assert.equal(existsSync(a.file("ch1.md")), true);

  await assert.rejects(
    b.sync({ type: "download_project", destination: scratch, projectId: "proj_missing" }),
    /SYNC_PROJECT_MISSING/,
  );
});

test("an emptied folder of the same name restores the project instead of clearing the cloud", async () => {
  freshServer();
  const a = await device(OWNER_TOKEN, { projectName: "thesis" });
  await a.write("ch1.md", "# One");
  const first = await a.sync({ syncSettings: false });
  assert.equal(first.project.created, true);
  await rm(a.project, { recursive: true });
  await mkdir(a.project);
  const again = await a.sync({ syncSettings: false });
  assert.equal(again.project.adopted, true);
  assert.equal(again.project.downloaded, 1);
  assert.equal(await a.read("ch1.md"), "# One");
});

test("folder names for downloaded projects are safe on every platform", () => {
  assert.equal(projectFolderName("论文 v2"), "论文 v2");
  assert.equal(projectFolderName("../../etc"), "-..-etc");
  assert.equal(projectFolderName("a:b?"), "a-b-");
  assert.equal(projectFolderName("con"), "_con");
  assert.equal(projectFolderName(" .. "), "project");
});

const SECRETS = { syncProject: false, syncSecrets: true };
const PASSWORD = { passphrase: "correct horse battery" };
const OPENALEX = credentialAccount("openalex", "");
const ZOTERO = credentialAccount("zotero", "");
const agentConfig = (model, extra = {}) =>
  JSON.stringify({
    provider: "glossa-custom",
    protocol: "openai",
    baseUrl: "https://llm.example/v1",
    model,
    skillIds: [],
    permissionMode: "ask",
    ...extra,
  });
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test("API keys and their services reach another device, and the server sees only ciphertext", async () => {
  const { db } = freshServer();
  const a = await device(OWNER_TOKEN, PASSWORD);
  a.setKey(OPENALEX, "sk-openalex-secret");
  a.setSetting(
    "glossa-agent-config-v1:C%3A%5Ca",
    agentConfig("big-model", {
      customHeaders: "X-Team: header-secret",
      permissionMode: "auto",
      skillIds: ["only-here"],
    }),
  );
  a.setSetting(
    "glossa-embedding-v1",
    JSON.stringify({ endpoint: "https://emb.example/v1", model: "e1" }),
  );
  const first = await a.sync(SECRETS);
  assert.deepEqual(first.secrets, { pushed: 3, pulled: 0, skipped: 0 });

  const rows = db.prepare("SELECT key, value, encrypted FROM kv_entries").all();
  const dump = JSON.stringify(rows);
  for (const text of ["openalex", OPENALEX, "header-secret", "llm.example", "emb.example"]) {
    assert.equal(dump.includes(text), false, text);
  }

  // B has a project without a model and one the user already set up.
  const b = await device(OWNER_TOKEN, PASSWORD);
  b.setSetting("glossa-agent-config-v1:%2Fempty", agentConfig(""));
  await tick();
  const pulled = await b.sync(SECRETS);
  assert.deepEqual(pulled.secrets, { pushed: 0, pulled: 3, skipped: 0 });
  assert.equal(b.getKey(OPENALEX), "sk-openalex-secret");
  assert.equal(JSON.parse(b.getSetting("glossa-embedding-v1")).model, "e1");
  for (const key of ["glossa-agent-config-v1:", "glossa-agent-config-v1:%2Fempty"]) {
    const config = JSON.parse(b.getSetting(key));
    assert.equal(config.model, "big-model");
    assert.equal(config.customHeaders, "X-Team: header-secret");
    assert.equal(config.permissionMode, "ask");
    assert.deepEqual(config.skillIds, []);
  }
  for (const side of [a, b]) {
    assert.deepEqual((await side.sync(SECRETS)).secrets, { pushed: 0, pulled: 0, skipped: 0 });
  }

  // A project that has its own model keeps it.
  b.setSetting("glossa-agent-config-v1:%2Fempty", agentConfig("own-model"));
  await tick();
  a.setSetting("glossa-agent-config-v1:C%3A%5Ca", agentConfig("bigger-model"));
  await a.sync(SECRETS);
  await b.sync(SECRETS);
  assert.equal(JSON.parse(b.getSetting("glossa-agent-config-v1:%2Fempty")).model, "own-model");

  // Changes and deletions travel both ways.
  b.setKey(OPENALEX, "sk-rotated");
  b.setKey(ZOTERO, "zotero-key");
  await b.sync(SECRETS);
  await a.sync(SECRETS);
  assert.equal(a.getKey(OPENALEX), "sk-rotated");
  assert.equal(a.getKey(ZOTERO), "zotero-key");
  a.deleteKey(ZOTERO);
  await a.sync(SECRETS);
  await b.sync(SECRETS);
  assert.equal(b.getKey(ZOTERO), null);
  assert.equal(b.getKey(OPENALEX), "sk-rotated");
});

test("API keys stay on the device without a password, and when switched off", async () => {
  const { db } = freshServer();
  const count = () =>
    db.prepare("SELECT COUNT(*) AS n FROM kv_entries WHERE key LIKE 'glossa-secret-%'").get().n;
  const plain = await device(OWNER_TOKEN);
  plain.setKey(OPENALEX, "sk-1");
  const res = await plain.sync(SECRETS);
  assert.equal(res.secrets.passwordRequired, true);
  assert.equal(count(), 0);

  const off = await device(OWNER_TOKEN, PASSWORD);
  off.setKey(OPENALEX, "sk-1");
  assert.equal((await off.sync({ syncProject: false })).secrets, null);
  assert.equal(count(), 0);
  assert.equal(off.getKey(OPENALEX), "sk-1");
});

test("the sync token and password are never uploaded", async () => {
  const { db } = freshServer();
  const a = await device(OWNER_TOKEN, PASSWORD);
  a.setSetting(
    "glossa-cloud-sync-v1",
    JSON.stringify({ mode: "self-hosted", workerUrl: "https://Other.example/" }),
  );
  for (const url of [URL_BASE, "https://sync.wik.im", "https://other.example"]) {
    a.setKey(credentialAccount("cloud-sync-token", url), "token");
    a.setKey(credentialAccount("cloud-sync-passphrase", url), "password");
  }
  assert.equal((await a.sync(SECRETS)).secrets.pushed, 0);
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM kv_entries WHERE key LIKE 'glossa-secret-%'").get().n,
    0,
  );
  // The same value is asserted in agent_credentials.rs.
  assert.equal(
    credentialAccount("cloud-sync-passphrase", "https://sync.wik.im"),
    "abeaa6755e6089a205ff7b99e98c83547a71fbfb62b0b24c08f4d11e8b95b27d",
  );
});

test("a key entered later wins when both devices already had one", async () => {
  freshServer();
  const a = await device(OWNER_TOKEN, PASSWORD);
  const b = await device(OWNER_TOKEN, PASSWORD);
  a.setKey(OPENALEX, "old");
  a.setKey(ZOTERO, "older");
  await tick();
  b.setKey(OPENALEX, "new");
  await a.sync(SECRETS);
  await b.sync(SECRETS);
  await a.sync(SECRETS);
  assert.equal(a.getKey(OPENALEX), "new");
  assert.equal(b.getKey(OPENALEX), "new");
  assert.equal(b.getKey(ZOTERO), "older");
});

test("a server cannot swap, forge or delete keys", async () => {
  const { db } = freshServer();
  const a = await device(OWNER_TOKEN, PASSWORD);
  a.setKey(OPENALEX, "sk-openalex");
  a.setKey(ZOTERO, "sk-zotero");
  await a.sync(SECRETS);
  const rows = db
    .prepare("SELECT key, value FROM kv_entries WHERE key LIKE 'glossa-secret-%' ORDER BY key")
    .all();
  assert.equal(rows.length, 2);
  const write = db.prepare(
    "UPDATE kv_entries SET value = ?, encrypted = ?, deleted = ?, updated_at = ? WHERE key = ?",
  );
  const later = Date.now() + 60_000;

  write.run(rows[1].value, 1, 0, later, rows[0].key);
  write.run(rows[0].value, 1, 0, later, rows[1].key);
  const b = await device(OWNER_TOKEN, PASSWORD);
  const swapped = await b.sync(SECRETS);
  assert.deepEqual(swapped.secrets, { pushed: 0, pulled: 0, skipped: 2 });
  assert.equal(b.getKey(OPENALEX), null);

  write.run(
    JSON.stringify({ id: `credential:${OPENALEX}`, value: "evil" }),
    0,
    0,
    later,
    rows[0].key,
  );
  write.run(null, 0, 1, later, rows[1].key);
  await a.sync(SECRETS);
  assert.equal(a.getKey(OPENALEX), "sk-openalex");
  assert.equal(a.getKey(ZOTERO), "sk-zotero");
});

test("keys arrive on a device that synced with an older app version in between", async () => {
  freshServer();
  const a = await device(OWNER_TOKEN, PASSWORD);
  const b = await device(OWNER_TOKEN, PASSWORD);
  a.setKey(OPENALEX, "sk-1");
  a.setSetting("theme", "nord");
  await a.sync(SECRETS);
  await b.sync({ syncProject: false }); // like a version that ignores the keys
  assert.equal(b.getKey(OPENALEX), null);
  await b.sync(SECRETS);
  assert.equal(b.getKey(OPENALEX), "sk-1");
});

test("after the cloud data was cleared, devices upload again and keep receiving changes", async () => {
  const { db } = freshServer();
  const a = await device(OWNER_TOKEN, PASSWORD);
  const b = await device(OWNER_TOKEN, PASSWORD);
  a.setKey(OPENALEX, "sk-1");
  a.setSetting("theme", "nord");
  a.setSetting("glossa-locale", "zh");
  await a.write("main.tex", "text");
  await a.sync({ syncSecrets: true });
  await b.sync(SECRETS);

  db.exec("DELETE FROM kv_entries"); // the portal's "clear settings"
  a.setSetting("theme", "dracula");
  const again = await a.sync({ syncSecrets: true });
  assert.equal(again.settings.pushed, 2);
  assert.equal(again.secrets.pushed, 1);
  assert.equal(a.getKey(OPENALEX), "sk-1");
  await b.sync(SECRETS);
  assert.equal(b.getSetting("theme"), "dracula");
  assert.equal(b.getSetting("glossa-locale"), "zh");

  const c = await device(OWNER_TOKEN, PASSWORD);
  await a.shareProjectId(c);
  const fresh = await c.sync({ syncSecrets: true });
  assert.equal(fresh.settings.skipped, 0);
  assert.equal(c.getKey(OPENALEX), "sk-1");
  assert.equal(await c.read("main.tex"), "text");
});

test("setting a password later replaces the readable copies in the cloud", async () => {
  const { db } = freshServer();
  const memory = "glossa-agent-memory-global-v1";
  const plain = await device(OWNER_TOKEN);
  plain.setSetting(memory, "readable notes");
  await plain.sync({ syncProject: false });
  const a = await device(OWNER_TOKEN, PASSWORD);
  await a.sync(SECRETS); // receives the entry
  await a.sync(SECRETS); // and encrypts it
  const row = db.prepare("SELECT value, encrypted FROM kv_entries WHERE key = ?").get(memory);
  assert.equal(row.encrypted, 1);
  assert.equal(row.value.includes("readable notes"), false);
  assert.equal((await a.sync(SECRETS)).settings.pushed, 0);
});

test("a device whose clock is slow can still change a synced key", async () => {
  const { db } = freshServer();
  const a = await device(OWNER_TOKEN, PASSWORD);
  a.setKey(OPENALEX, "first");
  await a.sync(SECRETS);
  db.prepare("UPDATE kv_entries SET updated_at = ?").run(Date.now() + 3_600_000);
  a.setKey(OPENALEX, "second");
  await a.sync(SECRETS);
  assert.equal(a.getKey(OPENALEX), "second");
  const b = await device(OWNER_TOKEN, PASSWORD);
  await b.sync(SECRETS);
  assert.equal(b.getKey(OPENALEX), "second");
});
