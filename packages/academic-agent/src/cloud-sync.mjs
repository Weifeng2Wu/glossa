import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  pbkdf2,
  pbkdf2Sync,
  randomBytes,
} from "node:crypto";
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { AppDatabase } from "./storage.mjs";

const pbkdf2Async = promisify(pbkdf2);

const MAGIC_V1 = Buffer.from("GLSE");
const MAGIC_V2 = Buffer.from("GLS2");
const PBKDF2_ITERATIONS = 210_000;
const MAX_BLOB_BYTES = 128 * 1024 * 1024;
const MAX_PROJECT_FILES = 10_000;
const KV_PUSH_BATCH = 200;
const DIFF_BATCH = 5000;
const TRANSFER_CONCURRENCY = 4;
const COMMIT_ATTEMPTS = 3;
const PROJECT_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
const HASH_RE = /^[a-f0-9]{64}$/;
const TEMP_FILE_RE = /\.glossa-sync-[0-9a-f]{8}\.tmp$/;

/** KV entry holding the account's encryption parameters (salt + key check), never a secret. */
export const E2EE_PARAMS_KEY = "glossa-sync-e2ee-v1";
const E2EE_CHECK_TEXT = "glossa-e2ee-check-v1";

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
  ".mypy_cache",
  ".pytest_cache",
  ".ruff_cache",
]);

const IGNORED_EXTENSIONS = new Set([
  // ML weights, checkpoints & large binary datasets
  ".pt",
  ".pth",
  ".ckpt",
  ".safetensors",
  ".onnx",
  ".gguf",
  ".h5",
  ".hdf5",
  ".parquet",
  ".npz",
  ".npy",
  ".pkl",
  ".pickle",
  ".arrow",
  ".feather",
  // Archives & disk images
  ".zip",
  ".tar",
  ".gz",
  ".tgz",
  ".bz2",
  ".xz",
  ".7z",
  ".rar",
  ".iso",
  ".dmg",
  // LaTeX build artifacts
  ".aux",
  ".bbl",
  ".blg",
  ".fls",
  ".fdb_latexmk",
  ".log",
  ".out",
  ".toc",
  ".lof",
  ".lot",
  ".nav",
  ".snm",
  ".vrb",
  ".xdv",
  ".dvi",
]);

const IGNORED_MULTI_EXTENSIONS = [".synctex.gz", ".tar.gz", ".tar.bz2", ".tar.xz"];
const DEFAULT_MAX_FILE_SIZE_MB = 50;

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

// ---------------------------------------------------------------------------
// Encryption
// ---------------------------------------------------------------------------

/**
 * Account-wide end-to-end encryption.
 *
 * One random salt per account lives on the server (`E2EE_PARAMS_KEY`), so every device that
 * knows the sync password derives the same key, whatever token it signs in with. The key is
 * derived once per sync run (PBKDF2-SHA256, 210k iterations) and split with HKDF into an
 * encryption key and a MAC key.
 *
 * Files use deterministic AES-256-GCM: the IV is an HMAC of the plaintext, so the same file
 * always encrypts to the same blob. That keeps content addressing working (unchanged files
 * are never uploaded again, identical files are stored once) at the cost of revealing which
 * encrypted files are equal. Settings use a random IV.
 */
export class SyncCrypto {
  constructor(masterKey) {
    this.encKey = Buffer.from(hkdfSync("sha256", masterKey, Buffer.alloc(0), "glossa-enc-v2", 32));
    this.macKey = Buffer.from(hkdfSync("sha256", masterKey, Buffer.alloc(0), "glossa-mac-v2", 32));
    /** Short public fingerprint used to invalidate local caches when the key changes. */
    this.fingerprint = createHmac("sha256", this.macKey)
      .update("fingerprint")
      .digest("hex")
      .slice(0, 16);
  }

  static async derive(passphrase, saltB64, iterations = PBKDF2_ITERATIONS) {
    const salt = Buffer.from(saltB64, "base64");
    if (salt.byteLength < 16 || !Number.isInteger(iterations) || iterations < 100_000) {
      throw new Error("SYNC_E2EE_PARAMS");
    }
    return new SyncCrypto(await pbkdf2Async(passphrase, salt, iterations, 32, "sha256"));
  }

  encryptText(plaintext) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.encKey, iv);
    const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    return JSON.stringify({
      v: 2,
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      ct: ct.toString("base64"),
    });
  }

  decryptText(envelope) {
    const env = typeof envelope === "string" ? JSON.parse(envelope) : envelope;
    if (env?.v !== 2) throw new Error("SYNC_DECRYPT_FAILED");
    try {
      const decipher = createDecipheriv("aes-256-gcm", this.encKey, Buffer.from(env.iv, "base64"));
      decipher.setAuthTag(Buffer.from(env.tag, "base64"));
      return Buffer.concat([
        decipher.update(Buffer.from(env.ct, "base64")),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      throw new Error("SYNC_DECRYPT_FAILED");
    }
  }

  /** A stable name for an entry that says nothing about it to anyone without the key. */
  nameFor(id) {
    return createHmac("sha256", this.macKey).update(`name:${id}`).digest("hex");
  }

  encryptFile(buffer) {
    const iv = createHmac("sha256", this.macKey).update(buffer).digest().subarray(0, 12);
    const cipher = createCipheriv("aes-256-gcm", this.encKey, iv);
    const ct = Buffer.concat([cipher.update(buffer), cipher.final()]);
    return Buffer.concat([MAGIC_V2, iv, cipher.getAuthTag(), ct]);
  }

  decryptFile(buffer) {
    if (buffer.byteLength < 32 || !buffer.subarray(0, 4).equals(MAGIC_V2)) {
      throw new Error("SYNC_DECRYPT_FAILED");
    }
    try {
      const decipher = createDecipheriv("aes-256-gcm", this.encKey, buffer.subarray(4, 16));
      decipher.setAuthTag(buffer.subarray(16, 32));
      return Buffer.concat([decipher.update(buffer.subarray(32)), decipher.final()]);
    } catch {
      throw new Error("SYNC_DECRYPT_FAILED");
    }
  }
}

/** Creates fresh account encryption parameters for a new sync password. */
export async function createE2eeParams(passphrase) {
  const salt = randomBytes(16).toString("base64");
  const crypto = await SyncCrypto.derive(passphrase, salt);
  return {
    params: {
      v: 2,
      kdf: "pbkdf2-sha256",
      iterations: PBKDF2_ITERATIONS,
      salt,
      check: crypto.encryptText(E2EE_CHECK_TEXT),
    },
    crypto,
  };
}

/** Derives the key from stored parameters and confirms the password is the right one. */
export async function openE2eeParams(params, passphrase) {
  if (params?.v !== 2 || typeof params.salt !== "string") throw new Error("SYNC_E2EE_PARAMS");
  const crypto = await SyncCrypto.derive(passphrase, params.salt, params.iterations);
  try {
    if (crypto.decryptText(params.check) === E2EE_CHECK_TEXT) return crypto;
  } catch {}
  throw new Error("SYNC_WRONG_PASSPHRASE");
}

// Version 1 formats: a fresh PBKDF2 salt per value. Still readable so data written by older
// clients (including the token-derived "automatic" key) migrates on the next sync.
const legacyKeys = new Map();
function legacyKey(passphrase, salt) {
  const id = `${salt.toString("hex")}:${sha256Hex(passphrase)}`;
  let key = legacyKeys.get(id);
  if (!key) {
    key = pbkdf2Sync(passphrase, salt, PBKDF2_ITERATIONS, 32, "sha256");
    legacyKeys.set(id, key);
  }
  return key;
}

/** Encrypts a UTF-8 string in the version 1 envelope (kept for compatibility tests). */
export function encryptText(plaintext, passphrase) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", legacyKey(passphrase, salt), iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return JSON.stringify({
    v: 1,
    alg: "A256GCM",
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ct: ct.toString("base64"),
  });
}

