"use client";

import { ArrowClockwiseIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { PanelAction } from "@/components/ui/panel-header";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/features/i18n";
import type { PaperMetadata } from "../lib/bibtex";
import type { LibraryItem } from "../lib/library";
import {
  FEED_SOURCES,
  type FeedEntry,
  type FeedSource,
  fetchFeed,
  type LiteratureFeed,
  markSeen,
  storedFeeds,
  storeFeeds,
} from "../lib/tracking";
import { LibraryDialog } from "./library-dialog";
import { PaperList } from "./paper-list";

type Props = {
  projectPath: string;
  items: readonly LibraryItem[];
  busy: boolean;
  onAdd: (metadata: PaperMetadata) => void;
  onClose: () => void;
};

type Shown = { state: "idle" | "loading" | "failed" } | { state: "done"; entries: FeedEntry[] };

/** Saved searches on arXiv and OpenAlex that show what was published since the last look. */
export function FeedsDialog({ projectPath, items, busy, onAdd, onClose }: Props) {
  const { t } = useI18n();
  const [feeds, setFeeds] = useState(() => storedFeeds(projectPath));
  const [selected, setSelected] = useState<string | null>(feeds[0]?.id ?? null);
  const [shown, setShown] = useState<Shown>({ state: "idle" });
  const [source, setSource] = useState<FeedSource>("arxiv");
  const [query, setQuery] = useState("");

  const update = useCallback(
    (next: LiteratureFeed[]) => {
      setFeeds(next);
      storeFeeds(projectPath, next);
    },
    [projectPath],
  );

  const check = useCallback(
    (target: LiteratureFeed) => {
      setShown({ state: "loading" });
      fetchFeed(target)
        .then((entries) => {
          setShown({ state: "done", entries });
          // Re-read so a feed added meanwhile is not lost.
          update(
            storedFeeds(projectPath).map((candidate) =>
              candidate.id === target.id ? markSeen(candidate, entries) : candidate,
            ),
          );
        })
        .catch(() => setShown({ state: "failed" }));
    },
    [projectPath, update],
  );

  const select = (target: LiteratureFeed | undefined) => {
    setSelected(target?.id ?? null);
    if (target) check(target);
    else setShown({ state: "idle" });
  };

  // The first feed is checked when the dialog opens; later checks follow the user.
  const initial = useRef(feeds[0]);
  useEffect(() => {
    if (initial.current) check(initial.current);
  }, [check]);

  const add = (event: FormEvent) => {
    event.preventDefault();
    const text = query.trim();
    if (!text) return;
    const created: LiteratureFeed = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      name: text,
      source,
      query: text,
      seen: [],
    };
    update([...feeds, created]);
    setQuery("");
    select(created);
  };

  const remove = (target: LiteratureFeed) => {
    const next = feeds.filter((candidate) => candidate.id !== target.id);
    update(next);
    if (selected === target.id) select(next[0]);
  };

  const fresh = shown.state === "done" ? shown.entries.filter((entry) => entry.fresh).length : 0;

  return (
    <LibraryDialog
      title={t("library.feeds.title")}
      onClose={onClose}
      toolbar={
        <form className="flex items-center gap-2" onSubmit={add}>
          <fieldset
            aria-label={t("library.feeds.source")}
            className="flex rounded-md bg-surface-secondary p-0.5"
          >
            {FEED_SOURCES.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={source === value}
                className={`rounded px-2 py-0.5 text-xs transition-colors duration-150 ${
                  source === value
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted hover:text-foreground"
                }`}
                onClick={() => setSource(value)}
              >
                {t(`library.feeds.sources.${value}`)}
              </button>
            ))}
          </fieldset>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={t("library.feeds.query")}
            placeholder={t(`library.feeds.placeholder.${source}`)}
            className="settings-control h-7 min-w-0 flex-1 text-[13px]"
          />
          <button
            type="submit"
            disabled={!query.trim()}
            className="btn btn-sm btn-primary flex items-center gap-1 disabled:opacity-50"
          >
            <PlusIcon aria-hidden="true" className="size-3.5" />
            {t("library.feeds.add")}
          </button>
        </form>
      }
      footer={
        <span className="mr-auto text-[11px] text-muted-foreground">
          {shown.state === "done" && t("library.feeds.freshCount", { count: fresh })}
        </span>
      }
    >
      {feeds.length === 0 ? (
        <p className="py-6 text-center text-xs leading-relaxed text-muted">
          {t("library.feeds.empty")}
        </p>
      ) : (
        <div className="flex gap-4">
          <ul aria-label={t("library.feeds.list")} className="w-44 flex-shrink-0 space-y-0.5">
            {feeds.map((candidate) => (
              <li key={candidate.id} className="group flex items-center">
                <Tooltip
                  label={`${t(`library.feeds.sources.${candidate.source}`)}: ${candidate.query}`}
                  className="min-w-0 flex-1"
                >
                  <button
                    type="button"
                    aria-current={candidate.id === selected ? "true" : undefined}
                    className={`w-full truncate rounded-md px-2 py-1 text-left text-[13px] transition-colors duration-150 ${
                      candidate.id === selected
                        ? "bg-accent-hover text-accent"
                        : "text-foreground hover:bg-surface-secondary"
                    }`}
                    onClick={() => select(candidate)}
                  >
                    {candidate.name}
                  </button>
                </Tooltip>
                <span className="flex opacity-0 transition-opacity duration-100 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100">
                  {candidate.id === selected && (
                    <PanelAction label={t("common.refresh")} onClick={() => check(candidate)}>
                      <ArrowClockwiseIcon aria-hidden="true" className="size-3.5" />
                    </PanelAction>
                  )}
                  <PanelAction label={t("library.feeds.remove")} onClick={() => remove(candidate)}>
                    <TrashIcon aria-hidden="true" className="size-3.5" />
                  </PanelAction>
                </span>
              </li>
            ))}
          </ul>
          <div className="min-w-0 flex-1">
            {shown.state === "loading" && (
              <p className="flex items-center justify-center gap-2 py-6 text-xs text-muted">
                <Spinner className="size-3.5" />
                {t("library.lookingUp")}
              </p>
            )}
            {shown.state === "failed" && (
              <p className="rounded-md bg-error/10 px-3 py-2 text-xs text-error">
                {t("library.lookupFailed")}
              </p>
            )}
            {shown.state === "done" && (
              <PaperList
                entries={shown.entries}
                items={items}
                busy={busy}
                onAdd={onAdd}
                empty={t("library.noMatches")}
              />
            )}
          </div>
        </div>
      )}
    </LibraryDialog>
  );
}
