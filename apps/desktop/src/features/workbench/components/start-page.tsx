"use client";

import { FileArrowDownIcon, FilePdfIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useI18n } from "@/features/i18n";
import type { Paper } from "@/types/papers";
import { ActionCard } from "./action-card";

export type StartAction = {
  id: string;
  label: string;
  keys?: string;
  icon: ReactNode;
  run: () => void;
};

type Props = {
  projectName: string;
  /** Counts shown under the title. */
  references: number;
  /** What the user can do next, most useful first. */
  actions: readonly StartAction[];
  /** Papers still to read, in reading order. */
  queue: readonly Paper[];
  onOpenPaper: (paper: Paper) => void;
};

function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full bg-surface-secondary px-2.5 py-0.5 text-xs text-muted">
      {children}
    </span>
  );
}

/** Shown in the editor area while no document is open. */
export function StartPage({ projectName, references, actions, queue, onOpenPaper }: Props) {
  const { t } = useI18n();
  return (
    <div className="flex h-full w-full justify-center overflow-y-auto px-8 py-[8vh]">
      <div className="motion-rise w-full max-w-2xl">
        <h1 className="font-reading text-3xl leading-tight text-foreground">{projectName}</h1>
        <div className="mt-3 flex flex-wrap gap-2">
          <Chip>{t("workbench.start.references", { count: references })}</Chip>
          {queue.length > 0 && (
            <Chip>{t("workbench.start.queueCount", { count: queue.length })}</Chip>
          )}
        </div>

        <section className="mt-10 space-y-3">
          <h2 className="px-1 text-[13px] font-semibold text-foreground">
            {t("workbench.start.actions")}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {actions.map((action, index) => (
              <ActionCard
                key={action.id}
                index={index}
                primary={index === 0}
                icon={action.icon}
                label={action.label}
                keys={action.keys}
                onClick={action.run}
              />
            ))}
          </div>
        </section>

        <section className="mt-10 space-y-3">
          <h2 className="px-1 text-[13px] font-semibold text-foreground">
            {t("workbench.start.queue")}
          </h2>
          {queue.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-xs leading-relaxed text-muted">
              {t("workbench.start.queueEmpty")}
            </p>
          ) : (
            <ul className="settings-group">
              {queue.map((paper, index) => (
                <li
                  key={paper.key}
                  className="motion-stagger"
                  style={{ "--i": index + actions.length } as React.CSSProperties}
                >
                  <button
                    type="button"
                    onClick={() => onOpenPaper(paper)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-surface-secondary"
                  >
                    <span className="flex size-8 flex-shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-muted">
                      <FilePdfIcon className="size-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="font-reading block truncate text-sm text-foreground">
                        {paper.title || paper.key}
                      </span>
                      <span className="block truncate text-xs text-muted">
                        {[paper.authors[0], paper.year, paper.venue].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <p className="mt-10 flex items-center gap-2 rounded-xl border border-dashed border-border px-4 py-3 text-xs text-muted">
          <FileArrowDownIcon className="size-4 flex-shrink-0" aria-hidden="true" />
          {t("workbench.start.dropHint")}
        </p>
      </div>
    </div>
  );
}
