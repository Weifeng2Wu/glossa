"use client";

import {
  CaretDownIcon,
  CaretRightIcon,
  CheckCircleIcon,
  StopCircleIcon,
  WarningCircleIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/features/i18n";
import { EXTERNAL_AGENTS } from "../lib/external-agent-catalog";
import type { SubagentRunCard } from "../lib/subagent-runner";
import { AgentLogo } from "./agent-logo";
import { MarkdownText } from "./markdown-text";

function formatDuration(ms?: number): string {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function oneLineTask(task: string): string {
  return task.replace(/\s+/g, " ").trim();
}

function SubagentCard({
  run,
  onCancel,
}: {
  run: SubagentRunCard;
  onCancel?: (requestId: string, index: number) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const agentName = EXTERNAL_AGENTS.find((entry) => entry.id === run.agentId)?.name ?? run.agentId;
  const statusLabel = t(`agent.subagents.status.${run.status}`);
  const duration = formatDuration(run.durationMs);

  return (
    <article className="motion-rise rounded-lg border border-border bg-surface text-foreground">
      <div className="flex items-center gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {open ? (
            <CaretDownIcon size={12} className="shrink-0 text-muted" aria-hidden="true" />
          ) : (
            <CaretRightIcon size={12} className="shrink-0 text-muted" aria-hidden="true" />
          )}
          <AgentLogo id={run.agentId} className="size-4 shrink-0" />
          <span className="shrink-0 text-xs font-medium text-foreground">{agentName}</span>
          <span className="min-w-0 flex-1 truncate text-xs text-muted">
            {oneLineTask(run.task)}
          </span>
        </button>

        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
          {run.status === "running" && <Spinner className="size-3" />}
          {run.status === "completed" && (
            <CheckCircleIcon size={13} className="text-success" aria-hidden="true" />
          )}
          {run.status === "failed" && (
            <WarningCircleIcon size={13} className="text-error" aria-hidden="true" />
          )}
          {run.status === "cancelled" && (
            <XCircleIcon size={13} className="text-muted" aria-hidden="true" />
          )}
          <span>{statusLabel}</span>
          {duration && <span className="font-mono text-muted">· {duration}</span>}
        </span>

        {run.status === "running" && onCancel && (
          <Tooltip label={t("agent.subagents.cancelTask")}>
            <button
              type="button"
              className="toolbar-icon-button"
              aria-label={t("agent.subagents.cancelTask")}
              onClick={() => onCancel(run.requestId, run.index)}
            >
              <StopCircleIcon size={15} aria-hidden="true" />
            </button>
          </Tooltip>
        )}
      </div>

      {open && (
        <div className="space-y-2 border-t border-border px-3 py-2.5 text-xs">
          <div>
            <p className="text-[11px] font-medium text-muted">
              {t("agent.subagents.taskPromptLabel")}
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words rounded-md bg-background p-2 text-xs text-foreground">
              {run.task}
            </p>
          </div>
          {run.summary && (
            <div>
              <p className="text-[11px] font-medium text-muted">
                {t("agent.subagents.summaryLabel")}
              </p>
              <div className="mt-1 rounded-md bg-background p-2">
                <MarkdownText text={run.summary} />
              </div>
            </div>
          )}
          {run.error && (
            <p role="alert" className="whitespace-pre-wrap break-words text-xs text-error">
              {run.error}
            </p>
          )}
        </div>
      )}
    </article>
  );
}

export function SubagentCards({
  runs,
  expanded,
  onCancel,
}: {
  runs: readonly SubagentRunCard[];
  expanded: boolean;
  onCancel?: (requestId: string, index: number) => void;
}) {
  const { t } = useI18n();
  if (runs.length === 0) return null;
  const useTwoColumns = expanded && runs.length > 1;
  return (
    <section aria-label={t("agent.subagents.title")} className="space-y-2">
      <div className={useTwoColumns ? "grid grid-cols-2 gap-2" : "space-y-2"}>
        {runs.map((run) => (
          <SubagentCard key={run.id} run={run} onCancel={onCancel} />
        ))}
      </div>
    </section>
  );
}
