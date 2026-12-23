import { invoke } from "@tauri-apps/api/core";

const keys = new Set([
  "glossa-auto-update-v1",
  "glossa-cloud-sync-v1",
  "editor-settings",
  "latex-settings",
  "recent-projects",
  "glossa-projects-root-v1",
  "sidebarWidth",
  "rightPanelWidth",
  "terminalHeight",
  "glossa-agent-selection-v1",
  "glossa-agent-expanded-v1",
  "glossa-agent-memory-global-v1",
  "glossa-acp-consent-v1",
  "glossa-acp-model-v1",
  "glossa-layout-parser-v1",
  "glossa-translation-v1",
  "glossa-translation-profiles-v1",
  "glossa-pdf-color-v1",
  "glossa-pdf-position-v1",
  "glossa-library-sort-v1",
  "glossa-discover-key-guide-seen-v1",
  "glossa-export-style-v1",
  "glossa-writing-checks-v1",
  "glossa-embedding-v1",
  "glossa-quick-start-v1",
  "glossa-ideas-inbox-v1",
  "glossa-keyboard-shortcuts-v1",
  "glossa-locale",
  "theme",
]);
const prefixes = [
  "glossa-agent-config-v1:",
  "glossa-agent-memory-project-v1:",
  "glossa-external-chat-v1:",
  "glossa-conversation-archive-v1:",
  "glossa-library-excluded-pdfs:",
  "glossa-library-feeds-v1:",
  "glossa-library-tracking-v1:",
  "glossa-library-searches-v1:",
  "glossa-latex-template-v1:",
  "glossa-library-folders-v1:",
  "glossa-file-tree-v1:",
  "glossa-manuscript-v1:",
  "glossa-zotero-v1:",
];
function isOwnedStorageKey(key: string) {
  return keys.has(key) || prefixes.some((prefix) => key.startsWith(prefix));
}
const cache = new Map<string, string>();
const pending = new Map<string, string | null>();
let initialized = false;
let initializing: Promise<void> | undefined;
let saving: Promise<void> | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Keys written while `refreshAppStorage` waits for the database; its answer is older. */
let touched: Set<string> | undefined;
const REFRESHED_EVENT = "glossa-storage-refreshed";

export function desktopStorage() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function browserStorage() {
  return typeof localStorage !== "undefined" ? localStorage : window.localStorage;
}

export function storageRequest<Result>(request: Record<string, unknown>): Promise<Result> {
  return invoke<Result>("app_storage_request", { request });
}

export function storedPanelWidth(key: string, minimum: number, maximum: number) {
  try {
    if (typeof window === "undefined") return 280;
    const value = Number(appStorage.getItem(key));
    return Number.isFinite(value) && value >= minimum && value <= maximum ? value : 280;
  } catch {
    return 280;
  }
}

export async function initializeAppStorage() {
  if (!desktopStorage() || initialized) return;
  if (initializing) return initializing;
  initializing = (async () => {
    type Bootstrap = { settings: Record<string, string>; migratedKeys?: string[] };
    let result = await storageRequest<Bootstrap>({ type: "bootstrap" });
    const migrated = new Set(result.migratedKeys ?? []);
    const entries: [string, string][] = [];
    let storage: Storage | undefined;
    try {
      storage = browserStorage();
    } catch {}
    for (let index = 0; storage && index < storage.length; index += 1) {
      const key = storage.key(index);
      if (!key || migrated.has(key) || !isOwnedStorageKey(key)) continue;
      const value = storage.getItem(key);
      if (value !== null) entries.push([key, value]);
    }
    if (entries.length) result = await storageRequest<Bootstrap>({ type: "bootstrap", entries });
    cache.clear();
    for (const [key, value] of Object.entries(result.settings)) cache.set(key, value);
    initialized = true;
    const theme = cache.get("theme");
    try {
      if (theme) storage?.setItem("theme", theme);
    } catch {}
  })();
  try {
    await initializing;
  } finally {
    initializing = undefined;
  }
}

export function discardPendingStorage(): void {
  if (timer) {
    clearTimeout(timer);
    timer = undefined;
  }
  pending.clear();
}

export async function flushAppStorage(): Promise<void> {
  if (timer) clearTimeout(timer);
  if (saving) await saving;
  if (!pending.size) return;
  const entries = [...pending];
  const operation = storageRequest({ type: "settings_write", entries }).then(() => {
    for (const [key, value] of entries) if (pending.get(key) === value) pending.delete(key);
  });
  saving = operation;
  try {
    await operation;
  } finally {
    saving = undefined;
  }
  if (pending.size) await flushAppStorage();
}

/**
 * Re-reads the database after something else wrote to it (Cloud Sync) and announces the keys
 * whose value changed. Edits made in the meantime win.
 */
export async function refreshAppStorage(): Promise<string[]> {
  if (!desktopStorage() || !initialized) return [];
  const edited = new Set(pending.keys());
  touched = edited;
  try {
    const { settings } = await storageRequest<{ settings: Record<string, string> }>({
      type: "bootstrap",
    });
    const changed: string[] = [];
    for (const key of new Set([...cache.keys(), ...Object.keys(settings)])) {
      const value = settings[key];
      if (edited.has(key) || !isOwnedStorageKey(key) || cache.get(key) === value) continue;
      if (value === undefined) cache.delete(key);
      else cache.set(key, value);
      changed.push(key);
    }
    if (changed.length) {
      window.dispatchEvent(new CustomEvent(REFRESHED_EVENT, { detail: changed }));
    }
    return changed;
  } finally {
    touched = undefined;
  }
}

/**
 * Calls `listener` when `refreshAppStorage` changed `key`, or any key starting with it when it
 * ends in ":". Returns the unsubscribe function, so an effect can return it directly.
 */
export function onStorageRefreshed(key: string, listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handle = (event: Event) => {
    const changed = (event as CustomEvent<string[]>).detail;
    if (changed.some((item) => item === key || (key.endsWith(":") && item.startsWith(key)))) {
      listener();
    }
  };
  window.addEventListener(REFRESHED_EVENT, handle);
  return () => window.removeEventListener(REFRESHED_EVENT, handle);
}

function scheduleWrite() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    void flushAppStorage().catch((error: unknown) => {
      window.dispatchEvent(new CustomEvent("glossa-storage-error", { detail: String(error) }));
    });
  }, 80);
}

export const appStorage = {
  getItem(key: string): string | null {
    if (!desktopStorage()) return browserStorage().getItem(key);
    if (!initialized) throw new Error("Application database is not ready.");
    return cache.get(key) ?? null;
  },
  setItem(key: string, value: string) {
    if (!desktopStorage()) {
      browserStorage().setItem(key, value);
      return;
    }
    if (!initialized) throw new Error("Application database is not ready.");
    cache.set(key, value);
    touched?.add(key);
    if (!isOwnedStorageKey(key)) {
      console.warn(`[appStorage] Ignoring unowned storage key: ${key}`);
      return;
    }
    pending.set(key, value);
    scheduleWrite();
  },
  removeItem(key: string) {
    if (!desktopStorage()) {
      browserStorage().removeItem(key);
      return;
    }
    if (!initialized) throw new Error("Application database is not ready.");
    cache.delete(key);
    touched?.add(key);
    if (!isOwnedStorageKey(key)) {
      console.warn(`[appStorage] Ignoring unowned storage key: ${key}`);
      return;
    }
    pending.set(key, null);
    scheduleWrite();
  },
};
