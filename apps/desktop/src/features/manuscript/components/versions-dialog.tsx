"use client";

import { invoke } from "@tauri-apps/api/core";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Spinner } from "@/components/ui/spinner";
import { useModalDialog } from "@/components/ui/use-modal-dialog";
import { useI18n } from "@/features/i18n";
import { pathSync } from "@/lib/path";
import type { GitLogEntry } from "@/types/git";
import { type ParagraphDiff, proseDiff } from "../lib/prose-diff";

type Props = {
  projectPath: string;
  path: string;
  /** The manuscript as it is now, including unsaved edits. */
  text: string;
  onClose: () => void;
};

const ADDED = "rounded-sm bg-success/15 text-foreground";
const REMOVED = "rounded-sm bg-error/15 text-muted line-through";

function Paragraph({ paragraph }: { paragraph: ParagraphDiff }) {
  if (paragraph.kind === "changed")
    return (
      <p className="whitespace-pre-wrap border-l-2 border-warning pl-3">
        {paragraph.parts.map((part, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: parts are rebuilt as a whole and never reordered.
            key={index}
            className={
              part.kind === "added" ? ADDED : part.kind === "removed" ? REMOVED : undefined
            }
          >
            {part.text}
          </span>
        ))}
      </p>
    );
  const style =
    paragraph.kind === "added"
      ? `border-l-2 border-success pl-3 ${ADDED}`
      : paragraph.kind === "removed"
        ? `border-l-2 border-error pl-3 ${REMOVED}`
        : "pl-3.5 text-muted";
  return <p className={`whitespace-pre-wrap ${style}`}>{paragraph.text}</p>;
}

/** Compares the manuscript with any committed version, paragraph by paragraph. */
export function VersionsDialog({ projectPath, path, text, onClose }: Props) {
  const { t, locale } = useI18n();
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useModalDialog<HTMLDivElement>({
    onCancel: onClose,
    initialFocus: closeRef,
  });
  const [history, setHistory] = useState<GitLogEntry[] | "loading" | "failed">("loading");
  const [selected, setSelected] = useState<string | null>(null);
  const [version, setVersion] = useState<string | "loading" | "failed" | null>(null);

  useEffect(() => {
    let current = true;
    invoke<GitLogEntry[]>("git_file_history", { dir: projectPath, file: path, limit: 100 })
      .then((entries) => {
        if (!current) return;
        setHistory(entries);
        setSelected(entries[0]?.hash ?? null);
      })
      .catch(() => current && setHistory("failed"));
    return () => {
      current = false;
    };
  }, [projectPath, path]);

  useEffect(() => {
    if (!selected) return;
    let current = true;
    setVersion("loading");
    invoke<string>("git_show_file", { dir: projectPath, revision: selected, file: path })
      .then((content) => current && setVersion(content))
      // A commit from before the file existed under this name has no such path.
      .catch(() => current && setVersion("failed"));
    return () => {
      current = false;
    };
  }, [projectPath, path, selected]);

  const diff = useMemo(
    () =>
      typeof version === "string" && version !== "loading" && version !== "failed"
        ? proseDiff(version, text)
        : null,
    [version, text],
  );
  const changed = diff?.filter((paragraph) => paragraph.kind !== "same").length ?? 0;
  const date = (value: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
      new Date(value),
    );

  // Unchanged runs collapse to a single line so the edits stand out.
  const blocks: (ParagraphDiff | { kind: "skip"; count: number })[] = [];
  for (const paragraph of diff ?? []) {
    const last = blocks.at(-1);
    if (paragraph.kind === "same" && last?.kind === "skip") last.count += 1;
    else blocks.push(paragraph.kind === "same" ? { kind: "skip", count: 1 } : paragraph);
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("common.cancel")}
        className="absolute inset-0 cursor-default bg-black/45"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="motion-pop relative z-10 mx-4 flex h-[80vh] w-full max-w-5xl flex-col rounded-lg border border-border bg-background text-foreground shadow-2xl"
      >
        <div className="border-b border-border px-5 py-4">
          <h3 id={titleId} className="truncate text-sm font-medium">
            {t("manuscript.versions.title", { file: pathSync.basename(path) })}
          </h3>
          {diff && (
            <p className="mt-1 text-xs text-muted">
              {t("manuscript.versions.summary", { count: changed })}
            </p>
          )}
        </div>
        <div className="flex min-h-0 flex-1">
          <ul
            aria-label={t("manuscript.versions.list")}
            className="w-64 flex-shrink-0 overflow-y-auto border-r border-border p-2"
          >
            {history === "loading" && (
              <li className="flex justify-center py-4">
                <Spinner className="size-4" />
              </li>
            )}
            {history === "failed" && (
              <li className="p-2 text-xs text-error">{t("manuscript.versions.failed")}</li>
            )}
            {Array.isArray(history) && history.length === 0 && (
              <li className="p-2 text-xs text-muted">{t("manuscript.versions.none")}</li>
            )}
            {Array.isArray(history) &&
              history.map((entry) => (
                <li key={entry.hash}>
                  <button
                    type="button"
                    aria-current={entry.hash === selected ? "true" : undefined}
                    className={`w-full rounded-md px-2 py-1.5 text-left transition-colors duration-150 ${
                      entry.hash === selected ? "bg-accent-hover" : "hover:bg-surface-secondary"
                    }`}
                    onClick={() => setSelected(entry.hash)}
                  >
                    <span className="line-clamp-2 text-[13px]">{entry.message}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-muted">
                      {date(entry.date)} · {entry.author}
                    </span>
                  </button>
                </li>
              ))}
          </ul>
          <div className="font-reading min-w-0 flex-1 space-y-3 overflow-y-auto px-6 py-4 text-sm leading-relaxed">
            {version === "loading" && (
              <div className="flex justify-center py-6">
                <Spinner className="size-4" />
              </div>
            )}
            {version === "failed" && (
              <p className="text-xs text-muted">{t("manuscript.versions.missing")}</p>
            )}
            {diff && changed === 0 && (
              <p className="text-xs text-muted">{t("manuscript.versions.identical")}</p>
            )}
            {changed > 0 &&
              blocks.map((block, index) =>
                block.kind === "skip" ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: blocks are derived in order and rebuilt as a whole.
                  <p key={index} className="text-center text-[11px] text-muted-foreground">
                    {t("manuscript.versions.unchanged", { count: block.count })}
                  </p>
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: blocks are derived in order and rebuilt as a whole.
                  <Paragraph key={index} paragraph={block} />
                ),
              )}
          </div>
        </div>
        <div className="flex justify-end border-t border-border px-5 py-3">
          <button
            ref={closeRef}
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={onClose}
          >
            {t("common.close")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
