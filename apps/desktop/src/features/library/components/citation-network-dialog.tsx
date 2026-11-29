"use client";

import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { useI18n } from "@/features/i18n";
import type { PaperMetadata } from "../lib/bibtex";
import type { LibraryItem } from "../lib/library";
import type { CitationContext, OpenAlexWork } from "../lib/metadata";
import {
  type CitationNetwork,
  citationContexts,
  citationNetwork,
  libraryMatch,
} from "../lib/tracking";
import { LibraryDialog } from "./library-dialog";
import { type PaperEntry, PaperList } from "./paper-list";

type Props = {
  item: LibraryItem;
  items: readonly LibraryItem[];
  busy: boolean;
  onAdd: (metadata: PaperMetadata) => void;
  onClose: () => void;
};

type State =
  | { state: "loading" }
  | { state: "failed" | "unknown" }
  | { state: "done"; network: CitationNetwork };

const TABS = ["references", "citations", "contexts"] as const;

const entries = (works: readonly OpenAlexWork[]): PaperEntry[] =>
  works.map(({ id, metadata, citedBy, retracted }) => ({ id, metadata, citedBy, retracted }));

/** What a paper cites and what cites it, from OpenAlex, with one-click adding. */
export function CitationNetworkDialog({ item, items, busy, onAdd, onClose }: Props) {
  const { t, locale } = useI18n();
  const [result, setResult] = useState<State>({ state: "loading" });
  const [tab, setTab] = useState<(typeof TABS)[number]>("references");
  const [contexts, setContexts] = useState<CitationContext[] | "loading" | "failed" | null>(null);

  // Citation sentences come from Semantic Scholar, only when asked for.
  useEffect(() => {
    if (tab !== "contexts" || contexts !== null) return;
    setContexts("loading");
    citationContexts(item)
      .then(setContexts)
      .catch(() => setContexts("failed"));
  }, [tab, contexts, item]);

  useEffect(() => {
    let current = true;
    setResult({ state: "loading" });
    citationNetwork(item)
      .then((network) => {
        if (current) setResult(network ? { state: "done", network } : { state: "unknown" });
      })
      .catch(() => {
        if (current) setResult({ state: "failed" });
      });
    return () => {
      current = false;
    };
  }, [item]);

  const network = result.state === "done" ? result.network : null;
  const toolbar = network && (
    <div className="flex items-center gap-1">
      {TABS.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={tab === value}
          className={`rounded-md px-2 py-1 text-xs transition-colors duration-150 ${
            tab === value
              ? "bg-accent-hover text-accent"
              : "text-muted hover:bg-surface-secondary hover:text-foreground"
          }`}
          onClick={() => setTab(value)}
        >
          {value === "contexts"
            ? t("library.network.contexts")
            : t(`library.network.${value}`, { count: network[value].length })}
        </button>
      ))}
      <span className="ml-auto text-[11px] text-muted-foreground">
        {t("library.network.citedBy", {
          count: new Intl.NumberFormat(locale).format(network.work.citedBy),
        })}
      </span>
    </div>
  );

  return (
    <LibraryDialog
      title={t("library.network.title", { title: item.title || item.key })}
      toolbar={toolbar}
      onClose={onClose}
      footer={
        <span className="mr-auto text-[11px] text-muted-foreground">
          {t("library.network.source")}
        </span>
      }
    >
      {result.state === "loading" && (
        <p className="flex items-center justify-center gap-2 py-6 text-xs text-muted">
          <Spinner className="size-3.5" />
          {t("library.lookingUp")}
        </p>
      )}
      {result.state === "failed" && (
        <p className="rounded-md bg-error/10 px-3 py-2 text-xs text-error">
          {t("library.lookupFailed")}
        </p>
      )}
      {result.state === "unknown" && (
        <p className="py-6 text-center text-xs text-muted">{t("library.network.unknown")}</p>
      )}
      {network && tab === "contexts" && (
        <ContextList contexts={contexts} items={items} busy={busy} onAdd={onAdd} />
      )}
      {network && tab !== "contexts" && (
        <PaperList
          entries={entries(network[tab])}
          items={items}
          busy={busy}
          onAdd={onAdd}
          empty={t("library.network.empty")}
        />
      )}
    </LibraryDialog>
  );
}

function ContextList({
  contexts,
  items,
  busy,
  onAdd,
}: {
  contexts: CitationContext[] | "loading" | "failed" | null;
  items: readonly LibraryItem[];
  busy: boolean;
  onAdd: (metadata: PaperMetadata) => void;
}) {
  const { t } = useI18n();
  if (contexts === "loading" || contexts === null)
    return (
      <p className="flex items-center justify-center gap-2 py-6 text-xs text-muted">
        <Spinner className="size-3.5" />
        {t("library.lookingUp")}
      </p>
    );
  if (contexts === "failed")
    return (
      <p className="rounded-md bg-error/10 px-3 py-2 text-xs text-error">
        {t("library.lookupFailed")}
      </p>
    );
  if (!contexts.length)
    return <p className="py-6 text-center text-xs text-muted">{t("library.network.noContexts")}</p>;
  return (
    <ul className="space-y-3">
      {contexts.map(({ metadata, contexts: sentences, intents }) => (
        <li
          key={`${metadata.title}|${metadata.year}`}
          className="rounded-md border border-border p-2.5"
        >
          <div className="flex items-start gap-2">
            <p className="font-reading min-w-0 flex-1 text-sm leading-snug">
              {metadata.title}
              <span className="ml-1.5 text-xs text-muted">
                {[metadata.authors[0]?.split(",")[0], metadata.year].filter(Boolean).join(", ")}
                {intents.length > 0 && ` · ${intents.join(", ")}`}
              </span>
            </p>
            {!libraryMatch(items, metadata) && (
              <button
                type="button"
                disabled={busy}
                className="btn btn-sm btn-secondary flex-shrink-0 disabled:opacity-50"
                aria-label={t("library.addPaper", { title: metadata.title })}
                onClick={() => onAdd(metadata)}
              >
                {t("library.add")}
              </button>
            )}
          </div>
          {sentences.map((sentence) => (
            <blockquote
              key={sentence}
              className="mt-1.5 select-text border-l-2 border-accent/30 pl-2 text-xs leading-relaxed text-foreground-secondary"
            >
              {sentence}
            </blockquote>
          ))}
        </li>
      ))}
    </ul>
  );
}
