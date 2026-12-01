import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, readFile, realpath, rename, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ObjectStore, sha256, validateCloudConfig } from "./object-store.mjs";
import { AppDatabase } from "./storage.mjs";

export const DEFAULT_CLOUD_CONFIG = {
  provider: "r2",
  endpoint: "",
  bucket: "",
  prefix: "glossa",
  region: "auto",
  enabled: false,
  intervalMinutes: 30,
};
const MAX_FILE = 2 * 1024 ** 3;
const MAX_TOTAL = 20 * 1024 ** 3;
const MAX_FILES = 50_000;
const SNAPSHOTS_PER_PROJECT = 50;
const PROJECT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const LEGACY_SNAPSHOT =
  /^(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)--([A-Za-z0-9_-]+)--[a-f0-9-]{36}\.json$/;
const PROJECT_SNAPSHOT =
  /^([a-f0-9-]{36})\/snapshots\/(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)--([A-Za-z0-9_-]+)--([A-Za-z0-9_-]*)--[a-f0-9-]{36}\.json$/;
const IGNORED = new Set([
  "node_modules",
  "target",
  "dist",
  "build",
  "out",
  "__pycache__",
  "glossa.sqlite",
  "glossa.sqlite-wal",
  "glossa.sqlite-shm",
]);
const accountFor = (config) =>
  sha256(JSON.stringify(["cloud-backup", config.endpoint, config.bucket]));
const targetFor = (config) =>
  sha256(JSON.stringify([config.endpoint, config.bucket, config.prefix]));
const inside = (root, target) =>
  target === root ||
  (!path.relative(root, target).startsWith(`..${path.sep}`) &&
    path.relative(root, target) !== ".." &&
    !path.isAbsolute(path.relative(root, target)));

export function validBackupPath(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 2048 &&
    !/[\\<>:"|?*]/.test(value) &&
    [...value].every((character) => character.charCodeAt(0) >= 32) &&
    value
      .split("/")
      .every(
        (part) =>
          part &&
          !part.startsWith(".") &&
          !/[. ]$/.test(part) &&
          !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
      )
  );
}

async function openProjectFile(root, relative) {
  if (!validBackupPath(relative)) throw new Error("CLOUD_PATH");
  const filename = path.join(root, ...relative.split("/"));
  if (!inside(root, await realpath(filename))) throw new Error("CLOUD_PATH");
  const info = await lstat(filename);
  if (!info.isFile() || info.isSymbolicLink() || info.nlink > 1) throw new Error("CLOUD_PATH");
  const handle = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  const opened = await handle.stat();
  if (
    !opened.isFile() ||
    opened.ino !== info.ino ||
    opened.dev !== info.dev ||
    opened.nlink > 1 ||
    opened.size > MAX_FILE
  ) {
    await handle.close();
    throw new Error("CLOUD_SIZE_LIMIT");
  }
  return handle;
}

/** Records the stable project ID in `.glossa/project.json`; fails if it already exists. */
async function writeProjectId(root, id) {
  await mkdir(path.join(root, ".glossa"), { recursive: true });
  const handle = await open(path.join(root, ".glossa", "project.json"), "wx");
  try {
    await handle.writeFile(`${JSON.stringify({ id }, null, 2)}\n`);
  } finally {
    await handle.close();
  }
}

async function readProjectId(filename) {
  const info = await lstat(filename).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw new Error("CLOUD_PROJECT_ID");
  });
  if (!info) return null;
  if (!info.isFile() || info.isSymbolicLink() || info.size > 4096)
    throw new Error("CLOUD_PROJECT_ID");
  try {
    const id = JSON.parse(await readFile(filename, "utf8"))?.id;
    if (typeof id === "string" && PROJECT_ID.test(id)) return id;
  } catch {}
  throw new Error("CLOUD_PROJECT_ID");
}

/**
 * Returns the project's stable ID from `.glossa/project.json`, which travels with the folder
 * across renames, moves, copies, clones and restores. Creates it when `create` is set.
 */
export async function projectIdentity(root, { create = false } = {}) {
  const directory = path.join(root, ".glossa");
  const info = await lstat(directory).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw new Error("CLOUD_PROJECT_ID");
  });
  if (info && (!info.isDirectory() || info.isSymbolicLink())) throw new Error("CLOUD_PROJECT_ID");
  const filename = path.join(directory, "project.json");
  const existing = info ? await readProjectId(filename) : null;
  if (existing || !create) return existing;
  const id = randomUUID();
  try {
    await writeProjectId(root, id);
    return id;
  } catch (error) {
    if (error.code === "EEXIST") return (await readProjectId(filename)) ?? id;
    throw new Error("CLOUD_PROJECT_ID");
  }
}

