"use client";

import {
  ArrowCounterClockwiseIcon,
  ArrowSquareOutIcon,
  CheckIcon,
  DotsThreeIcon,
  FileArrowUpIcon,
  LightbulbIcon,
  LinkIcon,
  MagnifyingGlassIcon,
  NotePencilIcon,
  PlusIcon,
  SparkleIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { type KeyboardEvent, useMemo, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/context-menu";
import { PanelEmpty } from "@/components/ui/panel-empty";
import { PanelAction, PanelHeader } from "@/components/ui/panel-header";
import { RowAction } from "@/components/ui/row-action";
import { ScrollArea } from "@/components/ui/scroll-area";
import { formatRelativeTime, useI18n } from "@/features/i18n";
import type { LibraryItem } from "@/features/library";
import { eventRow, isMenuKey, listRows, moveRowFocus } from "@/lib/list-navigation";
import { type InboxIdea, removeFromAppInbox, useAppInbox } from "../lib/app-inbox";
import { filterIdeas, type Idea, type IdeaStatus, ideaTags, ideaTitle } from "../lib/ideas";
import type { IdeasController } from "../lib/use-ideas";
import { PaperPicker } from "./paper-picker";

type Filter = IdeaStatus | "all";
const FILTERS: readonly Filter[] = ["inbox", "done", "all"];

function basename(path: string) {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function SidebarIdeasPanel({
  projectPath,
  controller,
  papers,
  captureKeys,
  onCapture,
  onOpenFile,
  onAskAgent,
  onError,
}: {
  projectPath: string | null;
  controller: IdeasController;
  papers: readonly LibraryItem[];
  /** The capture shortcut, formatted for the platform. */
  captureKeys?: string;
  onCapture: () => void;
  onOpenFile: (path: string) => void;
  onAskAgent: (prompt: string) => void;
  onError: (message: string) => void;
}) {
  const { t, locale } = useI18n();
  const inbox = useAppInbox();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("inbox");
  const [tag, setTag] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; idea: Idea } | null>(null);
  const [deleting, setDeleting] = useState<Idea | null>(null);
  const [deletingInbox, setDeletingInbox] = useState<InboxIdea | null>(null);
  const [linking, setLinking] = useState<Idea | null>(null);
  const list = useRef<HTMLElement>(null);
  const { ideas } = controller;
  const tags = useMemo(() => ideaTags(ideas).slice(0, 12), [ideas]);
  const shown = useMemo(
    () => filterIdeas(ideas, { query, status: filter, tag }),
    [ideas, query, filter, tag],
  );
  const inboxCount = ideas.filter((idea) => idea.status === "inbox").length;
  const title = t("workbench.views.ideas");

  const attempt = (task: Promise<unknown>) =>
    void task.catch((error: unknown) =>
      onError(t("ideas.errors.action", { error: String(error) })),
    );

  const menuItems = (idea: Idea): ContextMenuItem[] => [
    {
      label: t("ideas.actions.open"),
      icon: <ArrowSquareOutIcon className="size-4" />,
      keys: "↵",
      onClick: () => onOpenFile(idea.path),
    },
    ...(idea.source
      ? [
          {
            label: t("ideas.actions.openSource", { name: basename(idea.source.path) }),
            icon: <FileArrowUpIcon className="size-4" />,
            onClick: () => idea.source && onOpenFile(idea.source.path),
          },
        ]
      : []),
    {
      label: t(idea.status === "done" ? "ideas.actions.reopen" : "ideas.actions.done"),
      icon:
        idea.status === "done" ? (
          <ArrowCounterClockwiseIcon className="size-4" />
        ) : (
          <CheckIcon className="size-4" />
        ),
      separator: true,
      onClick: () => attempt(controller.setStatus(idea, idea.status === "done" ? "inbox" : "done")),
    },
    {
      label: t("ideas.actions.toNote"),
      icon: <NotePencilIcon className="size-4" />,
      onClick: () =>
        attempt(
          controller.toNote(idea).then((path) => {
            onOpenFile(path);
          }),
        ),
    },
    {
      label: t("ideas.actions.linkPaper"),
      icon: <LinkIcon className="size-4" />,
      disabled: papers.length === 0,
      onClick: () => setLinking(idea),
    },
    {
      label: t("ideas.actions.delete"),
      icon: <TrashIcon className="size-4" />,
      keys: "Del",
      danger: true,
      separator: true,
      onClick: () => setDeleting(idea),
    },
  ];

  const onListKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) return;
    const row = eventRow(event.target);
    const idea = shown.find((item) => item.path === row?.dataset.path);
    if (idea && isMenuKey(event)) {
      event.preventDefault();
      const box = row?.getBoundingClientRect();
      setMenu({ x: box?.left ?? 0, y: box?.bottom ?? 0, idea });
      return;
    }
    if (idea && event.key === "Enter") {
      event.preventDefault();
      onOpenFile(idea.path);
      return;
    }
    if (idea && (event.key === "Delete" || event.key === "Backspace")) {
      event.preventDefault();
      setDeleting(idea);
      return;
    }
    moveRowFocus(event);
  };

  const askAgent = () =>
    onAskAgent(t("ideas.agentPrompt", { count: inboxCount, folder: "ideas/" }));

  const header = (
    <PanelHeader title={title}>
      {projectPath && (
        <PanelAction
          label={t("ideas.actions.askAgent")}
          disabled={inboxCount === 0}
          onClick={askAgent}
        >
          <SparkleIcon className="size-4" aria-hidden="true" />
        </PanelAction>
      )}
      <PanelAction label={t("ideas.actions.capture")} keys={captureKeys} onClick={onCapture}>
        <PlusIcon className="size-4" aria-hidden="true" />
      </PanelAction>
    </PanelHeader>
  );

  const inboxRows = (
    <ul className="py-1">
      {inbox.map((item) => (
        <li key={item.id} className="list-row group flex items-start gap-2 px-3 py-1.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] text-foreground">{ideaTitle(item.text)}</p>
            <p className="truncate text-xs text-muted">
              {formatRelativeTime(item.created, locale, { style: "narrow" })}
            </p>
          </div>
          <span className="flex opacity-0 transition-opacity group-hover:opacity-100">
            <RowAction label={t("ideas.actions.delete")} onClick={() => setDeletingInbox(item)}>
              <TrashIcon className="size-3.5" aria-hidden="true" />
            </RowAction>
          </span>
        </li>
      ))}
    </ul>
  );

  const dialogs = (
    <>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems(menu.idea)}
          onClose={() => setMenu(null)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          danger
          title={t("ideas.delete.title")}
          message={t("ideas.delete.message", { name: deleting.title || basename(deleting.path) })}
          confirmLabel={t("ideas.actions.delete")}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            const idea = deleting;
            setDeleting(null);
            attempt(controller.remove(idea));
          }}
        />
      )}
      {deletingInbox && (
        <ConfirmDialog
          danger
          title={t("ideas.delete.title")}
          message={t("ideas.delete.messageDevice", { name: ideaTitle(deletingInbox.text) })}
          confirmLabel={t("ideas.actions.delete")}
          onCancel={() => setDeletingInbox(null)}
          onConfirm={() => {
            removeFromAppInbox(new Set([deletingInbox.id]));
            setDeletingInbox(null);
          }}
        />
      )}
      {linking && (
        <PaperPicker
          papers={papers}
          onClose={() => setLinking(null)}
          onPick={(paper) => {
            const idea = linking;
            setLinking(null);
            const line = `${t("ideas.file.paper")} ${paper.file ? `[[${paper.file}]] ` : ""}@${paper.key}`;
            attempt(controller.appendLine(idea, line));
          }}
        />
      )}
    </>
  );

  if (!projectPath) {
    return (
      <>
        {header}
        {inbox.length ? (
          <>
            <p className="border-b border-border px-3 py-2 text-xs leading-relaxed text-muted">
              {t("ideas.deviceInbox", { count: inbox.length })}
            </p>
            <ScrollArea className="min-h-0 flex-1" autoHide="leave">
              {inboxRows}
            </ScrollArea>
          </>
        ) : (
          <PanelEmpty
            icon={<LightbulbIcon className="size-7" />}
            title={t("ideas.empty.title")}
            description={t("ideas.empty.noProject")}
          >
            <EmptyAction keys={captureKeys} onClick={onCapture} />
          </PanelEmpty>
        )}
        {dialogs}
      </>
    );
  }

  return (
    <>
      {header}
      {inbox.length > 0 && (
        <div className="flex items-center gap-2 border-b border-border bg-surface-secondary px-3 py-2">
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted">
            {t("ideas.adopt.message", { count: inbox.length })}
          </p>
          <button
            type="button"
            className="btn btn-sm flex-shrink-0"
            onClick={() => attempt(controller.adoptInbox(inbox))}
          >
            {t("ideas.adopt.action")}
          </button>
        </div>
      )}
      {ideas.length === 0 ? (
        <PanelEmpty
          icon={<LightbulbIcon className="size-7" />}
          title={t("ideas.empty.title")}
          description={t("ideas.empty.description")}
        >
          <EmptyAction keys={captureKeys} onClick={onCapture} />
        </PanelEmpty>
      ) : (
        <>
          <div className="flex flex-col gap-1.5 border-b border-border px-3 py-2">
            <div className="relative">
              <MagnifyingGlassIcon
                aria-hidden="true"
                className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted"
              />
              <input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === "Escape") setQuery("");
                  else if (event.key === "ArrowDown" && list.current) {
                    const first = listRows(list.current)[0];
                    if (!first) return;
                    event.preventDefault();
                    first.focus();
                  }
                }}
                aria-label={t("ideas.search")}
                placeholder={t("ideas.search")}
                spellCheck={false}
                className="h-7 w-full rounded-md border border-border bg-background pl-7 pr-2 text-[13px] transition-colors duration-150 placeholder:text-muted-foreground focus:border-accent focus:outline-none"
              />
            </div>
            <div
              role="radiogroup"
              aria-label={t("ideas.filterLabel")}
              className="flex items-center gap-0.5 rounded-md bg-surface-secondary p-0.5"
            >
              {FILTERS.map((item) => (
                // biome-ignore lint/a11y/useSemanticElements: a segmented control, styled as buttons.
                <button
                  key={item}
                  type="button"
                  role="radio"
                  aria-checked={filter === item}
                  onClick={() => setFilter(item)}
                  className={`h-6 flex-1 rounded px-2 text-xs transition-colors duration-150 ${
                    filter === item
                      ? "bg-background font-medium text-foreground shadow-sm"
                      : "text-muted hover:text-foreground"
                  }`}
                >
                  {t(`ideas.filters.${item}`)}
                  {item === "inbox" && inboxCount > 0 && (
                    <span className="ml-1 tabular-nums text-muted">{inboxCount}</span>
                  )}
                </button>
              ))}
            </div>
            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {tags.map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={tag === item}
                    onClick={() => setTag((current) => (current === item ? null : item))}
                    className={`rounded px-1.5 py-0.5 text-[11px] transition-colors duration-150 ${
                      tag === item
                        ? "bg-accent-hover text-accent"
                        : "bg-surface-secondary text-muted hover:text-foreground"
                    }`}
                  >
                    #{item}
                  </button>
                ))}
              </div>
            )}
          </div>
          {shown.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-muted">{t("ideas.noMatches")}</p>
          ) : (
            <ScrollArea className="min-h-0 flex-1" autoHide="leave">
              <nav
                ref={list}
                aria-label={title}
                className="motion-rise py-1"
                onKeyDown={onListKeyDown}
              >
                <ul>
                  {shown.map((idea) => (
                    <li
                      key={idea.path}
                      className="list-row group relative flex items-start gap-2 px-3 py-1.5"
                    >
                      <button
                        type="button"
                        data-list-row
                        data-path={idea.path}
                        onClick={() => onOpenFile(idea.path)}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          setMenu({ x: event.clientX, y: event.clientY, idea });
                        }}
                        className="min-w-0 flex-1 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        <span
                          className={`block truncate text-[13px] ${
                            idea.status === "done" ? "text-muted line-through" : "text-foreground"
                          }`}
                        >
                          {idea.title || basename(idea.path)}
                        </span>
                        <span className="block truncate text-xs text-muted">
                          {[
                            idea.created
                              ? formatRelativeTime(idea.created, locale, { style: "narrow" })
                              : "",
                            idea.source ? basename(idea.source.path) : "",
                            idea.tags.map((item) => `#${item}`).join(" "),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </button>
                      <span className="flex flex-shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                        <RowAction
                          label={t(
                            idea.status === "done" ? "ideas.actions.reopen" : "ideas.actions.done",
                          )}
                          onClick={() =>
                            attempt(
                              controller.setStatus(idea, idea.status === "done" ? "inbox" : "done"),
                            )
                          }
                        >
                          {idea.status === "done" ? (
                            <ArrowCounterClockwiseIcon className="size-3.5" aria-hidden="true" />
                          ) : (
                            <CheckIcon className="size-3.5" aria-hidden="true" />
                          )}
                        </RowAction>
                        <RowAction
                          label={t("ideas.actions.more")}
                          onClick={() => {
                            const row = list.current?.querySelector(
                              `[data-path="${CSS.escape(idea.path)}"]`,
                            );
                            const box = row?.getBoundingClientRect();
                            setMenu({ x: box?.right ?? 0, y: box?.bottom ?? 0, idea });
                          }}
                        >
                          <DotsThreeIcon className="size-3.5" aria-hidden="true" />
                        </RowAction>
                      </span>
                    </li>
                  ))}
                </ul>
              </nav>
            </ScrollArea>
          )}
        </>
      )}
      {dialogs}
    </>
  );
}

function EmptyAction({ keys, onClick }: { keys?: string; onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button type="button" className="btn btn-sm mt-2 flex items-center gap-1.5" onClick={onClick}>
      <LightbulbIcon className="size-3.5" aria-hidden="true" />
      {t("ideas.actions.capture")}
      {keys && <kbd className="kbd-quiet">{keys}</kbd>}
    </button>
  );
}
