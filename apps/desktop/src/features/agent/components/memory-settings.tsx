"use client";

import {
  BrainIcon,
  CheckIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
  XIcon,
} from "@phosphor-icons/react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { SettingsSection } from "@/components/ui/settings-section";
import { useI18n } from "@/features/i18n";
import {
  addMemory,
  deleteMemory,
  listMemories,
  MEMORY_CATEGORIES,
  MEMORY_CHANGED_EVENT,
  type MemoryCategory,
  type MemoryItem,
  type MemoryScope,
  updateMemory,
} from "../lib/memory";

type Props = {
  projectPath?: string | null;
};

/** Full CRUD manager for Global and Project memories shared by Glossa Agent and ACP agents. */
export function MemorySettings({ projectPath }: Props) {
  const { t } = useI18n();
  const [scope, setScope] = useState<MemoryScope>("global");
  const [items, setItems] = useState<MemoryItem[]>(() => listMemories("global", projectPath));
  const [filterCategory, setFilterCategory] = useState<MemoryCategory | "all">("all");
  const [search, setSearch] = useState("");

  // Add form state
  const [adding, setAdding] = useState(false);
  const [newCategory, setNewCategory] = useState<MemoryCategory>("background");
  const [newTitle, setNewTitle] = useState("");
  const [newContent, setNewContent] = useState("");

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCategory, setEditCategory] = useState<MemoryCategory>("background");
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");

  const activeScope: MemoryScope = scope === "project" && projectPath ? "project" : "global";

  const reload = useCallback(() => {
    setItems(listMemories(activeScope, projectPath));
  }, [activeScope, projectPath]);

  useEffect(() => {
    reload();
    window.addEventListener(MEMORY_CHANGED_EVENT, reload);
    return () => window.removeEventListener(MEMORY_CHANGED_EVENT, reload);
  }, [reload]);

  const handleCreate = (event: FormEvent) => {
    event.preventDefault();
    if (!newTitle.trim() && !newContent.trim()) return;
    addMemory(
      {
        scope: activeScope,
        category: newCategory,
        title: newTitle,
        content: newContent,
      },
      projectPath,
    );
    setNewTitle("");
    setNewContent("");
    setAdding(false);
    reload();
  };

  const startEdit = (item: MemoryItem) => {
    setEditingId(item.id);
    setEditCategory(item.category);
    setEditTitle(item.title);
    setEditContent(item.content);
  };

  const commitEdit = (item: MemoryItem) => {
    updateMemory(
      item.id,
      item.scope,
      {
        category: editCategory,
        title: editTitle,
        content: editContent,
      },
      projectPath,
    );
    setEditingId(null);
    reload();
  };

  const visible = items.filter((item) => {
    if (filterCategory !== "all" && item.category !== filterCategory) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return item.title.toLowerCase().includes(q) || item.content.toLowerCase().includes(q);
  });

  return (
    <SettingsSection title={t("agent.memory.title")} description={t("agent.memory.description")}>
      <div className="space-y-3">
        {/* Scope tabs + Add button */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <fieldset
            aria-label={t("agent.memory.scope")}
            className="flex rounded-md bg-surface-secondary p-0.5"
          >
            <button
              type="button"
              aria-pressed={activeScope === "global"}
              className={`rounded px-2.5 py-1 text-xs transition-colors duration-150 ${
                activeScope === "global"
                  ? "bg-background font-medium text-foreground shadow-sm"
                  : "text-muted hover:text-foreground"
              }`}
              onClick={() => setScope("global")}
            >
              {t("agent.memory.scopes.global")}
            </button>
            <button
              type="button"
              disabled={!projectPath}
              aria-pressed={activeScope === "project"}
              className={`rounded px-2.5 py-1 text-xs transition-colors duration-150 disabled:opacity-40 ${
                activeScope === "project"
                  ? "bg-background font-medium text-foreground shadow-sm"
                  : "text-muted hover:text-foreground"
              }`}
              onClick={() => setScope("project")}
            >
              {t("agent.memory.scopes.project")}
            </button>
          </fieldset>

          <button
            type="button"
            className="btn btn-sm btn-primary flex items-center gap-1"
            onClick={() => setAdding((open) => !open)}
          >
            <PlusIcon aria-hidden="true" className="size-3.5" />
            {t("agent.memory.add")}
          </button>
        </div>

        {/* Add form */}
        {adding && (
          <form
            onSubmit={handleCreate}
            className="motion-fade space-y-2.5 rounded-lg border border-border bg-surface-secondary/50 p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={newCategory}
                aria-label={t("agent.memory.category")}
                onChange={(event) => setNewCategory(event.target.value as MemoryCategory)}
                className="settings-control h-8 text-xs"
              >
                {MEMORY_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {t(`agent.memory.categories.${category}`)}
                  </option>
                ))}
              </select>
              <input
                value={newTitle}
                onChange={(event) => setNewTitle(event.target.value)}
                aria-label={t("agent.memory.titleLabel")}
                placeholder={t("agent.memory.titlePlaceholder")}
                className="settings-control h-8 min-w-0 flex-1 text-xs"
              />
            </div>
            <textarea
              value={newContent}
              onChange={(event) => setNewContent(event.target.value)}
              rows={3}
              aria-label={t("agent.memory.contentLabel")}
              placeholder={t("agent.memory.contentPlaceholder")}
              className="settings-control w-full resize-y py-2 text-xs"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => setAdding(false)}
              >
                {t("common.cancel")}
              </button>
              <button
                type="submit"
                disabled={!newTitle.trim() && !newContent.trim()}
                className="btn btn-sm btn-primary disabled:opacity-50"
              >
                {t("common.save")}
              </button>
            </div>
          </form>
        )}

        {/* Filter bar */}
        {items.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label={t("agent.memory.search")}
              placeholder={t("agent.memory.search")}
              className="settings-control h-7 min-w-[160px] flex-1 text-xs"
            />
            <div className="flex flex-wrap gap-1">
              {(["all", ...MEMORY_CATEGORIES] as const).map((category) => (
                <button
                  key={category}
                  type="button"
                  aria-pressed={filterCategory === category}
                  onClick={() => setFilterCategory(category)}
                  className={`rounded-md px-2 py-0.5 text-[11px] transition-colors duration-150 ${
                    filterCategory === category
                      ? "bg-accent-hover font-medium text-accent"
                      : "bg-surface-secondary text-muted hover:text-foreground"
                  }`}
                >
                  {category === "all"
                    ? t("agent.memory.allCategories")
                    : t(`agent.memory.categories.${category}`)}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Memory list */}
        {visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border py-6 text-center">
            <BrainIcon aria-hidden="true" className="size-5 text-muted-foreground" />
            <p className="text-xs text-muted">{t("agent.memory.empty")}</p>
          </div>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-background">
            {visible.map((item) => {
              const isEditing = editingId === item.id;
              return (
                <li key={item.id} className="px-3 py-2.5">
                  {isEditing ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={editCategory}
                          aria-label={t("agent.memory.category")}
                          onChange={(event) =>
                            setEditCategory(event.target.value as MemoryCategory)
                          }
                          className="settings-control h-7 text-xs"
                        >
                          {MEMORY_CATEGORIES.map((category) => (
                            <option key={category} value={category}>
                              {t(`agent.memory.categories.${category}`)}
                            </option>
                          ))}
                        </select>
                        <input
                          value={editTitle}
                          onChange={(event) => setEditTitle(event.target.value)}
                          aria-label={t("agent.memory.titleLabel")}
                          className="settings-control h-7 min-w-0 flex-1 text-xs"
                        />
                      </div>
                      <textarea
                        value={editContent}
                        onChange={(event) => setEditContent(event.target.value)}
                        rows={3}
                        aria-label={t("agent.memory.contentLabel")}
                        className="settings-control w-full resize-y py-1.5 text-xs"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary flex items-center gap-1"
                          onClick={() => setEditingId(null)}
                        >
                          <XIcon aria-hidden="true" className="size-3" />
                          {t("common.cancel")}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary flex items-center gap-1"
                          onClick={() => commitEdit(item)}
                        >
                          <CheckIcon aria-hidden="true" className="size-3" />
                          {t("common.save")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        aria-label={t("agent.memory.toggle", { title: item.title })}
                        onChange={(event) => {
                          updateMemory(
                            item.id,
                            item.scope,
                            { enabled: event.target.checked },
                            projectPath,
                          );
                          reload();
                        }}
                        className="mt-1 size-3.5 flex-shrink-0 cursor-pointer accent-accent"
                      />
                      <div
                        className={`min-w-0 flex-1 space-y-0.5 ${item.enabled ? "" : "opacity-50"}`}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-medium text-foreground">{item.title}</span>
                          <span className="rounded bg-surface-secondary px-1.5 py-px text-[10px] text-muted">
                            {t(`agent.memory.categories.${item.category}`)}
                          </span>
                        </div>
                        {item.content && (
                          <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted">
                            {item.content}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          aria-label={t("agent.memory.edit")}
                          className="rounded p-1 text-muted transition-colors duration-150 hover:bg-surface-secondary hover:text-foreground"
                          onClick={() => startEdit(item)}
                        >
                          <PencilSimpleIcon aria-hidden="true" className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={t("common.remove")}
                          className="rounded p-1 text-muted transition-colors duration-150 hover:bg-error/10 hover:text-error"
                          onClick={() => {
                            deleteMemory(item.id, item.scope, projectPath);
                            reload();
                          }}
                        >
                          <TrashIcon aria-hidden="true" className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SettingsSection>
  );
}