function deviceName() {
  return [...os.hostname()]
    .filter((character) => character.charCodeAt(0) >= 32 && character !== "\u007f")
    .join("")
    .trim()
    .slice(0, 64);
}

/** Parses a snapshot key: per-project (`projects/<id>/snapshots/`) or legacy (`snapshots/`). */
function parseSnapshotKey(prefix, key) {
  const legacyPrefix = `${prefix}/snapshots/`;
  const projectsPrefix = `${prefix}/projects/`;
  let snapshot;
  if (key.startsWith(legacyPrefix)) {
    const match = LEGACY_SNAPSHOT.exec(key.slice(legacyPrefix.length));
    if (match) snapshot = { time: match[1], name: match[2], projectId: null, device: null };
  } else if (key.startsWith(projectsPrefix)) {
    const match = PROJECT_SNAPSHOT.exec(key.slice(projectsPrefix.length));
    if (match && PROJECT_ID.test(match[1]))
      snapshot = {
        time: match[2],
        name: match[3],
        projectId: match[1],
        device: Buffer.from(match[4], "base64url").toString("utf8").slice(0, 64),
      };
  }
  if (!snapshot) return null;
  const createdAt = snapshot.time.replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, "T$1:$2:$3.$4Z");
  if (!Number.isFinite(Date.parse(createdAt))) return null;
  return {
    key,
    createdAt,
    project: Buffer.from(snapshot.name, "base64url").toString("utf8").slice(0, 500),
    projectId: snapshot.projectId,
    device: snapshot.device,
  };
}

export async function scanProject(directory) {
  const root = await realpath(directory);
  const files = [];
  const skipped = [];
  let totalBytes = 0;
  let entriesSeen = 0;
  const seen = new Set();
  async function walk(relative = "") {
    const entries = await readdir(path.join(root, relative), { withFileTypes: true });
    entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
    for (const entry of entries) {
      if (++entriesSeen > 100_000 || relative.split("/").length > 100)
        throw new Error("CLOUD_SIZE_LIMIT");
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      if (
        entry.name.startsWith(".") ||
        IGNORED.has(entry.name) ||
        entry.isSymbolicLink() ||
        (!entry.isDirectory() && !entry.isFile())
      ) {
        skipped.push(name);
        continue;
      }
      if (!validBackupPath(name) || seen.has(name.normalize("NFC").toLowerCase()))
        throw new Error("CLOUD_PATH");
      seen.add(name.normalize("NFC").toLowerCase());
      if (entry.isDirectory()) {
        if (
          !inside(root, await realpath(path.join(root, name))) ||
          (await lstat(path.join(root, name))).isSymbolicLink()
        )
          throw new Error("CLOUD_PATH");
        await walk(name);
        continue;
      }
      const handle = await openProjectFile(root, name);
      try {
        const before = await handle.stat();
        const digest = createHash("sha256");
        for await (const chunk of handle.createReadStream({ autoClose: false }))
          digest.update(chunk);
        const after = await handle.stat();
        if (
          before.size !== after.size ||
          before.mtimeMs !== after.mtimeMs ||
          before.ctimeMs !== after.ctimeMs
        )
          throw new Error("CLOUD_CHANGED");
        files.push({ path: name, size: before.size, sha256: digest.digest("hex") });
        totalBytes += before.size;
        if (files.length > MAX_FILES || totalBytes > MAX_TOTAL) throw new Error("CLOUD_SIZE_LIMIT");
      } finally {
        await handle.close();
      }
    }
  }
  await walk();
  return { root, files, totalBytes, skipped };
}

export function validateManifest(value) {
  if (
    ![1, 2].includes(value?.version) ||
    (value.version === 2 &&
      (typeof value.projectId !== "string" ||
        !PROJECT_ID.test(value.projectId) ||
        typeof value.device !== "string" ||
        value.device.length > 64)) ||
    !Array.isArray(value.files) ||
    value.files.length > MAX_FILES ||
    typeof value.project !== "string" ||
    value.project.length > 500 ||
    typeof value.createdAt !== "string" ||
    !Number.isFinite(Date.parse(value.createdAt))
  )
    throw new Error("CLOUD_MANIFEST");
  const names = new Set();
  let total = 0;
  for (const file of value.files) {
    if (
      !file ||
      !validBackupPath(file.path) ||
      !/^[a-f0-9]{64}$/.test(file.sha256) ||
      !Number.isSafeInteger(file.size) ||
      file.size < 0 ||
      file.size > MAX_FILE
    )
      throw new Error("CLOUD_MANIFEST");
    const name = file.path.normalize("NFC").toLowerCase();
    if (names.has(name)) throw new Error("CLOUD_MANIFEST");
    names.add(name);
    total += file.size;
    if (total > MAX_TOTAL) throw new Error("CLOUD_SIZE_LIMIT");
  }
  for (const name of names) {
    const parts = name.split("/");
    parts.pop();
    while (parts.length) {
      if (names.has(parts.join("/"))) throw new Error("CLOUD_MANIFEST");
      parts.pop();
    }
  }
  return value;
}

