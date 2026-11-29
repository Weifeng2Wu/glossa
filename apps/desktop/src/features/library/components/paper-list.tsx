"use client";

import { CheckIcon, PlusIcon, WarningIcon } from "@phosphor-icons/react";
import { useI18n } from "@/features/i18n";
import type { PaperMetadata } from "../lib/bibtex";
import type { LibraryItem } from "../lib/library";
import { libraryMatch } from "../lib/tracking";

export type PaperEntry = {
  id: string;
  metadata: PaperMetadata;
  /** Shown before the title, e.g. for papers new since the last check. */
  fresh?: boolean;
  citedBy?: number;
  retracted?: boolean;
};

type Props = {
  entries: readonly PaperEntry[];
  items: readonly LibraryItem[];
  busy: boolean;
  onAdd: (metadata: PaperMetadata) => void;
  empty: string;
};

/** Papers found online, each marked as in the library already or ready to add. */
export function PaperList({ entries, items, busy, onAdd, empty }: Props) {
  const { t, locale } = useI18n();
  if (!entries.length) return <p className="py-6 text-center text-xs text-muted">{empty}</p>;
  const number = new Intl.NumberFormat(locale);
  return (
    <ul className="-mx-2">
      {entries.map(({ id, metadata, fresh, citedBy, retracted }) => {
        const existing = libraryMatch(items, metadata);
        const byline = [
          metadata.authors.slice(0, 3).join("; ") + (metadata.authors.length > 3 ? " …" : ""),
          metadata.year,
          metadata.venue,
          citedBy ? t("library.citedByCount", { count: number.format(citedBy) }) : "",
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <li key={id} className="list-row flex items-start gap-3 rounded-md px-2 py-2">
            <div className="min-w-0 flex-1">
              <p className="font-reading text-sm leading-snug">
                {fresh && (
                  <span className="mr-1.5 rounded bg-accent-hover px-1 py-px align-middle text-[10px] font-medium text-accent">
                    {t("library.feeds.new")}
                  </span>
                )}
                {retracted && (
                  <span className="mr-1.5 inline-flex items-center gap-0.5 rounded bg-error/10 px-1 py-px align-middle text-[10px] font-medium text-error">
                    <WarningIcon aria-hidden="true" className="size-3" />
                    {t("library.retracted")}
                  </span>
                )}
                {metadata.title}
              </p>
              {byline && <p className="mt-0.5 truncate text-xs text-muted">{byline}</p>}
            </div>
            {existing ? (
              <span className="mt-0.5 inline-flex flex-shrink-0 items-center gap-1 text-xs text-muted">
                <CheckIcon aria-hidden="true" className="size-3.5" />
                {t("library.inLibrary")}
              </span>
            ) : (
              <button
                type="button"
                disabled={busy}
                className="btn btn-sm btn-secondary flex flex-shrink-0 items-center gap-1 disabled:opacity-50"
                aria-label={t("library.addPaper", { title: metadata.title })}
                onClick={() => onAdd(metadata)}
              >
                <PlusIcon aria-hidden="true" className="size-3.5" />
                {t("library.add")}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
