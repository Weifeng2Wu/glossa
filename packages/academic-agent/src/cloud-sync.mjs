import { createCipheriv, createDecipheriv, createHash, pbkdf2Sync, randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { AppDatabase } from "./storage.mjs";

const MAGIC = Buffer.from("GLSE");
const PBKDF2_ITERATIONS = 210_000;
const MAX_BLOB_BYTES = 128 * 1024 * 1024;
const MAX_PROJECT_FILES = 10_000;

const IGNORED_DIRS = new Set([
  ".git",
  ".glossa",
  ".venv",
  ".venv-fig",
  "node_modules",
  "target",
  "dist",
  "build",
  "out",
  "__pycache__",
]);

const SYNCABLE_KEYS = new Set([
  "editor-settings",
  "latex-settings",
  "glossa-translation-v1",
  "glossa-translation-profiles-v1",
  "glossa-library-sort-v1",
  "glossa-export-style-v1",
  "glossa-writing-checks-v1",
  "glossa-keyboard-shortcuts-v1",
  "glossa-locale",
  "theme",
  "glossa-agent-memory-global-v1",
  "glossa-discover-key-guide-seen-v1",
]);

const SYNCABLE_PREFIXES = [
  "glossa-agent-memory-project-v1:",
  "glossa-library-feeds-v1:",
  "glossa-library-searches-v1:",
];

export function isSyncableSettingKey(key) {
  return SYNCABLE_KEYS.has(key) || SYNCABLE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function deriveKey(passphrase, salt) {
  return pbkdf2Sync(passphrase, salt, PBKDF2_ITERATIONS, 32, "sha256");
}

/** Encrypts a UTF-8 string with AES-256-GCM using a PBKDF2-derived key. */
export function encryptText(plaintext, passphrase) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = deriveKey(passphrase, salt);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    alg: "A256GCM",
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ct: ct.toString("base64"),
  });
}

/** Decrypts a JSON AES-256-GCM envelope produced by `encryptText`. */
export function decryptText(envelopeStr, passphrase) {
  if (!passphrase) throw new Error("SYNC_PASSPHRASE_REQUIRED");
  let env;
  try {
    env = JSON.parse(envelopeStr);
  } catch {
    throw new Error("SYNC_DECRYPT_FAILED");
  }
  if (env?.v !== 1 || env.alg !== "A256GCM") throw new Error("SYNC_DECRYPT_FAILED");
  try {
    const key = deriveKey(passphrase, Buffer.from(env.salt, "base64"));
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(env.iv, "base64"));
    decipher.setAuthTag(Buffer.from(env.tag, "base64"));
    const pt = Buffer.concat([decipher.update(Buffer.from(env.ct, "base64")), decipher.final()]);
    return pt.toString("utf8");
  } catch {
    throw new Error("SYNC_DECRYPT_FAILED");
  }
}

/** Encrypts raw binary bytes into a compact `GLSE` binary AES-256-GCM envelope. */
export function encryptBytes(buffer, passphrase) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = deriveKey(passphrase, salt);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(buffer), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, Buffer.from([1]), salt, iv, tag, ct]);
}

/** Decrypts a `GLSE` binary AES-256-GCM envelope produced by `encryptBytes`. */
export function decryptBytes(buffer, passphrase) {
  if (!passphrase) throw new Error("SYNC_PASSPHRASE_REQUIRED");
  if (buffer.byteLength < 49 || !buffer.subarray(0, 4).equals(MAGIC) || buffer[4] !== 1) {
    throw new Error("SYNC_DECRYPT_FAILED");
  }
  try {
    const salt = buffer.subarray(5, 21);
    const iv = buffer.subarray(21, 33);
    const tag = buffer.subarray(33, 49);
    const ct = buffer.subarray(49);
    const key = deriveKey(passphrase, salt);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]);
  } catch {
    throw new Error("SYNC_DECRYPT_FAILED");
  }
}

function normalizeWorkerUrl(raw) {
  const trimmed = String(raw ?? "")
    .trim()
    .replace(/\/+$/, "");
  if (!trimmed) throw new Error("SYNC_CONFIG");
  const url = new URL(trimmed);
  const isLocal =
    url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !isLocal) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error("SYNC_CONFIG");
  }
  return url.toString().replace(/\/+$/, "");
}

async function apiJson(baseUrl, token, pathname, options = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    ...options,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body && typeof options.body === "string"
        ? { "Content-Type": "application/json" }
        : {}),
      ...(options.headers ?? {}),
    },
    signal: AbortSignal.timeout(45_000),
  });
  if (response.status === 401) throw new Error("SYNC_UNAUTHORIZED");
  if (response.status === 413) throw new Error("SYNC_QUOTA_EXCEEDED");
  if (!response.ok) throw new Error(`SYNC_HTTP_${response.status}`);
  return response.json();
}

function safeRelativePath(rel) {
  if (!rel || rel.length > 1024 || rel.includes("\\") || rel.startsWith("/")) return false;
  return rel
    .split("/")
    .every((part) => part && part !== "." && part !== ".." && !IGNORED_DIRS.has(part));
}

