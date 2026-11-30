import { useCallback, useState } from "react";
import { appStorage } from "@/lib/storage/app-storage";

/**
 * Literature folders: folders the author has marked as holding papers. The file tree shows
 * each as one row that opens the library on it, so the same PDFs are not listed twice.
 * Which folders, and their names, are the author's choice; nothing is marked by default.
 */
export type LibraryFolders = {
  /** Project-relative folder paths. */
  folders: string[];
  /** Whether the author was already asked to mark the import folder. */
  asked: boolean;
};

const KEY = "glossa-library-folders-v1:";
const EMPTY: LibraryFolders = { folders: [], asked: false };

export function storedLibraryFolders(projectPath: string): LibraryFolders {
  try {
    const value: unknown = JSON.parse(
      appStorage.getItem(KEY + encodeURIComponent(projectPath)) ?? "{}",
    );
    if (!value || typeof value !== "object") return EMPTY;
    const { folders, asked } = value as Record<string, unknown>;
    return {
      folders: Array.isArray(folders)
        ? folders.filter((folder): folder is string => typeof folder === "string" && !!folder)
        : [],
      asked: asked === true,
    };
  } catch {
    return EMPTY;
  }
}

function store(projectPath: string, value: LibraryFolders) {
  try {
    appStorage.setItem(KEY + encodeURIComponent(projectPath), JSON.stringify(value));
  } catch {}
}

/** The outermost marked folder holding `path` (or being it), if any. */
export function libraryFolderOf(folders: readonly string[], path: string): string | undefined {
  return folders
    .filter((folder) => path === folder || path.startsWith(`${folder}/`))
    .sort((a, b) => a.length - b.length)[0];
}

/** The marked folders, with no folder inside another marked one. */
export function outermostFolders(folders: readonly string[]): string[] {
  return folders.filter((folder) => libraryFolderOf(folders, folder) === folder);
}

/** The project's literature folders, kept on this device. */
export function useLibraryFolders(projectPath: string | null) {
  const load = (path: string | null) => (path ? storedLibraryFolders(path) : EMPTY);
  const [state, setState] = useState(() => ({ projectPath, value: load(projectPath) }));
  // On a project switch, load during render so no render sees another project's folders.
  let value = state.value;
  if (state.projectPath !== projectPath) {
    value = load(projectPath);
    setState({ projectPath, value });
  }
  const update = useCallback(
    (change: (current: LibraryFolders) => LibraryFolders) => {
      if (!projectPath) return;
      setState((current) => {
        const next = change(
          current.projectPath === projectPath ? current.value : storedLibraryFolders(projectPath),
        );
        store(projectPath, next);
        return { projectPath, value: next };
      });
    },
    [projectPath],
  );
  const setMarked = useCallback(
    (folder: string, marked: boolean) =>
      update((current) => ({
        asked: true,
        folders: marked
          ? [...new Set([...current.folders, folder])]
          : current.folders.filter((entry) => entry !== folder),
      })),
    [update],
  );
  const markAsked = useCallback(() => update((current) => ({ ...current, asked: true })), [update]);
  return { folders: value.folders, asked: value.asked, setMarked, markAsked };
}
