"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/features/i18n";
import type { FileNode } from "@/types/files";
import { type InboxIdea, removeFromAppInbox } from "./app-inbox";
import {
  IDEAS_DIRECTORY,
  type Idea,
  type IdeaDraft,
  type IdeaStatus,
  ideaPath,
  isIdeaPath,
  notePathForIdea,
  parseIdea,
  serializeIdea,
  sortIdeas,
  withLine,
  withStatus,
} from "./ideas";

export type IdeasProject = {
  projectPath: string | null;
  files: FileNode[];
  readFile: (path: string) => Promise<string | null>;
  /** Writes a project file and keeps an open editor buffer of it in sync. */
  writeFile: (path: string, content: string) => Promise<void>;
  createDirectory: (path: string) => Promise<void>;
  renamePath: (from: string, to: string) => Promise<void>;
  deletePath: (path: string) => Promise<void>;
  /** The watcher's latest change, so edits made elsewhere show up. */
  change?: { path: string } | null;
};

function allPaths(files: readonly FileNode[]): string[] {
  return files.flatMap((file) =>
    file.type === "directory" ? allPaths(file.children ?? []) : [file.path.replace(/\\/g, "/")],
  );
}

/** The project's ideas and the operations that capture and triage them. */
export function useIdeas(project: IdeasProject) {
  const { t } = useI18n();
  const { projectPath, files, readFile, writeFile, createDirectory, renamePath, deletePath } =
    project;
  const paths = useMemo(() => allPaths(files), [files]);
  const ideaPaths = useMemo(() => paths.filter(isIdeaPath).sort(), [paths]);
  const hasDirectory = useMemo(
    () => files.some((file) => file.type === "directory" && file.name === IDEAS_DIRECTORY),
    [files],
  );
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [revision, setRevision] = useState(0);
  const changedPath = project.change?.path.replace(/\\/g, "/") ?? "";
  const changeTouchesIdeas = changedPath.includes(`/${IDEAS_DIRECTORY}/`);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a watcher event in ideas/ re-reads the list.
  useEffect(() => {
    if (changeTouchesIdeas) setRevision((value) => value + 1);
  }, [project.change, changeTouchesIdeas]);

  const generation = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` forces a re-read.
  useEffect(() => {
    const current = ++generation.current;
    if (!projectPath || !ideaPaths.length) {
      setIdeas([]);
      return;
    }
    void Promise.all(
      ideaPaths.map(async (path) => {
        const content = await readFile(path).catch(() => null);
        return content === null ? null : parseIdea(path, content);
      }),
    ).then((loaded) => {
      if (generation.current === current)
        setIdeas(sortIdeas(loaded.filter((idea): idea is Idea => idea !== null)));
    });
  }, [projectPath, ideaPaths, readFile, revision]);

  const labels = useMemo(
    () => ({
      source: t("ideas.file.source"),
      page: t("ideas.file.page", { n: "{n}" }),
      line: t("ideas.file.line", { n: "{n}" }),
    }),
    [t],
  );

  const write = useCallback(
    async (drafts: IdeaDraft[]): Promise<string[]> => {
      if (!projectPath) throw new Error("No project open");
      if (!hasDirectory) await createDirectory(IDEAS_DIRECTORY);
      const taken = new Set(paths);
      const written: string[] = [];
      for (const draft of drafts) {
        const path = ideaPath(draft, taken);
        taken.add(path);
        const content = serializeIdea(draft, labels);
        await writeFile(path, content);
        written.push(path);
        setIdeas((current) => sortIdeas([parseIdea(path, content), ...current]));
      }
      return written;
    },
    [projectPath, hasDirectory, createDirectory, paths, labels, writeFile],
  );

  const capture = useCallback(
    async (draft: IdeaDraft) => (await write([draft]))[0] ?? null,
    [write],
  );

  /** Moves ideas captured with no project open into this project's `ideas/`. */
  const adoptInbox = useCallback(
    async (items: readonly InboxIdea[]) => {
      await write(
        items.map((item) => ({
          text: item.text,
          created: Number.isNaN(Date.parse(item.created)) ? new Date() : new Date(item.created),
        })),
      );
      removeFromAppInbox(new Set(items.map((item) => item.id)));
    },
    [write],
  );

  const update = useCallback(
    async (idea: Idea, change: (content: string) => string) => {
      const content = await readFile(idea.path);
      if (content === null) return;
      const next = change(content);
      if (next === content) return;
      await writeFile(idea.path, next);
      setIdeas((current) =>
        current.map((item) => (item.path === idea.path ? parseIdea(idea.path, next) : item)),
      );
    },
    [readFile, writeFile],
  );

  const setStatus = useCallback(
    (idea: Idea, status: IdeaStatus) => update(idea, (content) => withStatus(content, status)),
    [update],
  );

  const appendLine = useCallback(
    (idea: Idea, line: string) => update(idea, (content) => withLine(content, line)),
    [update],
  );

  const remove = useCallback(
    async (idea: Idea) => {
      await deletePath(idea.path);
      setIdeas((current) => current.filter((item) => item.path !== idea.path));
    },
    [deletePath],
  );

  /** Moves the idea to `notes/` and returns its new path. */
  const toNote = useCallback(
    async (idea: Idea) => {
      const path = notePathForIdea(idea, new Set(paths));
      if (!paths.some((item) => item.startsWith("notes/"))) await createDirectory("notes");
      await renamePath(idea.path, path);
      setIdeas((current) => current.filter((item) => item.path !== idea.path));
      return path;
    },
    [paths, createDirectory, renamePath],
  );

  return {
    ideas,
    capture,
    adoptInbox,
    setStatus,
    appendLine,
    remove,
    toNote,
    reload: () => setRevision((value) => value + 1),
  };
}

export type IdeasController = ReturnType<typeof useIdeas>;
