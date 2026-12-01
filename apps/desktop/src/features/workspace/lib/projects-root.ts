"use client";

import { invoke, isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useState } from "react";
import { appStorage } from "@/lib/storage/app-storage";

const STORAGE_KEY = "glossa-projects-root-v1";

export type ProjectFolder = { name: string; path: string };

/** Maps a `projects_*` command error to its message key. */
export function projectsErrorKey(error: unknown) {
  const code = String(error).replace(/^Error:\s*/, "");
  const keys: Record<string, string> = {
    PROJECTS_NAME: "workbench.project.errors.name",
    PROJECTS_EXISTS: "workbench.project.errors.exists",
    PROJECTS_ROOT: "workbench.project.errors.root",
  };
  return keys[code] ?? "workbench.project.errors.create";
}

/**
 * The projects folder: one folder, chosen by the user, whose subfolders are projects. Any other
 * folder can still be opened directly; this only makes the user's own projects one click away.
 */
export function useProjectsRoot() {
  const [root, setRoot] = useState<string | null>(null);
  const [folders, setFolders] = useState<ProjectFolder[]>([]);

  useEffect(() => {
    setRoot(appStorage.getItem(STORAGE_KEY) || null);
  }, []);

  const refresh = useCallback(async () => {
    if (!root || !isTauri()) return setFolders([]);
    try {
      setFolders(await invoke<ProjectFolder[]>("projects_list", { root }));
    } catch {
      // Moved, deleted or offline: show no folders rather than failing the menu.
      setFolders([]);
    }
  }, [root]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Returns the chosen folder, or `null` when the dialog is cancelled. */
  const choose = useCallback(
    async (title: string) => {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open({
        directory: true,
        multiple: false,
        title,
        ...(root ? { defaultPath: root } : {}),
      });
      if (typeof selected !== "string") return null;
      appStorage.setItem(STORAGE_KEY, selected);
      setRoot(selected);
      return selected;
    },
    [root],
  );

  /** Creates an empty project folder and returns its path. Throws a `PROJECTS_*` code. */
  const create = useCallback(
    async (name: string) => {
      if (!root) throw new Error("PROJECTS_ROOT");
      const path = await invoke<string>("projects_create", { root, name });
      await refresh();
      return path;
    },
    [root, refresh],
  );

  return { root, folders, refresh, choose, create };
}
