import { invoke } from "@tauri-apps/api/core";
import { appStorage, flushAppStorage, refreshAppStorage } from "@/lib/storage/app-storage";
import { announceCredentialsChanged } from "@/lib/storage/credentials";

export const CLOUD_SYNC_STORAGE_KEY = "glossa-cloud-sync-v1";
export const OFFICIAL_SYNC_URL = "https://sync.wik.im";
export const DEPLOY_WORKER_URL =
  "https://deploy.workers.cloudflare.com/?url=https://github.com/Weifeng2Wu/glossa/tree/main/packages/sync-worker";

export type CloudSyncServerMode = "self-hosted" | "official";

export type CloudSyncConfig = {
  mode: CloudSyncServerMode;
  workerUrl: string;
  syncSettings: boolean;
  /** API keys and the services they belong to; only ever sent encrypted with the sync password. */
  syncSecrets: boolean;
  syncProject: boolean;
  syncPdfs: boolean;
  /** Max single file size in MB for project sync; 0 means unlimited (up to server blob cap). */
  maxFileSizeMb: number;
  lastSyncedAt: number | null;
};

export const DEFAULT_CLOUD_SYNC_CONFIG: CloudSyncConfig = {
  mode: "self-hosted",
  workerUrl: "",
  syncSettings: true,
  syncSecrets: true,
  syncProject: true,
  syncPdfs: true,
  maxFileSizeMb: 50,
  lastSyncedAt: null,
};

export type CloudSyncTestResult = {
  ok: boolean;
  health?: {
    ok: boolean;
    version?: string;
    mode?: string;
    githubOAuth?: boolean;
  };
  me?: {
    userId: string;
    login: string;
    mode: string;
    quota?: { usedBytes: number; maxBytes: number | null };
  } | null;
};

export type CloudSyncProgressStage =
  | "settings"
  | "scan"
  | "prepare"
  | "upload"
  | "download"
  | "commit"
  | "done";

export type CloudSyncProgress = {
  stage: CloudSyncProgressStage;
  current: number;
  total: number;
  percent: number;
};

export type CloudSyncRunResult = {
  ok: boolean;
  settings?: {
    pushed: number;
    pulled: number;
    /** Entries this device could not decrypt or store; left untouched. */
    skipped?: number;
    encrypted: boolean;
    serverTime: number;
  } | null;
  secrets?: {
    pushed: number;
    pulled: number;
    skipped: number;
    /** Nothing was sent or received because this device has no sync password. */
    passwordRequired?: boolean;
  } | null;
  project?: {
    projectId: string;
    revision: number;
    uploaded: number;
    downloaded: number;
    /** Files deleted on another device, moved to `.glossa/sync-trash`. */
    deleted?: number;
    /** Files changed on both sides; the cloud version is saved beside the local one. */
    conflicts?: number;
    undecryptable?: number;
    /** Whether this folder joined an existing cloud project of the same name. */
    adopted?: boolean;
    /** Whether a new cloud project was created for this folder. */
    created?: boolean;
    /** The new local folder, for a downloaded project. */
    path?: string;
    totalFiles: number;
    encrypted: boolean;
  } | null;
};

export type CloudProject = {
  projectId: string;
  name: string;
  fileCount: number;
  totalBytes: number;
  updatedAt: number;
};

export type CloudProjectList = {
  projects: CloudProject[];
  /** The cloud project the open folder belongs to, if it has been synced. */
  currentProjectId: string | null;
};

export function normalizeCloudSyncUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

export function effectiveWorkerUrl(config: CloudSyncConfig): string {
  return config.mode === "official"
    ? normalizeCloudSyncUrl(config.workerUrl || OFFICIAL_SYNC_URL)
    : normalizeCloudSyncUrl(config.workerUrl);
}

export function readCloudSyncConfig(): CloudSyncConfig {
  try {
    const parsed = JSON.parse(
      appStorage.getItem(CLOUD_SYNC_STORAGE_KEY) ?? "{}",
    ) as Partial<CloudSyncConfig>;
    return {
      mode: parsed.mode === "official" ? "official" : "self-hosted",
      workerUrl: typeof parsed.workerUrl === "string" ? parsed.workerUrl : "",
      syncSettings: parsed.syncSettings !== false,
      syncSecrets: parsed.syncSecrets !== false,
      syncProject: parsed.syncProject !== false,
      syncPdfs: parsed.syncPdfs !== false,
      maxFileSizeMb:
        typeof parsed.maxFileSizeMb === "number" &&
        Number.isFinite(parsed.maxFileSizeMb) &&
        parsed.maxFileSizeMb >= 0
          ? parsed.maxFileSizeMb
          : DEFAULT_CLOUD_SYNC_CONFIG.maxFileSizeMb,
      lastSyncedAt:
        typeof parsed.lastSyncedAt === "number" && Number.isFinite(parsed.lastSyncedAt)
          ? parsed.lastSyncedAt
          : null,
    };
  } catch {
    return { ...DEFAULT_CLOUD_SYNC_CONFIG };
  }
}

