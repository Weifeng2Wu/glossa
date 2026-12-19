"use client";

import { FilePdfIcon, FileTextIcon } from "@phosphor-icons/react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/features/i18n";
import type { LibraryItem } from "@/features/library";

const LIMIT = 50;

function matches(item: LibraryItem, terms: string[]) {
  const text = `${item.title} ${item.key} ${item.authors.join(" ")} ${item.year}`.toLowerCase();
  return terms.every((term) => text.includes(term));
}

/** Picks a library entry to link an idea to. */
export function PaperPicker({
  papers,
  onPick,
  onClose,
}: {
  papers: readonly LibraryItem[];
  onPick: (paper: LibraryItem) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    return papers.filter((item) => matches(item, terms)).slice(0, LIMIT);
  }, [papers, query]);
  const active = Math.min(index, Math.max(rows.length - 1, 0));
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll whenever the active row changes.
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return createPortal(
    <div
      className="fixed inset-0 z-[10001] flex justify-center px-4 pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-label={t("ideas.actions.linkPaper")}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("common.close")}
        className="motion-fade absolute inset-0 cursor-default bg-black/25"
        onClick={onClose}
      />
      <div className="motion-pop relative flex max-h-[min(26rem,70vh)] w-full max-w-lg flex-col self-start overflow-hidden rounded-lg border border-border bg-background shadow-2xl">
        <input
          // biome-ignore lint/a11y/noAutofocus: the picker exists to be typed into.
          autoFocus
          value={query}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={rows[active] ? `${listId}-${active}` : undefined}
          aria-label={t("ideas.pickPaper")}
          placeholder={t("ideas.pickPaper")}
          spellCheck={false}
          className="h-11 border-b border-border bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground"
          onChange={(event) => {
            setQuery(event.target.value);
            setIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const step = event.key === "ArrowDown" ? 1 : -1;
              if (rows.length) setIndex((active + step + rows.length) % rows.length);
            } else if (event.key === "Enter") {
              event.preventDefault();
              const row = rows[active];
              if (row) onPick(row);
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              onClose();
            }
          }}
        />
        <div ref={list} id={listId} role="listbox" className="min-h-0 flex-1 overflow-y-auto py-1">
          {rows.length === 0 && (
            <p className="px-4 py-6 text-center text-xs text-muted">{t("ideas.noPapers")}</p>
          )}
          {rows.map((item, position) => {
            const Icon = item.file ? FilePdfIcon : FileTextIcon;
            return (
              // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the input; rows are reached with the arrow keys.
              <div
                key={`${item.source}:${item.key}`}
                id={`${listId}-${position}`}
                role="option"
                aria-selected={position === active}
                data-active={position === active}
                className="list-row mx-1 flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5"
                onPointerMove={() => position !== active && setIndex(position)}
                onClick={() => onPick(item)}
                onKeyDown={() => {}}
              >
                <Icon className="size-4 flex-shrink-0 text-muted" aria-hidden="true" />
                <span className="font-reading min-w-0 flex-1 truncate text-[13px]">
                  {item.title || item.key}
                </span>
                <span className="max-w-[35%] flex-shrink-0 truncate text-xs text-muted">
                  {[item.authors[0], item.year].filter(Boolean).join(" · ")}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