/** Decrypts a version 1 JSON envelope. */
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
    const key = legacyKey(passphrase, Buffer.from(env.salt, "base64"));
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(env.iv, "base64"));
    decipher.setAuthTag(Buffer.from(env.tag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(env.ct, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new Error("SYNC_DECRYPT_FAILED");
  }
}

/** Encrypts bytes in the version 1 `GLSE` envelope (kept for compatibility tests). */
export function encryptBytes(buffer, passphrase) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", legacyKey(passphrase, salt), iv);
  const ct = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return Buffer.concat([MAGIC_V1, Buffer.from([1]), salt, iv, cipher.getAuthTag(), ct]);
}

/** Decrypts a version 1 `GLSE` envelope. */
export function decryptBytes(buffer, passphrase) {
  if (!passphrase) throw new Error("SYNC_PASSPHRASE_REQUIRED");
  if (buffer.byteLength < 49 || !buffer.subarray(0, 4).equals(MAGIC_V1) || buffer[4] !== 1) {
    throw new Error("SYNC_DECRYPT_FAILED");
  }
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      legacyKey(passphrase, buffer.subarray(5, 21)),
      buffer.subarray(21, 33),
    );
    decipher.setAuthTag(buffer.subarray(33, 49));
    return Buffer.concat([decipher.update(buffer.subarray(49)), decipher.final()]);
  } catch {
    throw new Error("SYNC_DECRYPT_FAILED");
  }
}

/** Everything a sync run can decrypt with: the account key plus legacy passphrases. */
class Keyring {
  constructor(crypto, legacyPassphrases) {
    this.crypto = crypto;
    this.legacy = legacyPassphrases.filter(Boolean);
  }

  get encrypted() {
    return Boolean(this.crypto);
  }

  get mode() {
    return this.crypto ? `e2ee:${this.crypto.fingerprint}` : "plain";
  }

  /** Bytes stored on the server for a local file. */
  sealFile(buffer) {
    return this.crypto ? this.crypto.encryptFile(buffer) : buffer;
  }

  /** Returns the plaintext, or null when no key on this device can open it. */
  openFile(buffer, encrypted) {
    if (!encrypted) return buffer;
    try {
      if (buffer.subarray(0, 4).equals(MAGIC_V2))
        return this.crypto ? this.crypto.decryptFile(buffer) : null;
      for (const passphrase of this.legacy) {
        try {
          return decryptBytes(buffer, passphrase);
        } catch {}
      }
    } catch {}
    return null;
  }

  sealText(value) {
    return this.crypto ? this.crypto.encryptText(value) : value;
  }

  openText(value, encrypted) {
    if (!encrypted) return value;
    let env;
    try {
      env = JSON.parse(value);
    } catch {
      return null;
    }
    try {
      if (env?.v === 2) return this.crypto ? this.crypto.decryptText(env) : null;
      for (const passphrase of this.legacy) {
        try {
          return decryptText(value, passphrase);
        } catch {}
      }
    } catch {}
    return null;
  }
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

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

class Api {
  constructor(baseUrl, token) {
    this.baseUrl = baseUrl;
    this.token = token;
  }

  async request(pathname, options = {}, { allow = [] } = {}) {
    let response;
    try {
      response = await fetch(`${this.baseUrl}${pathname}`, {
        ...options,
        headers: {
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          ...(typeof options.body === "string" ? { "Content-Type": "application/json" } : {}),
          ...(options.headers ?? {}),
        },
        signal: AbortSignal.timeout(options.timeout ?? 60_000),
      });
    } catch {
      throw new Error("SYNC_NETWORK");
    }
    if (allow.includes(response.status)) return response;
    if (response.status === 401) throw new Error("SYNC_UNAUTHORIZED");
    if (response.status === 413) throw new Error("SYNC_QUOTA_EXCEEDED");
    if (!response.ok) throw new Error(`SYNC_HTTP_${response.status}`);
    return response;
  }