async function resolveProjectId(projectPath) {
  const metaDir = path.join(projectPath, ".glossa");
  const metaFile = path.join(metaDir, "project.json");
  try {
    const parsed = JSON.parse(await readFile(metaFile, "utf8"));
    if (typeof parsed?.id === "string" && /^[a-zA-Z0-9_-]{4,80}$/.test(parsed.id)) {
      return parsed.id;
    }
  } catch {}
  await mkdir(metaDir, { recursive: true });
  const id = `proj_${randomBytes(12).toString("hex")}`;
  await writeFile(metaFile, `${JSON.stringify({ id }, null, 2)}\n`, "utf8");
  return id;
}

async function scanProjectFiles(root, current = root, out = []) {
  const entries = await readdir(current, { withFileTypes: true });
  for (const entry of entries) {
    if (out.length >= MAX_PROJECT_FILES) break;
    if (entry.isSymbolicLink()) continue;
    const full = path.join(current, entry.name);
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      await scanProjectFiles(root, full, out);
    } else if (entry.isFile()) {
      const info = await stat(full);
      if (info.size > MAX_BLOB_BYTES) continue;
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (!safeRelativePath(rel)) continue;
      out.push({ path: rel, full, size: info.size, mtime: Math.floor(info.mtimeMs) });
    }
  }
  return out;
}

function emitProgress(stage, current, total, percent) {
  if (!process.stderr?.writable) return;
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  process.stderr.write(
    `SYNC_PROGRESS:${JSON.stringify({ stage, current, total, percent: clamped })}\n`,
  );
}