export function saveCloudSyncConfig(config: CloudSyncConfig): void {
  try {
    appStorage.setItem(CLOUD_SYNC_STORAGE_KEY, JSON.stringify(config));
  } catch {}
}

export function syncTokenScope(workerUrl: string): string {
  return JSON.stringify(["", "cloud-sync-token", normalizeCloudSyncUrl(workerUrl)]);
}

export function syncPassphraseScope(workerUrl: string): string {
  return JSON.stringify(["", "cloud-sync-passphrase", normalizeCloudSyncUrl(workerUrl)]);
}

export async function readSyncCredentialsStatus(
  workerUrl: string,
): Promise<{ hasToken: boolean; hasPassphrase: boolean }> {
  const url = normalizeCloudSyncUrl(workerUrl);
  if (!url) return { hasToken: false, hasPassphrase: false };
  const [token, passphrase] = await Promise.all([
    invoke<string | null>("agent_api_key_read", { scope: syncTokenScope(url) }).catch(() => null),
    invoke<string | null>("agent_api_key_read", { scope: syncPassphraseScope(url) }).catch(
      () => null,
    ),
  ]);
  return { hasToken: Boolean(token?.trim()), hasPassphrase: Boolean(passphrase) };
}

export async function readSyncToken(workerUrl: string): Promise<string | null> {
  const url = normalizeCloudSyncUrl(workerUrl);
  if (!url) return null;
  const token = await invoke<string | null>("agent_api_key_read", {
    scope: syncTokenScope(url),
  }).catch(() => null);
  return token?.trim() || null;
}

export function saveSyncToken(workerUrl: string, token: string): Promise<void> {
  return invoke<void>("agent_api_key_write", {
    scope: syncTokenScope(workerUrl),
    apiKey: token.trim(),
  });
}

export function clearSyncToken(workerUrl: string): Promise<void> {
  return invoke<void>("agent_api_key_delete", { scope: syncTokenScope(workerUrl) });
}

export async function readSyncPassphrase(workerUrl: string): Promise<string | null> {
  const url = normalizeCloudSyncUrl(workerUrl);
  if (!url) return null;
  const pass = await invoke<string | null>("agent_api_key_read", {
    scope: syncPassphraseScope(url),
  }).catch(() => null);
  return pass || null;
}

export function saveSyncPassphrase(workerUrl: string, passphrase: string): Promise<void> {
  return invoke<void>("agent_api_key_write", {
    scope: syncPassphraseScope(workerUrl),
    apiKey: passphrase,
  });
}

export function clearSyncPassphrase(workerUrl: string): Promise<void> {
  return invoke<void>("agent_api_key_delete", { scope: syncPassphraseScope(workerUrl) });
}

export function testCloudSync(workerUrl: string): Promise<CloudSyncTestResult> {
  return invoke<CloudSyncTestResult>("cloud_sync_request", {
    request: { type: "test", workerUrl: normalizeCloudSyncUrl(workerUrl) },
  });
}

export function listCloudProjects(
  workerUrl: string,
  projectPath?: string | null,
): Promise<CloudProjectList> {
  return invoke<CloudProjectList>("cloud_sync_request", {
    request: {
      type: "list_projects",
      workerUrl: normalizeCloudSyncUrl(workerUrl),
      ...(projectPath ? { projectPath } : {}),
    },
  });
}

/**
 * Downloads a cloud project into a new folder inside a parent the user picks in a native dialog.
 * Resolves to `null` when the dialog is cancelled.
 */
export function downloadCloudProject(
  workerUrl: string,
  projectId: string,
  defaultDirectory?: string | null,
): Promise<CloudSyncRunResult | null> {
  return invoke<CloudSyncRunResult | null>("cloud_sync_request", {
    request: {
      type: "download_project",
      workerUrl: normalizeCloudSyncUrl(workerUrl),
      projectId,
      ...(defaultDirectory ? { defaultDirectory } : {}),
    },
  });
}

export async function runCloudSyncNow(args: {
  workerUrl: string;
  projectPath?: string | null;
  syncSettings: boolean;
  syncSecrets: boolean;
  syncProject: boolean;
  syncPdfs?: boolean;
  maxFileSizeMb?: number;
}): Promise<CloudSyncRunResult> {
  // The sync reads and writes the database directly: save edits first, then show what arrived.
  await flushAppStorage();
  const sync = invoke<CloudSyncRunResult>("cloud_sync_request", {
    request: {
      type: "sync_all",
      workerUrl: normalizeCloudSyncUrl(args.workerUrl),
      ...(args.projectPath ? { projectPath: args.projectPath } : {}),
      syncSettings: args.syncSettings,
      syncSecrets: args.syncSecrets,
      syncProject: args.syncProject,
      syncPdfs: args.syncPdfs !== false,
      ...(typeof args.maxFileSizeMb === "number" ? { maxFileSizeMb: args.maxFileSizeMb } : {}),
    },
  });
  try {
    return await sync;
  } finally {
    // Settings may have arrived even when the project part failed.
    await refreshAppStorage().catch((error: unknown) => {
      console.warn("Could not reload synced settings:", error);
    });
    if (args.syncSecrets) announceCredentialsChanged();
  }
}