  async json(pathname, options, opts) {
    const response = await this.request(pathname, options, opts);
    return { status: response.status, body: await response.json() };
  }
}

// ---------------------------------------------------------------------------
// Local sync state (per machine, kept in the app database)
// ---------------------------------------------------------------------------

function readRecord(db, namespace, key) {
  const row = db.db
    .prepare("SELECT value FROM app_records WHERE namespace = ? AND key = ?")
    .get(namespace, key);
  if (!row) return null;
  try {
    return JSON.parse(row.value);
  } catch {
    return null;
  }
}

function writeRecord(db, namespace, key, value) {
  db.db
    .prepare(
      "INSERT INTO app_records (namespace, key, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(namespace, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    )
    .run(namespace, key, JSON.stringify(value), Date.now());
}

// ---------------------------------------------------------------------------
// KV pull and encryption setup
// ---------------------------------------------------------------------------

/**
 * Pulls the account's whole KV set: a few dozen small entries. Pulling only what changed since
 * the last sync would miss entries an older app version skipped because it did not know them,
 * and could not tell that the cloud data was cleared, which makes the server count from 1 again.
 */
async function pullKv(api) {
  const changes = new Map();
  let next = 0;
  for (let page = 0; page < 1000; page += 1) {
    const { body } = await api.json(`/v1/sync/kv?since=${next}`);
    for (const entry of Array.isArray(body.entries) ? body.entries : []) {
      if (entry && typeof entry.key === "string") changes.set(entry.key, entry);
    }
    // Servers older than the `seq` cursor send everything at once and do not report `hasMore`.
    if (body.hasMore !== true) break;
    next = Number(body.cursor) || next;
  }
  return changes;
}

function parseParams(entry) {
  if (!entry || entry.deleted || typeof entry.value !== "string") return null;
  try {
    return JSON.parse(entry.value);
  } catch {
    return null;
  }
}

async function resolveKeyring({ api, state, changes, passphrase, legacy }) {
  const remote = changes.has(E2EE_PARAMS_KEY) ? parseParams(changes.get(E2EE_PARAMS_KEY)) : null;
  if (remote) state.e2ee = remote;
  // An account known to be encrypted never falls back to plain uploads.
  if (state.e2ee && !passphrase) throw new Error("SYNC_PASSPHRASE_REQUIRED");
  if (remote) return new Keyring(await openE2eeParams(remote, passphrase), legacy);
  if (!passphrase) return new Keyring(null, legacy);

  // First device with a password, or the cloud data was cleared: publish the parameters, then
  // read back which ones won in case another device did the same at the same moment. Known
  // parameters are published again, so project files already in the cloud stay readable.
  let own = null;
  if (state.e2ee) {
    try {
      own = { params: state.e2ee, crypto: await openE2eeParams(state.e2ee, passphrase) };
    } catch {} // The password was changed after clearing the cloud: start afresh.
  }
  own ??= await createE2eeParams(passphrase);
  await api.json("/v1/sync/kv", {
    method: "POST",
    body: JSON.stringify({
      entries: [
        {
          key: E2EE_PARAMS_KEY,
          value: JSON.stringify(own.params),
          encrypted: false,
          updatedAt: Date.now(),
        },
      ],
    }),
  });
  const winner = parseParams((await pullKv(api)).get(E2EE_PARAMS_KEY)) ?? own.params;
  state.e2ee = winner;
  const crypto =
    winner.salt === own.params.salt ? own.crypto : await openE2eeParams(winner, passphrase);
  return new Keyring(crypto, legacy);
}

// ---------------------------------------------------------------------------
// Three-way merge of KV entries against the state of the last successful sync
// ---------------------------------------------------------------------------

const textHash = (value) => sha256Hex(Buffer.from(value, "utf8"));

/** Settings that are lists of the user's own entries, and the field that identifies an entry. */
function listIdentity(key) {
  if (key === "glossa-agent-memory-global-v1") return "id";
  if (key.startsWith("glossa-agent-memory-project-v1:")) return "id";
  if (key.startsWith("glossa-library-feeds-v1:")) return "id";
  if (key.startsWith("glossa-library-searches-v1:")) return "name";
  return null;
}

/**
 * On a device's first sync there is no common base, so timestamps only say which device was
 * started last. Preferences then follow the cloud; lists keep the entries of both sides.
 */
function firstSyncValue(key, localValue, remoteValue) {
  const field = listIdentity(key);
  if (!field) return remoteValue;
  try {
    const [mine, theirs] = [JSON.parse(localValue), JSON.parse(remoteValue)];
    if (!Array.isArray(mine) || !Array.isArray(theirs)) return remoteValue;
    const known = new Set(theirs.map((item) => item?.[field]));
    const extra = mine.filter((item) => item?.[field] && !known.has(item[field]));
    return extra.length ? JSON.stringify([...theirs, ...extra]) : remoteValue;
  } catch {
    return remoteValue;
  }
}

/**
 * Merges `local` and `remote` (id -> { value, updatedAt }, a null value meaning deleted).
 * `base` maps ids to the hash both sides had after the last sync. `wire` translates between
 * ids and server entries, `unbased` decides entries that exist on both sides but were never
 * synced here (undefined: the newer one wins), and `apply` writes a value on this device.
 */
async function mergeEntries({
  api,
  db,
  base,
  local,
  remote,
  unreadable,
  wire,
  unbased,
  apply,
  sealed = false,
  now = Date.now(),
}) {
  const nextBase = { ...base };
  const applies = [];
  const pushes = [];
  let skipped = unreadable.size;

  for (const id of new Set([...local.keys(), ...remote.keys(), ...Object.keys(base)])) {
    const l = local.get(id);
    const r = remote.get(id);
    // The server keeps deleted entries as markers: one that is gone was cleared from the cloud,
    // which must not read as a deletion. This device then uploads its own value again.
    const b = r || unreadable.has(wire.name(id)) ? (base[id]?.hash ?? null) : null;
    const lHash = l ? textHash(l.value) : null;
    const rHash = r ? (r.value === null ? null : textHash(r.value)) : b;
    const localChanged = lHash !== b;
    const remoteChanged = r !== undefined && rHash !== b;

    if (lHash === rHash) {
      if (lHash === null) delete nextBase[id];
      else nextBase[id] = { hash: lHash };
      // Uploaded before the account had a password: replace the readable copy.
      if (l && r && sealed && !r.encrypted) {
        pushes.push({ id, value: l.value, updatedAt: Math.max(now, r.updatedAt + 1) });
      }
      continue;
    }
    if (b === null && l && r && r.value !== null) {
      const value = unbased(id, l.value, r.value);
      if (value !== undefined) {
        const hash = textHash(value);
        if (hash !== lHash) applies.push({ id, value, updatedAt: r.updatedAt });
        if (hash !== rHash) {
          pushes.push({ id, value, updatedAt: Math.max(now, r.updatedAt + 1) });
        }
        continue;
      }
    }
    const localWins =
      localChanged && (!remoteChanged || (l?.updatedAt ?? now) >= (r?.updatedAt ?? 0));
    if (localWins) {
      const updatedAt = l ? l.updatedAt : now;
      pushes.push({
        id,
        value: l?.value ?? null,
        // Only this device changed it, so a slow clock must not make the server refuse it.
        updatedAt: r && !remoteChanged ? Math.max(updatedAt, r.updatedAt + 1) : updatedAt,
      });
    } else if (remoteChanged) {
      applies.push({ id, value: r.value, updatedAt: r.updatedAt });
    }
  }

  // Push local changes; the server answers with any entry it holds a newer write for.
  let pushed = 0;
  for (let start = 0; start < pushes.length; start += KV_PUSH_BATCH) {
    const batch = pushes.slice(start, start + KV_PUSH_BATCH);
    const { body } = await api.json("/v1/sync/kv", {
      method: "POST",
      body: JSON.stringify({
        entries: batch.map((item) => ({
          key: wire.name(item.id),
          ...wire.write(item.id, item.value),
          updatedAt: Math.max(1, Math.floor(item.updatedAt)),
        })),
      }),
    });
    const applied = new Set(Array.isArray(body.applied) ? body.applied : []);
    for (const item of batch) {
      if (!applied.has(wire.name(item.id))) continue;
      pushed += 1;
      if (item.value === null) delete nextBase[item.id];
      else nextBase[item.id] = { hash: textHash(item.value) };
    }
    for (const conflict of Array.isArray(body.conflicts) ? body.conflicts : []) {
      const entry = wire.read(conflict);
      if (entry) applies.push({ ...entry, updatedAt: conflict.updatedAt });
      else skipped += 1;
    }
  }

  let pulled = 0;
  if (applies.length) {
    db.transaction(() => {
      for (const { id, value, updatedAt } of applies) {
        try {
          apply(id, value, updatedAt);
          if (value === null) delete nextBase[id];
          else nextBase[id] = { hash: textHash(value) };
          pulled += 1;
        } catch {
          skipped += 1; // A value this version cannot store; keep the old one.
        }
      }
    });
  }
  return { base: nextBase, pushed, pulled, skipped };
}

/** Sorts server entries into readable ones by id and the names of those no key here opens. */
function readRemote(changes, accepts, wire) {
  const remote = new Map();
  const unreadable = new Set();
  for (const [name, entry] of changes) {
    if (!accepts(name)) continue;
    const read = wire.read(entry);
    if (!read) unreadable.add(name);
    else {
      remote.set(read.id, {
        value: read.value,
        updatedAt: entry.updatedAt,
        encrypted: entry.encrypted === true,
      });
    }
  }
  return { remote, unreadable };
}

async function syncSettings({ api, db, keyring, state, changes }) {
  const local = new Map(
    db.db
      .prepare("SELECT key, value, updated_at FROM settings")
      .all()
      .filter((row) => isSyncableSettingKey(row.key))
      .map((row) => [
        row.key,
        { value: row.value, updatedAt: Number(row.updated_at) || Date.now() },
      ]),
  );
  const wire = {
    name: (key) => key,
    write: (_key, value) => ({
      value: value === null ? null : keyring.sealText(value),
      encrypted: value !== null && keyring.encrypted,
      deleted: value === null,
    }),
    read: (entry) => {
      if (entry.deleted) return { id: entry.key, value: null };
      const value =
        typeof entry.value === "string" ? keyring.openText(entry.value, entry.encrypted) : null;
      return value === null ? null : { id: entry.key, value };
    },
  };
  const base = state.settings ?? {};
  const firstSync = Object.keys(base).length === 0;
  const { base: nextBase, ...result } = await mergeEntries({
    api,
    db,
    base,
    local,
    ...readRemote(changes, isSyncableSettingKey, wire),
    wire,
    unbased: (key, mine, theirs) => (firstSync ? firstSyncValue(key, mine, theirs) : undefined),
    apply: (key, value) => db.set(key, value),
    sealed: keyring.encrypted,
  });
  state.settings = nextBase;
  return result;
}

// ---------------------------------------------------------------------------
// API keys and the services they belong to: only ever uploaded end-to-end encrypted
// ---------------------------------------------------------------------------

const SECRET_PREFIX = "glossa-secret-v1:";
const OFFICIAL_SYNC_URL = "https://sync.wik.im";
const AGENT_CONFIG_PREFIX = "glossa-agent-config-v1:";
const AGENT_SERVICE = "service:agent";
/** Settings that say which service a key is for. Their custom headers can hold secrets too. */
const SERVICE_SETTINGS = new Map([
  ["service:layout-parser", "glossa-layout-parser-v1"],
  ["service:embedding", "glossa-embedding-v1"],
]);

/** The credential store's account name; must match `credential_account` in agent_credentials.rs. */
export function credentialAccount(provider, endpoint) {
  return textHash(JSON.stringify(["", provider, endpoint]));
}

/** The sync tokens and passwords of every sync server known here. They stay on this device. */
function syncCredentialAccounts(db, baseUrl) {
  const urls = new Set([baseUrl, OFFICIAL_SYNC_URL]);
  const add = (read) => {
    try {
      urls.add(normalizeWorkerUrl(read()));
    } catch {}
  };
  for (const row of db.db
    .prepare("SELECT key FROM app_records WHERE namespace = 'cloud-sync'")
    .all()) {
    add(() => JSON.parse(row.key)[0]);
  }
  const config = db.db
    .prepare("SELECT value FROM settings WHERE key = 'glossa-cloud-sync-v1'")
    .get();
  if (config) add(() => JSON.parse(config.value).workerUrl);
  return new Set(
    [...urls].flatMap((url) => [
      credentialAccount("cloud-sync-token", url),
      credentialAccount("cloud-sync-passphrase", url),
    ]),
  );
}

/**
 * The model service part of an agent configuration, in a fixed field order. Permissions and
 * skills are left out: they are decisions about one project on one device.
 */
function agentConnection(config) {
  const pick = (source, fields) =>
    Object.fromEntries(
      fields.filter((field) => typeof source[field] === "string").map((f) => [f, source[f]]),
    );
  const nested = (name, fields) =>
    config[name] && typeof config[name] === "object" ? { [name]: pick(config[name], fields) } : {};
  return {
    ...pick(config, ["provider", "protocol", "baseUrl", "model", "customHeaders"]),
    ...nested("imageGeneration", ["baseUrl", "model", "customHeaders"]),
    ...nested("webSearch", ["baseUrl", "customHeaders"]),
  };
}

function agentConfigs(db) {
  return db.db
    .prepare("SELECT key, value, updated_at FROM settings ORDER BY updated_at DESC, key")
    .all()
    .filter((row) => row.key.startsWith(AGENT_CONFIG_PREFIX))
    .flatMap((row) => {
      try {
        const config = JSON.parse(row.value);
        return config && typeof config === "object"
          ? [{ key: row.key, config, updatedAt: Number(row.updated_at) || Date.now() }]
          : [];
      } catch {
        return [];
      }
    });
}

const isConfigured = (config) => typeof config.model === "string" && config.model.trim() !== "";

/**
 * Agent settings are stored per project folder, and folders differ between devices. A received
 * service becomes the default for new projects and fills in projects without a model; a project
 * the user already set up keeps its own.
 */
function applyAgentConnection(db, value) {
  const connection = agentConnection(JSON.parse(value));
  if (!isConfigured(connection) || !connection.provider) throw new Error("SYNC_CONFIG");
  const rows = agentConfigs(db);
  if (!rows.some((row) => row.key === AGENT_CONFIG_PREFIX)) {
    rows.push({ key: AGENT_CONFIG_PREFIX, config: { skillIds: [], permissionMode: "ask" } });
  }
  for (const { key, config } of rows) {
    if (key !== AGENT_CONFIG_PREFIX && isConfigured(config)) continue;
    const { customHeaders: _headers, ...rest } = config;
    db.set(key, JSON.stringify({ ...rest, ...connection }));
  }
}

function localSecrets(db, excluded) {
  const local = new Map();
  for (const row of db.db.prepare("SELECT account, value, updated_at FROM api_credentials").all()) {
    if (excluded.has(row.account)) continue;
    local.set(`credential:${row.account}`, {
      value: row.value,
      updatedAt: Number(row.updated_at) || Date.now(),
    });
  }
  const agent = agentConfigs(db).find((row) => isConfigured(row.config));
  if (agent) {
    local.set(AGENT_SERVICE, {
      value: JSON.stringify(agentConnection(agent.config)),
      updatedAt: agent.updatedAt,
    });
  }
  const setting = db.db.prepare("SELECT value, updated_at FROM settings WHERE key = ?");
  for (const [id, key] of SERVICE_SETTINGS) {
    const row = setting.get(key);
    if (row) local.set(id, { value: row.value, updatedAt: Number(row.updated_at) || Date.now() });
  }
  return local;
}

async function syncSecrets({ api, db, keyring, state, changes, baseUrl }) {
  const { crypto } = keyring;
  if (!crypto) return { pushed: 0, pulled: 0, skipped: 0, passwordRequired: true };
  const excluded = syncCredentialAccounts(db, baseUrl);
  const allowed = (id) => {
    if (id === AGENT_SERVICE || SERVICE_SETTINGS.has(id)) return true;
    const account = /^credential:([a-f0-9]{64})$/.exec(id)?.[1];
    return account !== undefined && !excluded.has(account);
  };
  const names = new Map();
  const wire = {
    // A keyed hash, so the server cannot tell which services are in use.
    name: (id) => {
      let name = names.get(id);
      if (!name) {
        name = `${SECRET_PREFIX}${crypto.nameFor(id)}`;
        names.set(id, name);
      }
      return name;
    },
    // Deletions are encrypted like values: the server can neither read nor forge one.
    write: (id, value) => ({
      value: crypto.encryptText(JSON.stringify({ id, value })),
      encrypted: true,
      deleted: false,
    }),
    read: (entry) => {
      if (entry.deleted || entry.encrypted !== true || typeof entry.value !== "string") return null;
      try {
        const { id, value } = JSON.parse(crypto.decryptText(entry.value));
        // The id inside ties the value to its entry, so a key cannot be passed off as another.
        if (typeof id !== "string" || !allowed(id) || wire.name(id) !== entry.key) return null;
        return value === null || typeof value === "string" ? { id, value } : null;
      } catch {
        return null;
      }
    },
  };

  const local = localSecrets(db, excluded);
  const base = { ...(state.secrets ?? {}) };
  // Only keys can be deleted. A service that is not set up here is received again.
  for (const id of Object.keys(base)) {
    if (!allowed(id) || (!id.startsWith("credential:") && !local.has(id))) delete base[id];
  }
  const { base: nextBase, ...result } = await mergeEntries({
    api,
    db,
    base,
    local,
    ...readRemote(changes, (name) => name.startsWith(SECRET_PREFIX), wire),
    wire,
    // A key's time is when the user entered it, so the newer key wins. Service settings are
    // saved again whenever a project opens, so their time says nothing: follow the cloud.
    unbased: (id, _mine, theirs) => (id.startsWith("credential:") ? undefined : theirs),
    apply: (id, value, updatedAt) => {
      if (id === AGENT_SERVICE) {
        if (value !== null) applyAgentConnection(db, value);
      } else if (SERVICE_SETTINGS.has(id)) {
        if (value !== null) db.set(SERVICE_SETTINGS.get(id), value);
      } else {
        const account = id.slice("credential:".length);
        if (value === null) {
          db.db.prepare("DELETE FROM api_credentials WHERE account = ?").run(account);
          return;
        }
        if (!value.trim() || value.length > 16_384) throw new Error("SYNC_CONFIG");
        db.db
          .prepare(
            "INSERT INTO api_credentials VALUES (?, ?, ?) ON CONFLICT(account) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
          )
          .run(account, value, Math.floor(Number(updatedAt)) || Date.now());
      }
    },
  });
  state.secrets = nextBase;
  return result;
}

// ---------------------------------------------------------------------------
// Project files
// ---------------------------------------------------------------------------

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** Whether a manifest path can be written safely inside the project on this platform. */
export function safeRelativePath(rel, platform = process.platform) {
  if (
    typeof rel !== "string" ||
    !rel ||
    rel.length > 1024 ||
    rel.includes("\\") ||
    rel.startsWith("/")
  ) {
    return false;
  }
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point.
  if (/[\u0000-\u001f]/.test(rel)) return false;
  return rel.split("/").every((part) => {
    if (!part || part === "." || part === ".." || IGNORED_DIRS.has(part)) return false;
    if (platform === "win32") {
      if (/[<>:"|?*]/.test(part) || /[. ]$/.test(part) || WINDOWS_RESERVED.test(part)) return false;
    }
    return true;
  });
}

async function readProjectId(root) {
  try {
    const parsed = JSON.parse(await readFile(path.join(root, ".glossa", "project.json"), "utf8"));
    if (typeof parsed?.id === "string" && PROJECT_ID_RE.test(parsed.id)) return parsed.id;
  } catch {}
  return null;
}

async function writeProjectId(root, id) {
  await mkdir(path.join(root, ".glossa"), { recursive: true });
  const file = path.join(root, ".glossa", "project.json");
  let existing = {};
  try {
    existing = JSON.parse(await readFile(file, "utf8")) ?? {};
  } catch {}
  await writeFile(file, `${JSON.stringify({ ...existing, id }, null, 2)}\n`, "utf8");
}

/**
 * The project's ID lives in `.glossa/project.json`. A folder without one (a fresh clone on a
 * second machine) joins the cloud project of the same name when there is exactly one.
 */
async function resolveProjectId(api, root, name) {
  const existing = await readProjectId(root);
  if (existing) return { projectId: existing, adopted: false, created: false };
  const matches = (await listProjects(api)).filter((p) => p.name === name);
  const projectId =
    matches.length === 1 ? matches[0].projectId : `proj_${randomBytes(12).toString("hex")}`;
  await writeProjectId(root, projectId);
  return { projectId, adopted: matches.length === 1, created: matches.length !== 1 };
}

async function listProjects(api) {
  const { body } = await api.json("/v1/sync/projects");
  return (Array.isArray(body.projects) ? body.projects : []).filter(
    (p) => typeof p?.name === "string" && PROJECT_ID_RE.test(p.projectId ?? ""),
  );
}

/** One spelling per folder: Rust passes `\\?\` paths and Windows ignores case. */
function folderKey(root) {
  if (process.platform !== "win32") return root;
  return root
    .replace(/^\\\\\?\\UNC\\/i, "\\\\")
    .replace(/^\\\\\?\\/, "")
    .toLowerCase();
}

/**
 * The state of the last sync describes one folder, so it is kept per folder: used for another
 * copy of the project, it would read files missing there as deletions. A folder without state
 * merges with the cloud and loses nothing. Older versions saved one state per project.
 */
function readProjectState(db, scope, root) {
  return (
    readRecord(db, "cloud-sync-project", JSON.stringify([...scope, folderKey(root)])) ??
    readRecord(db, "cloud-sync-project", JSON.stringify(scope))
  );
}

/** A folder name for a cloud project that is valid on every platform. */
export function projectFolderName(name) {
  const cleaned = name
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is removed.
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/^[. ]+|[. ]+$/g, "")
    .slice(0, 120)
    .trimEnd();
  if (!cleaned) return "project";
  return WINDOWS_RESERVED.test(cleaned) ? `_${cleaned}` : cleaned;
}

function parseGlossaIgnore(text) {
  const rules = [];
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const dirOnly = line.endsWith("/");
    const pattern = (dirOnly ? line.slice(0, -1) : line).replace(/^\/+/, "");
    if (!pattern) continue;
    rules.push({ pattern, dirOnly });
  }
  return rules;
}

async function readGlossaIgnore(root) {
  try {
    return parseGlossaIgnore(await readFile(path.join(root, ".glossaignore"), "utf8"));
  } catch {
    return [];
  }
}

function matchesIgnoreRule(rel, isDir, rule) {
  if (rule.dirOnly && !isDir) {
    return rel.startsWith(`${rule.pattern}/`) || rel.includes(`/${rule.pattern}/`);
  }
  const p = rule.pattern;
  const base = path.posix.basename(rel);
  if (p.startsWith("*.")) {
    return base.toLowerCase().endsWith(p.slice(1).toLowerCase());
  }
  if (!p.includes("/")) {
    return base === p || rel.split("/").includes(p);
  }
  return rel === p || rel.startsWith(`${p}/`);
}

export function shouldIgnoreProjectFile(rel, { includePdfs = true, ignoreRules = [] } = {}) {
  const lower = rel.toLowerCase();
  if (!includePdfs && lower.endsWith(".pdf")) return true;
  if (IGNORED_MULTI_EXTENSIONS.some((ext) => lower.endsWith(ext))) return true;
  const ext = path.posix.extname(lower);
  if (ext && IGNORED_EXTENSIONS.has(ext)) return true;
  if (ignoreRules.some((rule) => matchesIgnoreRule(rel, false, rule))) return true;
  return false;
}

async function scanProjectFiles(
  root,
  { includePdfs = true, maxFileSizeBytes = MAX_BLOB_BYTES - 64 } = {},
) {
  const files = [];
  const skipped = new Set();
  const ignoreRules = await readGlossaIgnore(root);
  const hardLimit = Math.min(MAX_BLOB_BYTES - 64, maxFileSizeBytes);
  const walk = async (current) => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(current, entry.name);
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        if (ignoreRules.some((rule) => matchesIgnoreRule(rel, true, rule))) continue;
        await walk(full);
        continue;
      }
      if (!entry.isFile() || TEMP_FILE_RE.test(entry.name)) continue;
      if (!safeRelativePath(rel)) continue;
      if (shouldIgnoreProjectFile(rel, { includePdfs, ignoreRules })) {
        skipped.add(rel); // Excluded by rule, but exists locally: never treat it as deleted.
        continue;
      }
      const info = await lstat(full);
      if (info.size > hardLimit) {
        skipped.add(rel); // Too large to sync, but it exists: never treat it as deleted.
        continue;
      }
      if (files.length >= MAX_PROJECT_FILES) throw new Error("SYNC_TOO_MANY_FILES");
      files.push({ path: rel, full, size: info.size, mtime: Math.floor(info.mtimeMs) });
    }
  };
  await walk(root);
  return { files, skipped };
}

