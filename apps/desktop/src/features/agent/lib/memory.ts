import { appStorage } from "@/lib/storage/app-storage";

export type MemoryScope = "global" | "project";
export type MemoryCategory = "background" | "current_work" | "preference" | "fact";

export const MEMORY_CATEGORIES: readonly MemoryCategory[] = [
  "background",
  "current_work",
  "preference",
  "fact",
];

export type MemoryItem = {
  id: string;
  scope: MemoryScope;
  category: MemoryCategory;
  title: string;
  content: string;
  enabled: boolean;
  updatedAt: number;
};

export type MemoryAction =
  | {
      op: "add";
      scope: MemoryScope;
      category: MemoryCategory;
      title: string;
      content: string;
    }
  | {
      op: "update";
      id?: string;
      scope: MemoryScope;
      category?: MemoryCategory;
      title: string;
      content: string;
    }
  | {
      op: "delete";
      id?: string;
      scope: MemoryScope;
      title?: string;
    };

export const GLOBAL_MEMORY_KEY = "glossa-agent-memory-global-v1";
export const PROJECT_MEMORY_PREFIX = "glossa-agent-memory-project-v1:";
export const MEMORY_CHANGED_EVENT = "glossa-memory-changed";

const MAX_ITEMS_PER_SCOPE = 100;
const MAX_TITLE_LEN = 120;
const MAX_CONTENT_LEN = 2000;

function projectMemoryKey(projectPath: string): string {
  return `${PROJECT_MEMORY_PREFIX}${encodeURIComponent(projectPath)}`;
}

function storageKeyFor(scope: MemoryScope, projectPath?: string | null): string | null {
  if (scope === "global") return GLOBAL_MEMORY_KEY;
  if (!projectPath?.trim()) return null;
  return projectMemoryKey(projectPath.trim());
}

function isCategory(value: unknown): value is MemoryCategory {
  return (
    value === "background" || value === "current_work" || value === "preference" || value === "fact"
  );
}

function normalizeItem(raw: unknown, scope: MemoryScope): MemoryItem | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : "";
  const title = typeof item.title === "string" ? item.title.trim().slice(0, MAX_TITLE_LEN) : "";
  const content =
    typeof item.content === "string" ? item.content.trim().slice(0, MAX_CONTENT_LEN) : "";
  if (!id || (!title && !content)) return null;
  return {
    id,
    scope,
    category: isCategory(item.category) ? item.category : "fact",
    title: title || content.slice(0, 60),
    content,
    enabled: item.enabled !== false,
    updatedAt:
      typeof item.updatedAt === "number" && Number.isFinite(item.updatedAt)
        ? item.updatedAt
        : Date.now(),
  };
}

function notifyMemoryChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(MEMORY_CHANGED_EVENT));
  }
}

function readScope(scope: MemoryScope, projectPath?: string | null): MemoryItem[] {
  const key = storageKeyFor(scope, projectPath);
  if (!key) return [];
  try {
    const parsed: unknown = JSON.parse(appStorage.getItem(key) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => normalizeItem(entry, scope))
      .filter((entry): entry is MemoryItem => entry !== null)
      .slice(0, MAX_ITEMS_PER_SCOPE);
  } catch {
    return [];
  }
}

function writeScope(scope: MemoryScope, items: readonly MemoryItem[], projectPath?: string | null) {
  const key = storageKeyFor(scope, projectPath);
  if (!key) return;
  try {
    appStorage.setItem(key, JSON.stringify(items.slice(0, MAX_ITEMS_PER_SCOPE)));
    notifyMemoryChanged();
  } catch {}
}