export async function runCloudSync(request, databaseFile) {
  const baseUrl = normalizeWorkerUrl(request.workerUrl);
  const token = typeof request.token === "string" ? request.token.trim() : "";
  const explicitPassphrase = typeof request.passphrase === "string" ? request.passphrase : "";
  // Automatically enable client-side E2EE using a key derived from the raw sync token
  // (the server only stores SHA-256(token), never the raw token).
  const passphrase =
    explicitPassphrase ||
    (token && request.disableE2ee !== true ? `glossa-auto-e2ee-v1:${token}` : "");
  const encrypted = Boolean(passphrase);

  if (request.type === "test") {
    const health = await apiJson(baseUrl, "", "/v1/health");
    const me = token ? await apiJson(baseUrl, token, "/v1/auth/me") : null;
    return { ok: true, health, me };
  }

  if (!token) throw new Error("SYNC_UNAUTHORIZED");

  const syncSettings = async () => {
    emitProgress("settings", 0, 1, 5);
    const db = new AppDatabase(databaseFile);
    try {
      const localSettings = db.settings();
      const now = Date.now();
      const localEntries = Object.entries(localSettings)
        .filter(([key]) => isSyncableSettingKey(key))
        .map(([key, value]) => ({
          key,
          value: encrypted ? encryptText(value, passphrase) : value,
          encrypted,
          updatedAt: now,
          deleted: false,
        }));

      let pushed = 0;
      if (localEntries.length) {
        const pushRes = await apiJson(baseUrl, token, "/v1/sync/kv", {
          method: "POST",
          body: JSON.stringify({ entries: localEntries }),
        });
        pushed = Array.isArray(pushRes.applied) ? pushRes.applied.length : 0;
      }

      const pullRes = await apiJson(baseUrl, token, "/v1/sync/kv?since=0");
      const remoteEntries = Array.isArray(pullRes.entries) ? pullRes.entries : [];
      let pulled = 0;
      const updates = [];
      for (const entry of remoteEntries) {
        if (!entry || typeof entry.key !== "string" || !isSyncableSettingKey(entry.key)) continue;
        if (entry.deleted) continue;
        if (typeof entry.value !== "string") continue;
        const plainValue = entry.encrypted ? decryptText(entry.value, passphrase) : entry.value;
        if (localSettings[entry.key] !== plainValue) {
          updates.push([entry.key, plainValue]);
          pulled += 1;
        }
      }
      if (updates.length) {
        db.transaction(() => {
          for (const [key, value] of updates) {
            db.set(key, value);
          }
        });
      }
      emitProgress(
        "settings",
        1,
        1,
        request.syncProject !== false && request.projectPath ? 15 : 95,
      );
      return { pushed, pulled, encrypted, serverTime: pullRes.serverTime ?? Date.now() };
    } finally {
      db.close();
    }
  };

  const syncProject = async () => {
    const projectPath = typeof request.projectPath === "string" ? request.projectPath : "";
    if (!projectPath) throw new Error("SYNC_PROJECT");
    const root = await realpath(projectPath);
    const projectId = await resolveProjectId(root);
    const projectName = path.basename(root);

    const localFiles = await scanProjectFiles(root);
    emitProgress("scan", localFiles.length, localFiles.length, 20);
    const remote = await apiJson(
      baseUrl,
      token,
      `/v1/sync/projects/${encodeURIComponent(projectId)}/manifest`,
    );
    const remoteMap = new Map(
      (Array.isArray(remote.files) ? remote.files : []).map((file) => [file.path, file]),
    );
    const localMap = new Map(localFiles.map((file) => [file.path, file]));

    // Prepare local blobs for upload when new or newer than remote.
    const toUpload = [];
    const mergedFiles = [];
    const totalLocal = localFiles.length;
    let hashedCount = 0;
    for (const file of localFiles) {
      hashedCount += 1;
      if (hashedCount === 1 || hashedCount === totalLocal || hashedCount % 5 === 0) {
        const pct = 20 + (totalLocal > 0 ? (hashedCount / totalLocal) * 25 : 25);
        emitProgress("prepare", hashedCount, totalLocal, pct);
      }
      const remoteEntry = remoteMap.get(file.path);
      if (remoteEntry && remoteEntry.mtime > file.mtime + 2000) {
        // Remote is strictly newer -> will download below.
        continue;
      }
      const raw = await readFile(file.full);
      const payload = encrypted ? encryptBytes(raw, passphrase) : raw;
      const hash = sha256Hex(payload);
      mergedFiles.push({
        path: file.path,
        hash,
        size: payload.byteLength,
        mtime: file.mtime,
        encrypted,
      });
      if (!remoteEntry || remoteEntry.hash !== hash) {
        toUpload.push({ hash, payload });
      }
    }

    let uploaded = 0;
    if (toUpload.length) {
      const diffRes = await apiJson(
        baseUrl,
        token,
        `/v1/sync/projects/${encodeURIComponent(projectId)}/diff`,
        {
          method: "POST",
          body: JSON.stringify({ hashes: toUpload.map((item) => item.hash) }),
        },
      );
      const needed = new Set(Array.isArray(diffRes.needed) ? diffRes.needed : []);
      const uploadList = toUpload.filter((item) => needed.has(item.hash));
      const totalUploads = uploadList.length;
      for (const item of uploadList) {
        await apiJson(baseUrl, token, `/v1/sync/blobs/${item.hash}`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Length": String(item.payload.byteLength),
          },
          body: item.payload,
        });
        uploaded += 1;
        const pct = 45 + (totalUploads > 0 ? (uploaded / totalUploads) * 40 : 40);
        emitProgress("upload", uploaded, totalUploads, pct);
      }
    }

    // Download remote files that are missing locally or strictly newer than local.
    let downloaded = 0;
    const downloadList = [...remoteMap.entries()].filter(([relPath, remoteEntry]) => {
      if (!safeRelativePath(relPath)) return false;
      const localEntry = localMap.get(relPath);
      return !(localEntry && remoteEntry.mtime <= localEntry.mtime + 2000);
    });
    const totalDownloads = downloadList.length;
    for (const [relPath, remoteEntry] of downloadList) {
      const response = await fetch(`${baseUrl}/v1/sync/blobs/${remoteEntry.hash}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) continue;
      const rawBytes = Buffer.from(await response.arrayBuffer());
      const content = remoteEntry.encrypted ? decryptBytes(rawBytes, passphrase) : rawBytes;
      const target = path.join(root, ...relPath.split("/"));
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content);
      mergedFiles.push(remoteEntry);
      downloaded += 1;
      const pct = 85 + (totalDownloads > 0 ? (downloaded / totalDownloads) * 10 : 10);
      emitProgress("download", downloaded, totalDownloads, pct);
    }

    emitProgress("commit", 0, 1, 96);
    const committed = await apiJson(
      baseUrl,
      token,
      `/v1/sync/projects/${encodeURIComponent(projectId)}/manifest`,
      {
        method: "POST",
        body: JSON.stringify({
          name: projectName,
          baseRevision: remote.revision ?? 0,
          encrypted,
          files: mergedFiles,
        }),
      },
    );

    emitProgress("done", 1, 1, 100);
    return {
      projectId,
      revision: committed.revision,
      uploaded,
      downloaded,
      totalFiles: mergedFiles.length,
      encrypted,
    };
  };

  if (request.type === "sync_settings") {
    return { ok: true, settings: await syncSettings() };
  }
  if (request.type === "sync_project") {
    return { ok: true, project: await syncProject() };
  }
  if (request.type === "sync_all") {
    const settings = request.syncSettings !== false ? await syncSettings() : null;
    const project =
      request.syncProject !== false && request.projectPath ? await syncProject() : null;
    return { ok: true, settings, project };
  }
  throw new Error("SYNC_CONFIG");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    let input = "";
    for await (const chunk of process.stdin) {
      input += chunk;
      if (Buffer.byteLength(input) > 1024 * 1024) throw new Error("SYNC_CONFIG");
    }
    const request = JSON.parse(input);
    const result = await runCloudSync(request, process.argv[2]);
    process.stdout.write(JSON.stringify(result));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(
      message.startsWith("SYNC_")
        ? message
        : `SYNC_FAILED: ${message.replace(/\s+/g, " ").slice(0, 140)}`,
    );
    process.exitCode = 1;
  }
}