export class CloudBackup {
  constructor(database) {
    this.database = database;
  }
  read(key) {
    return this.database.request({ type: "record_read", namespace: "cloud-backup", key }).value;
  }
  write(key, value) {
    this.database.request({ type: "record_write", namespace: "cloud-backup", key, value });
  }
  credentials(config) {
    const record = this.database.request({
      type: "credential_read",
      account: accountFor(config),
    }).value;
    if (!record) throw new Error("CLOUD_CREDENTIALS");
    return JSON.parse(record);
  }
  status(projectPath) {
    const config = this.read("config") ?? DEFAULT_CLOUD_CONFIG;
    let hasCredentials = false;
    try {
      hasCredentials = Boolean(this.credentials(config));
    } catch {}
    return {
      config,
      hasCredentials,
      lastBackup: projectPath
        ? this.read(`project:${targetFor(config)}:${sha256(projectPath)}`)
        : null,
    };
  }
  save(config, credentials) {
    const normalized = validateCloudConfig(config);
    if (credentials) {
      if (
        !["accessKeyId", "secretAccessKey"].every(
          (key) =>
            typeof credentials[key] === "string" &&
            credentials[key].trim().length > 0 &&
            credentials[key].length <= 4096 &&
            !/[\r\n]/.test(credentials[key]),
        ) ||
        (credentials.sessionToken &&
          (typeof credentials.sessionToken !== "string" ||
            credentials.sessionToken.length > 4096 ||
            /[\r\n]/.test(credentials.sessionToken)))
      )
        throw new Error("CLOUD_CREDENTIALS");
      this.database.request({
        type: "credential_write",
        account: accountFor(normalized),
        apiKey: JSON.stringify({
          accessKeyId: credentials.accessKeyId.trim(),
          secretAccessKey: credentials.secretAccessKey.trim(),
          ...(credentials.sessionToken ? { sessionToken: credentials.sessionToken.trim() } : {}),
        }),
      });
    }
    if (normalized.enabled) this.credentials(normalized);
    this.write("config", normalized);
    return this.status();
  }
  store() {
    const config = validateCloudConfig(this.read("config"));
    return new ObjectStore(config, this.credentials(config));
  }
  async test() {
    const store = this.store();
    const key = `${store.config.prefix}/checks/${randomUUID()}`;
    const body = Buffer.from("Glossa connection check");
    await store.put(key, body);
    try {
      if (!(await store.get(key, 1024)).equals(body)) throw new Error("CLOUD_INTEGRITY");
      await store.list(`${store.config.prefix}/snapshots/`);
    } finally {
      const response = await store.request("DELETE", key);
      await response.body?.cancel();
    }
    return { ok: true };
  }
  async backup(projectPath) {
    const store = this.store();
    const scan = await scanProject(projectPath);
    const projectId = await projectIdentity(scan.root, { create: true });
    const fingerprint = sha256(JSON.stringify([projectId, scan.files]));
    const recordKey = `project:${targetFor(store.config)}:${sha256(projectPath)}`;
    const previous = this.read(recordKey);
    if (previous?.fingerprint === fingerprint && (await store.has(previous.key)))
      return {
        ...previous,
        unchanged: true,
        uploadedFiles: 0,
        skipped: scan.skipped.slice(0, 50),
        skippedCount: scan.skipped.length,
      };
    let uploadedFiles = 0;
    for (const file of scan.files) {
      const key = `${store.config.prefix}/blobs/${file.sha256}`;
      if (await store.has(key)) continue;
      const handle = await openProjectFile(scan.root, file.path);
      try {
        const digest = createHash("sha256");
        const stream = handle.createReadStream({ autoClose: false });
        const body = async function* () {
          for await (const chunk of stream) {
            digest.update(chunk);
            yield chunk;
          }
        };
        await store.put(key, body(), file.sha256, file.size);
        if (digest.digest("hex") !== file.sha256) throw new Error("CLOUD_CHANGED");
        uploadedFiles++;
      } finally {
        await handle.close();
      }
    }
    const createdAt = new Date().toISOString();
    const manifest = {
      version: 2,
      project: path.basename(scan.root),
      projectId,
      device: deviceName(),
      createdAt,
      files: scan.files,
    };
    const name = Buffer.from(manifest.project).toString("base64url");
    const device = Buffer.from(manifest.device).toString("base64url");
    const key = `${store.config.prefix}/projects/${projectId}/snapshots/${createdAt.replace(/[:.]/g, "-")}--${name}--${device}--${randomUUID()}.json`;
    const encoded = Buffer.from(JSON.stringify(manifest));
    if (encoded.length > 16 * 1024 * 1024) throw new Error("CLOUD_SIZE_LIMIT");
    await store.put(key, encoded);
    const result = {
      key,
      fingerprint,
      createdAt,
      project: manifest.project,
      projectId,
      device: manifest.device,
      fileCount: scan.files.length,
      totalBytes: scan.totalBytes,
      uploadedFiles,
      unchanged: false,
      skipped: scan.skipped.slice(0, 50),
      skippedCount: scan.skipped.length,
    };
    this.write(recordKey, result);
    return result;
  }
  /** Newest first, at most SNAPSHOTS_PER_PROJECT per project so one busy project cannot hide the rest. */
  async list() {
    const store = this.store();
    const { prefix } = store.config;
    const keys = await Promise.all([
      store.list(`${prefix}/projects/`),
      store.list(`${prefix}/snapshots/`),
    ]);
    const counts = new Map();
    return keys
      .flat()
      .flatMap((key) => parseSnapshotKey(prefix, key) ?? [])
      .sort((left, right) =>
        left.createdAt === right.createdAt
          ? right.key.localeCompare(left.key)
          : right.createdAt.localeCompare(left.createdAt),
      )
      .filter((snapshot) => {
        const group = snapshot.projectId ?? `legacy:${snapshot.project}`;
        const count = (counts.get(group) ?? 0) + 1;
        counts.set(group, count);
        return count <= SNAPSHOTS_PER_PROJECT;
      });
  }
  async restore(key, parent) {
    const store = this.store();
    const snapshot = typeof key === "string" ? parseSnapshotKey(store.config.prefix, key) : null;
    if (!snapshot) throw new Error("CLOUD_MANIFEST");
    let manifest;
    try {
      manifest = validateManifest(JSON.parse(await store.get(key)));
    } catch (error) {
      if (String(error.message).startsWith("CLOUD_")) throw error;
      throw new Error("CLOUD_MANIFEST");
    }
    if ((manifest.projectId ?? null) !== snapshot.projectId) throw new Error("CLOUD_MANIFEST");
    const directory = await realpath(parent);
    const identifier = randomUUID();
    const staging = path.join(directory, `.glossa-restore-${identifier}`);
    const destination = path.join(directory, `glossa-restored-${identifier}`);
    await mkdir(staging, { mode: 0o700 });
    try {
      for (const file of manifest.files) {
        const target = path.join(staging, ...file.path.split("/"));
        await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
        const handle = await open(target, "wx", 0o600);
        try {
          const response = await store.request(
            "GET",
            `${store.config.prefix}/blobs/${file.sha256}`,
          );
          const digest = createHash("sha256");
          let size = 0;
          for await (const chunk of response.body) {
            size += chunk.length;
            if (size > file.size) throw new Error("CLOUD_INTEGRITY");
            digest.update(chunk);
            await handle.writeFile(chunk);
          }
          if (size !== file.size || digest.digest("hex") !== file.sha256)
            throw new Error("CLOUD_INTEGRITY");
          await handle.sync();
        } finally {
          await handle.close();
        }
      }
      // Restored folders keep the project's identity, so later backups continue its history.
      if (snapshot.projectId) await writeProjectId(staging, snapshot.projectId);
      await rename(staging, destination);
      return { directory: destination, fileCount: manifest.files.length };
    } catch (error) {
      await rm(staging, { recursive: true, force: true });
      throw error;
    }
  }
  async request(request) {
    switch (request.type) {
      case "status":
        return this.status(request.projectPath);
      case "save":
        return this.save(request.config, request.credentials);
      case "test":
        return this.test();
      case "backup":
        return this.backup(request.projectPath);
      case "list":
        return this.list();
      case "restore":
        return this.restore(request.key, request.destination);
      default:
        throw new Error("CLOUD_CONFIG");
    }
  }
}

if (process.argv[1]?.endsWith("cloud-backup.mjs")) {
  let database;
  try {
    let input = "";
    for await (const chunk of process.stdin) {
      input += chunk;
      if (input.length > 64 * 1024) throw new Error("CLOUD_SIZE_LIMIT");
    }
    database = new AppDatabase(process.argv[2]);
    const result = await new CloudBackup(database).request(JSON.parse(input));
    process.stdout.write(JSON.stringify(result));
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    process.stderr.write(/^CLOUD_[A-Z_]+(?::\d{3})?$/.test(message) ? message : "CLOUD_LOCAL");
    process.exitCode = 1;
  } finally {
    database?.close();
  }
}