export function listMemories(scope: MemoryScope, projectPath?: string | null): MemoryItem[] {
  return readScope(scope, projectPath).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function listAllMemories(projectPath?: string | null): MemoryItem[] {
  return [...listMemories("global"), ...(projectPath ? listMemories("project", projectPath) : [])];
}

export function addMemory(
  input: {
    scope: MemoryScope;
    category: MemoryCategory;
    title: string;
    content: string;
    enabled?: boolean;
  },
  projectPath?: string | null,
): MemoryItem | null {
  const scope: MemoryScope = input.scope === "project" && projectPath ? "project" : "global";
  const title = input.title.trim().slice(0, MAX_TITLE_LEN);
  const content = input.content.trim().slice(0, MAX_CONTENT_LEN);
  if (!title && !content) return null;
  const created: MemoryItem = {
    id: `mem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    scope,
    category: isCategory(input.category) ? input.category : "fact",
    title: title || content.slice(0, 60),
    content,
    enabled: input.enabled !== false,
    updatedAt: Date.now(),
  };
  const existing = readScope(scope, projectPath);
  writeScope(scope, [created, ...existing], projectPath);
  return created;
}

export function updateMemory(
  id: string,
  scope: MemoryScope,
  patch: Partial<Pick<MemoryItem, "category" | "title" | "content" | "enabled">>,
  projectPath?: string | null,
): MemoryItem | null {
  const items = readScope(scope, projectPath);
  let updated: MemoryItem | null = null;
  const next = items.map((item) => {
    if (item.id !== id) return item;
    updated = {
      ...item,
      category: patch.category && isCategory(patch.category) ? patch.category : item.category,
      title:
        patch.title !== undefined
          ? patch.title.trim().slice(0, MAX_TITLE_LEN) || item.title
          : item.title,
      content:
        patch.content !== undefined ? patch.content.trim().slice(0, MAX_CONTENT_LEN) : item.content,
      enabled: patch.enabled !== undefined ? patch.enabled : item.enabled,
      updatedAt: Date.now(),
    };
    return updated;
  });
  if (!updated) return null;
  writeScope(scope, next, projectPath);
  return updated;
}

export function deleteMemory(id: string, scope: MemoryScope, projectPath?: string | null): boolean {
  const items = readScope(scope, projectPath);
  const next = items.filter((item) => item.id !== id);
  if (next.length === items.length) return false;
  writeScope(scope, next, projectPath);
  return true;
}

/** Applies a structured memory action proposed by an agent (supports id or title matching). */
export function applyMemoryAction(
  action: MemoryAction,
  projectPath?: string | null,
): { ok: boolean; item?: MemoryItem } {
  const scope: MemoryScope = action.scope === "project" && projectPath ? "project" : "global";
  if (action.op === "add") {
    const created = addMemory(
      {
        scope,
        category: action.category,
        title: action.title,
        content: action.content,
      },
      projectPath,
    );
    return { ok: Boolean(created), item: created ?? undefined };
  }
  const existing = readScope(scope, projectPath);
  const target = existing.find(
    (item) =>
      (action.id && item.id === action.id) ||
      (action.title && item.title.toLowerCase() === action.title.trim().toLowerCase()),
  );
  if (action.op === "delete") {
    if (!target) return { ok: false };
    return { ok: deleteMemory(target.id, scope, projectPath) };
  }
  if (!target) {
    // Upsert behavior if updating a memory that doesn't exist yet.
    const created = addMemory(
      {
        scope,
        category: action.category ?? "fact",
        title: action.title,
        content: action.content,
      },
      projectPath,
    );
    return { ok: Boolean(created), item: created ?? undefined };
  }
  const updated = updateMemory(
    target.id,
    scope,
    {
      category: action.category,
      title: action.title,
      content: action.content,
    },
    projectPath,
  );
  return { ok: Boolean(updated), item: updated ?? undefined };
}

/** Parses a `glossa-memory` fenced JSON block emitted by an agent into validated actions. */
export function parseMemoryActions(raw: string): MemoryAction[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    const actions: MemoryAction[] = [];
    for (const entry of list) {
      if (!entry || typeof entry !== "object") continue;
      const obj = entry as Record<string, unknown>;
      const op = obj.op;
      const scope: MemoryScope = obj.scope === "project" ? "project" : "global";
      const category: MemoryCategory = isCategory(obj.category) ? obj.category : "fact";
      const id = typeof obj.id === "string" ? obj.id.trim() : undefined;
      const title = typeof obj.title === "string" ? obj.title.trim() : "";
      const content = typeof obj.content === "string" ? obj.content.trim() : "";
      if (op === "add" && (title || content)) {
        actions.push({ op: "add", scope, category, title: title || content.slice(0, 60), content });
      } else if (op === "update" && (id || title) && content) {
        actions.push({ op: "update", id, scope, category, title, content });
      } else if (op === "delete" && (id || title)) {
        actions.push({ op: "delete", id, scope, title });
      }
    }
    return actions;
  } catch {
    return [];
  }
}

/**
 * Formats active Global + Project memories and Glossa's structured interactive block conventions
 * (`glossa-papers` and `glossa-memory`) so both Glossa Agent and ACP agents share them seamlessly.
 */
export function buildSharedMemoryPrompt(projectPath?: string | null): string {
  const globalItems = listMemories("global").filter((item) => item.enabled);
  const projectItems = projectPath
    ? listMemories("project", projectPath).filter((item) => item.enabled)
    : [];

  const formatList = (items: readonly MemoryItem[]) =>
    items
      .map((item) => `- [${item.id}] (${item.category}) ${item.title}: ${item.content}`)
      .join("\n");

  const sections: string[] = [];
  if (globalItems.length || projectItems.length) {
    sections.push("User Memory (authoritative background & active work across sessions):");
    if (globalItems.length) {
      sections.push(`Global memory:\n${formatList(globalItems)}`);
    }
    if (projectItems.length) {
      sections.push(`Current project memory:\n${formatList(projectItems)}`);
    }
  }

  sections.push(
    [
      "Glossa interactive blocks (supported in both Glossa Agent and ACP chat):",
      '1. When the user asks to remember, update, or forget background/preferences/current-work facts, emit a fenced ```glossa-memory JSON block with one action or an array of actions: {"op":"add"|"update"|"delete","scope":"global"|"project","category":"background"|"current_work"|"preference"|"fact","id":"optional-existing-id","title":"short title","content":"concise detail"}. The UI lets the user apply it in one click.',
      '2. When recommending or listing discovered papers for the user to add to their library, emit a fenced ```glossa-papers JSON array where each item has {"title":"...","authors":["Family, Given"],"year":"2025","venue":"NeurIPS 2025","doi":"","arxiv":"2501.00001","url":"https://...","pdfUrl":"https://...","abstract":"optional short abstract"}. The UI renders checkboxes so the user can add selected papers (and download PDFs) directly into the library.',
    ].join("\n"),
  );

  return sections.join("\n\n");
}