async function inProject(root, target) {
  const parent = await realpath(path.dirname(target));
  return parent === root || parent.startsWith(root + path.sep);
}

async function writeAtomic(root, rel, content) {
  const target = path.join(root, ...rel.split("/"));
  await mkdir(path.dirname(target), { recursive: true });
  if (!(await inProject(root, target))) throw new Error("SYNC_UNSAFE_PATH");
  const tmp = `${target}.glossa-sync-${randomBytes(4).toString("hex")}.tmp`;
  await writeFile(tmp, content);
  try {
    await rename(tmp, target);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
}

/** Removed-by-another-device files go to `.glossa/sync-trash/` rather than away for good. */
async function moveToTrash(root, rel, stamp) {
  const source = path.join(root, ...rel.split("/"));
  if (!(await inProject(root, source))) return;
  const target = path.join(root, ".glossa", "sync-trash", stamp, ...rel.split("/"));
  await mkdir(path.dirname(target), { recursive: true });
  await rename(source, target);
}

function conflictPath(rel, taken, date = new Date()) {
  const dot = rel.lastIndexOf(".");
  const slash = rel.lastIndexOf("/");
  const hasExt = dot > slash + 1;
  const stem = hasExt ? rel.slice(0, dot) : rel;
  const ext = hasExt ? rel.slice(dot) : "";
  const day = date.toISOString().slice(0, 10);
  for (let n = 1; ; n += 1) {
    const candidate = `${stem} (cloud conflict ${day}${n > 1 ? ` ${n}` : ""})${ext}`;
    if (!taken.has(candidate)) return candidate;
  }
}

async function pool(items, worker, concurrency = TRANSFER_CONCURRENCY) {
  let index = 0;
  const run = async () => {
    while (index < items.length) {
      const item = items[index];
      index += 1;
      await worker(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, run));
}

function validRemoteEntry(file) {
  return (
    file &&
    typeof file.path === "string" &&
    typeof file.hash === "string" &&
    HASH_RE.test(file.hash) &&
    typeof file.size === "number"
  );
}

async function syncProjectOnce({
  api,
  db,
  keyring,
  root,
  projectId,
  scope,
  fresh,
  pullOnly = false,
  emit,
  includePdfs = true,
  maxFileSizeBytes = MAX_BLOB_BYTES - 64,
}) {
  // A folder that just received its ID has never been synced, whatever an earlier folder did.
  const saved = (fresh ? null : readProjectState(db, scope, root)) ?? {};
  const base = saved.files ?? {};
  // Cache of "this file, at this size and mtime, seals to this hash" for the current key.
  const cache = saved.cacheMode === keyring.mode ? (saved.cache ?? {}) : {};
  const nextCache = {};

  const { files: localFiles, skipped } = await scanProjectFiles(root, {
    includePdfs,
    maxFileSizeBytes,
  });
  emit("scan", localFiles.length, localFiles.length, 20);

  const { body: remote } = await api.json(
    `/v1/sync/projects/${encodeURIComponent(projectId)}/manifest`,
  );
  const remoteFiles = new Map();
  const carried = []; // Remote entries this device cannot represent or excludes: kept untouched.
  for (const file of Array.isArray(remote.files) ? remote.files : []) {
    if (!validRemoteEntry(file)) continue;
    if (
      !safeRelativePath(file.path) ||
      skipped.has(file.path) ||
      shouldIgnoreProjectFile(file.path, { includePdfs })
    ) {
      carried.push(file);
    } else {
      remoteFiles.set(file.path, file);
    }
  }

  // Hash local files, reusing the cache for files whose size and mtime did not change.
  const local = new Map();
  let done = 0;
  for (const file of localFiles) {
    const cached = cache[file.path];
    let hash;
    let size;
    if (cached && cached.size === file.size && cached.mtime === file.mtime) {
      ({ hash, sealedSize: size } = cached);
    } else {
      const sealed = keyring.sealFile(await readFile(file.full));
      hash = sha256Hex(sealed);
      size = sealed.byteLength;
    }
    nextCache[file.path] = { size: file.size, mtime: file.mtime, hash, sealedSize: size };
    local.set(file.path, {
      path: file.path,
      hash,
      size,
      mtime: file.mtime,
      encrypted: keyring.encrypted,
      full: file.full,
    });
    done += 1;
    if (done === localFiles.length || done % 10 === 0)
      emit("prepare", done, localFiles.length, 20 + (done / localFiles.length) * 25);
  }

  const merged = new Map();
  const nextBase = {};
  const uploads = new Map(); // path -> local entry
  const downloads = []; // { path, entry, target }
  const trash = [];
  const conflicts = [];
  const taken = new Set([...local.keys(), ...remoteFiles.keys(), ...carried.map((f) => f.path)]);

  const keepLocal = (p, l) => {
    merged.set(p, l);
    nextBase[p] = l.hash;
  };
  const keepRemote = (p, r) => {
    merged.set(p, r);
    nextBase[p] = r.hash;
  };

  for (const p of new Set([...local.keys(), ...remoteFiles.keys(), ...Object.keys(base)])) {
    const l = local.get(p);
    const r = remoteFiles.get(p);
    const b = base[p] ?? null;
    const lh = l?.hash ?? null;
    const rh = r?.hash ?? null;

    if (lh === rh) {
      if (l) keepLocal(p, { ...r, ...l });
    } else if (rh === b) {
      // Only this device changed the file (or deleted it).
      if (l) {
        keepLocal(p, l);
        uploads.set(p, l);
      }
    } else if (lh === b) {
      // Only the cloud changed it.
      if (r) downloads.push({ path: p, entry: r, mode: "replace" });
      else trash.push(p);
    } else if (!l) {
      downloads.push({ path: p, entry: r, mode: "replace" });
    } else if (!r) {
      keepLocal(p, l);
      uploads.set(p, l);
    } else {
      // Both sides changed: keep this device's file at its path; the cloud version is
      // saved beside it unless the contents turn out to be identical.
      keepLocal(p, l);
      uploads.set(p, l);
      downloads.push({ path: p, entry: r, mode: "conflict", local: l });
    }
  }

  // Upload what the server does not have yet.
  const uploadList = [...uploads.values()];
  const needed = new Set();
  for (let start = 0; start < uploadList.length; start += DIFF_BATCH) {
    const hashes = uploadList.slice(start, start + DIFF_BATCH).map((f) => f.hash);
    const { body } = await api.json(`/v1/sync/projects/${encodeURIComponent(projectId)}/diff`, {
      method: "POST",
      body: JSON.stringify({ hashes }),
    });
    for (const hash of Array.isArray(body.needed) ? body.needed : []) needed.add(hash);
  }
  const toSend = [];
  for (const file of uploadList) {
    if (!needed.has(file.hash)) continue;
    needed.delete(file.hash); // identical files share one blob
    toSend.push(file);
  }
  let uploaded = 0;
  await pool(toSend, async (file) => {
    const sealed = keyring.sealFile(await readFile(file.full));
    if (sha256Hex(sealed) !== file.hash) throw new Error("SYNC_FILE_CHANGED");
    await api.request(`/v1/sync/blobs/${file.hash}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(sealed.byteLength),
      },
      body: sealed,
      timeout: 300_000,
    });
    uploaded += 1;
    emit("upload", uploaded, toSend.length, 45 + (uploaded / toSend.length) * 35);
  });

  // Fetch remote versions. Nothing on disk changes until every download has succeeded.
  const fetched = new Map();
  let received = 0;
  await pool(downloads, async (item) => {
    const response = await api.request(`/v1/sync/blobs/${item.entry.hash}`, { timeout: 300_000 });
    const sealed = Buffer.from(await response.arrayBuffer());
    if (sha256Hex(sealed) !== item.entry.hash) throw new Error("SYNC_CORRUPT_BLOB");
    fetched.set(item, keyring.openFile(sealed, item.entry.encrypted === true));
    received += 1;
    emit("download", received, downloads.length, 80 + (received / downloads.length) * 12);
  });

  let downloaded = 0;
  let undecryptable = 0;
  for (const item of downloads) {
    const content = fetched.get(item);
    const p = item.path;
    if (item.mode === "replace") {
      if (content === null) {
        // No key here can open it: keep the cloud version listed, leave the local file.
        undecryptable += 1;
        merged.set(p, item.entry);
        const l = local.get(p);
        if (l) nextBase[p] = l.hash;
        else delete nextBase[p];
        continue;
      }
      await writeAtomic(root, p, content);
      keepRemote(p, item.entry);
      delete nextCache[p];
      downloaded += 1;
      continue;
    }
    // Conflict.
    if (content?.equals(await readFile(item.local.full))) continue;
    const copy = conflictPath(p, taken);
    taken.add(copy);
    merged.set(copy, { ...item.entry, path: copy, mtime: Date.now() });
    if (content === null) {
      // Not written here, so not part of this device's base: a device that can decrypt it
      // downloads it later, and this one never mistakes its absence for a deletion.
      undecryptable += 1;
    } else {
      await writeAtomic(root, copy, content);
      nextBase[copy] = item.entry.hash;
    }
    conflicts.push(copy);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  for (const p of trash) await moveToTrash(root, p, stamp);

  emit("commit", 0, 1, 96);
  const files = [...merged.values(), ...carried].map(({ full: _full, ...entry }) => entry);
  let revision = Number(remote.revision) || 0;
  if (!pullOnly) {
    const commit = await api.json(
      `/v1/sync/projects/${encodeURIComponent(projectId)}/manifest`,
      {
        method: "POST",
        body: JSON.stringify({
          name: path.basename(root),
          baseRevision: revision,
          encrypted: keyring.encrypted,
          files,
        }),
      },
      { allow: [409] },
    );
    if (commit.status === 409) return { retry: true };
    revision = commit.body.revision;
  }

  writeRecord(db, "cloud-sync-project", JSON.stringify([...scope, folderKey(root)]), {
    revision,
    files: nextBase,
    cacheMode: keyring.mode,
    cache: nextCache,
  });
  return {
    retry: false,
    result: {
      projectId,
      revision,
      uploaded,
      downloaded,
      deleted: trash.length,
      conflicts: conflicts.length,
      undecryptable,
      totalFiles: files.length,
      encrypted: keyring.encrypted,
    },
  };
}

async function syncProject({
  api,
  db,
  keyring,
  projectPath,
  baseUrl,
  userId,
  emit,
  includePdfs = true,
  maxFileSizeBytes = MAX_BLOB_BYTES - 64,
}) {
  if (!projectPath) throw new Error("SYNC_PROJECT");
  const root = await realpath(projectPath);
  const { projectId, adopted, created } = await resolveProjectId(api, root, path.basename(root));
  const scope = [baseUrl, userId, projectId];
  for (let attempt = 0; attempt < COMMIT_ATTEMPTS; attempt += 1) {
    const outcome = await syncProjectOnce({
      api,
      db,
      keyring,
      root,
      projectId,
      scope,
      fresh: adopted || created,
      emit,
      includePdfs,
      maxFileSizeBytes,
    });
    if (!outcome.retry) {
      // The folder has its own state now; the record without a folder would only go stale.
      db.db
        .prepare("DELETE FROM app_records WHERE namespace = ? AND key = ?")
        .run("cloud-sync-project", JSON.stringify(scope));
      return { ...outcome.result, adopted, created };
    }
  }
  throw new Error("SYNC_BUSY_PROJECT");
}

/** Downloads a cloud project into a new folder inside `destination`. The cloud is not changed. */
async function downloadProject({
  api,
  db,
  keyring,
  destination,
  projectId,
  baseUrl,
  userId,
  emit,
}) {
  if (typeof destination !== "string" || !path.isAbsolute(destination)) {
    throw new Error("SYNC_LOCAL");
  }
  const project = (await listProjects(api)).find((p) => p.projectId === projectId);
  if (!project) throw new Error("SYNC_PROJECT_MISSING");
  const target = path.join(await realpath(destination), projectFolderName(project.name));
  try {
    await mkdir(target);
  } catch (error) {
    throw new Error(error?.code === "EEXIST" ? "SYNC_FOLDER_EXISTS" : "SYNC_LOCAL");
  }
  try {
    const root = await realpath(target);
    await writeProjectId(root, projectId);
    const { result } = await syncProjectOnce({
      api,
      db,
      keyring,
      root,
      projectId,
      scope: [baseUrl, userId, projectId],
      fresh: true,
      pullOnly: true,
      emit,
    });
    return { ...result, path: target };
  } catch (error) {
    await rm(target, { recursive: true, force: true }); // Created above; a retry starts clean.
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

function stderrProgress(stage, current, total, percent) {
  if (!process.stderr?.writable) return;
  const clamped = Math.max(0, Math.min(100, Math.round(percent || 0)));
  process.stderr.write(
    `SYNC_PROGRESS:${JSON.stringify({ stage, current, total, percent: clamped })}\n`,
  );
}

export async function runCloudSync(request, databaseFile, { onProgress = stderrProgress } = {}) {
  const baseUrl = normalizeWorkerUrl(request.workerUrl);
  const token = typeof request.token === "string" ? request.token.trim() : "";
  const passphrase = typeof request.passphrase === "string" ? request.passphrase : "";
  const api = new Api(baseUrl, token);

  if (request.type === "test") {
    const { body: health } = await new Api(baseUrl, "").json("/v1/health");
    const me = token ? (await api.json("/v1/auth/me")).body : null;
    return { ok: true, health, me };
  }
  if (
    !["sync_settings", "sync_project", "sync_all", "list_projects", "download_project"].includes(
      request.type,
    )
  ) {
    throw new Error("SYNC_CONFIG");
  }
  if (!token) throw new Error("SYNC_UNAUTHORIZED");
  if (request.type === "list_projects") {
    return {
      ok: true,
      projects: await listProjects(api),
      currentProjectId: request.projectPath ? await readProjectId(request.projectPath) : null,
    };
  }

  const download = request.type === "download_project";
  const wantSettings =
    !download && request.type !== "sync_project" && request.syncSettings !== false;
  const wantSecrets = !download && request.type !== "sync_project" && request.syncSecrets === true;
  const wantProject =
    !download &&
    request.type !== "sync_settings" &&
    request.syncProject !== false &&
    Boolean(request.projectPath);

  const { body: me } = await api.json("/v1/auth/me");
  const db = new AppDatabase(databaseFile);
  try {
    const stateKey = JSON.stringify([baseUrl, me.userId]);
    const state = readRecord(db, "cloud-sync", stateKey) ?? { settings: {}, e2ee: null };
    onProgress("settings", 0, 1, 5);
    const changes = await pullKv(api);
    // Older clients encrypted with a key derived from the token; keep it for reading.
    const keyring = await resolveKeyring({
      api,
      state,
      changes,
      passphrase,
      legacy: [passphrase, `glossa-auto-e2ee-v1:${token}`],
    });

    let settings = null;
    if (wantSettings) {
      settings = await syncSettings({ api, db, keyring, state, changes });
      settings.encrypted = keyring.encrypted;
      settings.serverTime = Date.now();
    }
    // Saved in between, so a failure with the keys does not undo what the settings merge knows.
    writeRecord(db, "cloud-sync", stateKey, state);
    const secrets = wantSecrets
      ? await syncSecrets({ api, db, keyring, state, changes, baseUrl })
      : null;
    writeRecord(db, "cloud-sync", stateKey, state);
    onProgress("settings", 1, 1, wantProject || download ? 15 : 95);

    if (download) {
      const project = await downloadProject({
        api,
        db,
        keyring,
        destination: request.destination,
        projectId: request.projectId,
        baseUrl,
        userId: me.userId,
        emit: onProgress,
      });
      onProgress("done", 1, 1, 100);
      return { ok: true, settings: null, project };
    }

    const includePdfs = request.syncPdfs !== false;
    const rawMaxMb =
      typeof request.maxFileSizeMb === "number" &&
      Number.isFinite(request.maxFileSizeMb) &&
      request.maxFileSizeMb >= 0
        ? request.maxFileSizeMb
        : DEFAULT_MAX_FILE_SIZE_MB;
    const maxFileSizeBytes =
      rawMaxMb === 0 ? MAX_BLOB_BYTES - 64 : Math.floor(rawMaxMb * 1024 * 1024);

    const project = wantProject
      ? await syncProject({
          api,
          db,
          keyring,
          projectPath: request.projectPath,
          baseUrl,
          userId: me.userId,
          emit: onProgress,
          includePdfs,
          maxFileSizeBytes,
        })
      : null;
    onProgress("done", 1, 1, 100);
    return { ok: true, settings, secrets, project };
  } finally {
    db.close();
  }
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
