import { appStorage } from "@/lib/storage/app-storage";

/** Folder open/closed state of the file tree, by node id (the project-relative path). */
export type FolderState = Record<string, boolean>;

const KEY = "glossa-file-tree-v1:";

/** The folder state remembered for a project on this device, if any. */
export function storedFolderState(projectPath: string): FolderState | undefined {
  try {
    const value: unknown = JSON.parse(
      appStorage.getItem(KEY + encodeURIComponent(projectPath)) ?? "null",
    );
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    return Object.fromEntries(
      Object.entries(value).filter(([, open]) => typeof open === "boolean"),
    ) as FolderState;
  } catch {
    return undefined;
  }
}

export function storeFolderState(projectPath: string, state: FolderState) {
  try {
    appStorage.setItem(KEY + encodeURIComponent(projectPath), JSON.stringify(state));
  } catch {}
}
