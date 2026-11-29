"use client";

import { ArrowsClockwiseIcon, PencilSimpleIcon, TrashIcon } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { useI18n } from "@/features/i18n";
import type { PaperMetadata } from "../lib/bibtex";
import type { HealthReport } from "../lib/health";
import type { LibraryItem } from "../lib/library";
import { publishedVersion } from "../lib/tracking";
import { LibraryDialog } from "./library-dialog";

type Props = {
  items: readonly LibraryItem[];
  check: () => Promise<HealthReport | null>;
  onEditEntry: (item: LibraryItem) => void;
  onRemove: (item: LibraryItem) => void;
  onReplace: (item: LibraryItem, metadata: PaperMetadata) => Promise<boolean>;
  onNewDocument?: () => void;
  onClose: () => void;
};

type Upgrade = { item: LibraryItem; published: PaperMetadata };
/** Semantic Scholar allows about one unauthenticated request per second. */
const LOOKUP_INTERVAL = 1100;

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section className="py-2">
      <h4 className="section-label mb-1.5 flex items-center gap-1.5">
        {title}
        <span className="tabular-nums text-muted-foreground">{count}</span>
      </h4>
      {children}
    </section>
  );
}

/** Library health: duplicates, missing fields, uncited entries and preprints since published. */
export function HealthDialog({
  items,
  check,
  onEditEntry,
  onRemove,
  onReplace,
  onNewDocument,
  onClose,
}: Props) {
  const { t } = useI18n();
  const [report, setReport] = useState<HealthReport | null | "loading">("loading");
  const [upgrades, setUpgrades] = useState<Upgrade[] | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  // Re-check whenever the library changes, e.g. after removing an entry from this list.
  const library = useMemo(() => ({ size: items.length, items }), [items]);
  useEffect(() => {
    let current = true;
    if (!library.size) return setReport(null);
    void check().then((result) => current && setReport(result));
    return () => {
      current = false;
    };
  }, [check, library]);

  const findPublished = async () => {
    const preprints = items.filter((item) => item.arxiv && !item.doi);
    const found: Upgrade[] = [];
    for (const [index, item] of preprints.entries()) {
      setProgress({ done: index, total: preprints.length });
      const published = await publishedVersion(item).catch(() => null);
      if (published) found.push({ item, published });
      if (index < preprints.length - 1)
        await new Promise((resolve) => setTimeout(resolve, LOOKUP_INTERVAL));
    }
    setProgress(null);
    setUpgrades(found);
  };

  const row = (item: LibraryItem, detail: ReactNode, actions: ReactNode) => (
    <li key={item.key} className="list-row flex items-start gap-2 rounded-md px-2 py-1.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px]">{item.title || item.key}</p>
        <p className="truncate text-[11px] text-muted">
          <span className="font-mono">{item.key}</span> · {detail}
        </p>
      </div>
      <div className="flex flex-shrink-0 gap-1">{actions}</div>
    </li>
  );
  const edit = (item: LibraryItem) => (
    <button
      type="button"
      className="btn btn-sm btn-secondary flex items-center gap-1"
      aria-label={t("library.editBibtexOf", { key: item.key })}
      onClick={() => {
        onClose();
        onEditEntry(item);
      }}
    >
      <PencilSimpleIcon aria-hidden="true" className="size-3.5" />
    </button>
  );
  const remove = (item: LibraryItem) => (
    <button
      type="button"
      className="btn btn-sm btn-secondary flex items-center gap-1 hover:text-error"
      aria-label={t("library.removeEntry", { key: item.key })}
      onClick={() => onRemove(item)}
    >
      <TrashIcon aria-hidden="true" className="size-3.5" />
    </button>
  );

  return (
    <LibraryDialog
      title={t("library.health.title")}
      onClose={onClose}
      footer={
        <button
          type="button"
          className="btn btn-sm btn-secondary mr-auto flex items-center gap-1.5 disabled:opacity-50"
          disabled={!!progress}
          onClick={() => void findPublished()}
        >
          {progress ? (
            <Spinner className="size-3.5" />
          ) : (
            <ArrowsClockwiseIcon aria-hidden="true" className="size-3.5" />
          )}
          {progress
            ? t("library.health.lookingUp", { current: progress.done + 1, total: progress.total })
            : t("library.health.findPublished")}
        </button>
      }
    >
      {report === "loading" ? (
        <p className="flex items-center justify-center gap-2 py-6 text-xs text-muted">
          <Spinner className="size-3.5" />
          {t("library.health.checking")}
        </p>
      ) : !report ? (
        <p className="py-6 text-center text-xs text-muted">{t("library.health.failed")}</p>
      ) : (
        <div className="divide-y divide-border">
          {upgrades && (
            <Section title={t("library.health.published")} count={upgrades.length}>
              {upgrades.length === 0 ? (
                <p className="px-2 text-xs text-muted">{t("library.health.noneFound")}</p>
              ) : (
                <ul>
                  {upgrades.map(({ item, published }) =>
                    row(
                      item,
                      [published.venue, published.year, published.doi].filter(Boolean).join(" · "),
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() =>
                          void onReplace(item, published).then(
                            (done) =>
                              done &&
                              setUpgrades(
                                (list) => list?.filter((entry) => entry.item !== item) ?? null,
                              ),
                          )
                        }
                      >
                        {t("library.health.usePublished")}
                      </button>,
                    ),
                  )}
                </ul>
              )}
            </Section>
          )}
          <Section title={t("library.health.duplicates")} count={report.duplicates.length}>
            {report.duplicates.length === 0 ? (
              <p className="px-2 text-xs text-muted">{t("library.health.allClear")}</p>
            ) : (
              report.duplicates.map((group) => (
                <ul
                  key={group.map((item) => item.key).join("|")}
                  className="mb-1.5 rounded-md border border-border"
                >
                  {group.map((item) =>
                    row(
                      item,
                      [item.year, item.doi || item.arxiv].filter(Boolean).join(" · "),
                      <>
                        {edit(item)}
                        {remove(item)}
                      </>,
                    ),
                  )}
                </ul>
              ))
            )}
          </Section>
          <Section title={t("library.health.incomplete")} count={report.incomplete.length}>
            {report.incomplete.length === 0 ? (
              <p className="px-2 text-xs text-muted">{t("library.health.allClear")}</p>
            ) : (
              <ul>
                {report.incomplete.map(({ item, fields }) =>
                  row(
                    item,
                    t("library.health.missing", {
                      fields: fields.map((field) => field.replace("|", "/")).join(", "),
                    }),
                    edit(item),
                  ),
                )}
              </ul>
            )}
          </Section>
          <Section title={t("library.health.unused")} count={report.unused?.length ?? 0}>
            {report.unused === null ? (
              <div className="flex items-center gap-3 px-2">
                <p className="text-xs text-muted">{t("library.health.noManuscripts")}</p>
                {onNewDocument && (
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary flex-shrink-0"
                    onClick={() => {
                      onClose();
                      onNewDocument();
                    }}
                  >
                    {t("library.health.newDocument")}
                  </button>
                )}
              </div>
            ) : report.unused.length === 0 ? (
              <p className="px-2 text-xs text-muted">{t("library.health.allClear")}</p>
            ) : (
              <ul>
                {report.unused.map((item) =>
                  row(
                    item,
                    [item.year, item.venue].filter(Boolean).join(" · "),
                    <>
                      {edit(item)}
                      {remove(item)}
                    </>,
                  ),
                )}
              </ul>
            )}
          </Section>
        </div>
      )}
    </LibraryDialog>
  );
}
