"use client";

import {
  ArrowSquareOutIcon,
  DotsThreeIcon,
  FilePdfIcon,
  FolderSimpleIcon,
  PaperclipIcon,
  QuotesIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/features/i18n";
import { type LibraryItem, referenceLinks } from "../lib/library";
import type { TrackedWork } from "../lib/tracking";
import { STATUS_DOT } from "./library-row";

type Props = {
  item: LibraryItem;
  /** The tag the list is filtered by, if any. */
  tag: string | null;
  /** Shortcut label for citing the current row. */
  citeKeys: string;
  /** Retraction status and citation count from the last check, if any. */
  tracked?: TrackedWork;
  /** The collection the list is filtered by, if any. */
  collection: string | null;
  onOpenFile: (path: string) => void;
  onCite: (item: LibraryItem) => void;
  onAttach: (item: LibraryItem) => void;
  onTag: (tag: string) => void;
  onCollection: (collection: string) => void;
  onMenu: (item: LibraryItem, x: number, y: number) => void;
};

const ACTION =
  "inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md border border-border px-2 text-xs text-foreground transition-colors duration-150 hover:border-border-dark hover:bg-surface-secondary";

function Action({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={ACTION} onClick={onClick}>
      {children}
    </button>
  );
}

function openExternal(url: string) {
  void import("@tauri-apps/plugin-shell").then(({ open }) => open(url));
}

/** The selected reference in full: title, every author, venue, links, tags and actions. */
export function LibraryDetails({
  item,
  tag,
  citeKeys,
  tracked,
  collection,
  onOpenFile,
  onCite,
  onAttach,
  onTag,
  onCollection,
  onMenu,
}: Props) {
  const { t, locale } = useI18n();
  const { file } = item;
  const links = referenceLinks(item);
  const published = [item.venue, item.year].filter(Boolean);

  return (
    <section
      aria-label={t("library.details")}
      className="motion-rise max-h-[46%] flex-shrink-0 overflow-y-auto border-t border-border bg-surface-secondary/40 px-3 py-3"
    >
      {tracked?.retracted && (
        <p
          role="alert"
          className="mb-2 flex items-start gap-1.5 rounded-md bg-error/10 px-2 py-1.5 text-xs leading-snug text-error"
        >
          <WarningIcon aria-hidden="true" className="mt-px size-3.5 flex-shrink-0" />
          {t("library.retractedNotice")}
        </p>
      )}
      <h3 className="font-reading select-text text-[15px] leading-snug text-foreground">
        {item.title || item.key}
      </h3>
      {item.authors.length > 0 && (
        <p className="mt-1.5 select-text text-xs leading-relaxed text-foreground/80">
          {item.authors.join(", ")}
        </p>
      )}
      <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs leading-relaxed text-muted">
        <span
          aria-hidden="true"
          className={`size-2 flex-shrink-0 rounded-full ${STATUS_DOT[item.status]}`}
        />
        <span>{t(`library.status.${item.status}`)}</span>
        {tracked && tracked.citedBy > 0 && (
          <span>
            ·{" "}
            {t("library.citedByCount", {
              count: new Intl.NumberFormat(locale).format(tracked.citedBy),
            })}
          </span>
        )}
      </p>
      {/* Venue and year get their own line, so a long venue never wraps behind a separator. */}
      {published.length > 0 && (
        <p className="mt-0.5 select-text text-xs leading-relaxed text-muted">
          {published.join(" · ")}
        </p>
      )}
      <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="select-text break-all font-mono text-[11px] text-muted">{item.key}</span>
        {links.map((link) => (
          <button
            key={link.kind}
            type="button"
            title={link.url}
            className="inline-flex max-w-full items-center gap-1 text-accent hover:underline"
            onClick={() => openExternal(link.url)}
          >
            <span className="truncate">{link.label}</span>
            <ArrowSquareOutIcon aria-hidden="true" className="size-3 flex-shrink-0" />
          </button>
        ))}
      </p>
      {item.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {item.tags.map((value) => (
            <button
              key={value}
              type="button"
              aria-label={t("library.filterByTag", { tag: value })}
              aria-pressed={tag?.toLowerCase() === value.toLowerCase()}
              className={`max-w-full truncate rounded-full px-2 py-0.5 text-[11px] transition-colors duration-150 ${
                tag?.toLowerCase() === value.toLowerCase()
                  ? "bg-accent-hover text-accent"
                  : "bg-surface-tertiary text-muted hover:text-foreground"
              }`}
              onClick={() => onTag(value)}
            >
              {value}
            </button>
          ))}
        </div>
      )}
      {item.collections.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {item.collections.map((value) => (
            <button
              key={value}
              type="button"
              aria-label={t("library.filterByCollection", { collection: value })}
              aria-pressed={collection?.toLowerCase() === value.toLowerCase()}
              className={`inline-flex max-w-full items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-[11px] transition-colors duration-150 ${
                collection?.toLowerCase() === value.toLowerCase()
                  ? "bg-accent-hover text-accent"
                  : "bg-surface-tertiary text-muted hover:text-foreground"
              }`}
              onClick={() => onCollection(value)}
            >
              <FolderSimpleIcon aria-hidden="true" className="size-3 flex-shrink-0" />
              <span className="truncate">{value}</span>
            </button>
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {file ? (
          <Action onClick={() => onOpenFile(file)}>
            <FilePdfIcon aria-hidden="true" className="size-3.5" />
            {t("library.openPdf")}
          </Action>
        ) : (
          <Action onClick={() => onAttach(item)}>
            <PaperclipIcon aria-hidden="true" className="size-3.5" />
            {t("library.attachPdf")}
          </Action>
        )}
        <Tooltip label={t("library.cite")} keys={citeKeys}>
          <Action onClick={() => onCite(item)}>
            <QuotesIcon aria-hidden="true" className="size-3.5" />
            {t("library.cite")}
          </Action>
        </Tooltip>
        <Tooltip label={t("library.moreActions")}>
          <button
            type="button"
            aria-label={t("library.moreActions")}
            className={`${ACTION} px-1.5`}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              onMenu(item, box.left, box.bottom + 4);
            }}
          >
            <DotsThreeIcon aria-hidden="true" weight="bold" className="size-4" />
          </button>
        </Tooltip>
      </div>
    </section>
  );
}
