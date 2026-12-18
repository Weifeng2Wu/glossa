"use client";

import { StopCircleIcon, UsersThreeIcon, XIcon } from "@phosphor-icons/react";
import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/features/i18n";
import type { BoardMessage, SwarmSnapshot, SwarmWorker } from "../lib/swarm/controller";
import type { AcademicAgentController } from "../lib/use-academic-agent";
import { AgentLogo } from "./agent-logo";
import { MarkdownText } from "./markdown-text";
import {
  agentName,
  ChangesList,
  RUNNING_STATES,
  StatusIcon,
  useSwarmClock,
  workerCounts,
} from "./swarm-run";

const BOARD_FILTERS = ["plan", "finding", "result", "question", "verdict"] as const;

function WorkerListItem({
  worker,
  selected,
  onSelect,
}: {
  worker: SwarmWorker;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t } = useI18n();
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? "true" : undefined}
        className={`w-full space-y-1 rounded-md border px-2.5 py-2 text-left transition-colors ${
          selected
            ? "border-accent/40 bg-accent/10"
            : "border-transparent hover:border-border hover:bg-surface"
        }`}
      >
        <div className="flex items-center gap-2">
          {worker.agentId && <AgentLogo id={worker.agentId} className="size-4 shrink-0" />}
          <span className="text-xs font-medium text-foreground">{worker.id}</span>
          <span className="text-[11px] text-muted">{t(`agent.swarm.role.${worker.role}`)}</span>
          <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
            <StatusIcon status={worker.status} />
            {t(`agent.swarm.status.${worker.status}`)}
          </span>
        </div>
        <p className="truncate text-[11px] text-muted-foreground">
          {worker.taskId} · {worker.task.replace(/\s+/g, " ")}
        </p>
        <p className="flex flex-wrap items-center gap-1 text-[11px] text-muted">
          <span>{agentName(worker.agentId)}</span>
          {worker.modelId && <span className="font-mono">{worker.modelId}</span>}
          {worker.family && (
            <span className="badge">{t(`agent.swarm.family.${worker.family}`)}</span>
          )}
          {worker.reviewOf && worker.crossFamily !== null && (
            <span
              className={`badge ${worker.crossFamily ? "bg-success/15 text-success" : "bg-warning/15 text-warning"}`}
            >
              {t(worker.crossFamily ? "agent.swarm.run.crossFamily" : "agent.swarm.run.sameFamily")}
            </span>
          )}
        </p>
      </button>
    </li>
  );
}

function WorkerDetail({
  worker,
  running,
  agent,
}: {
  worker: SwarmWorker;
  running: boolean;
  agent: AcademicAgentController;
}) {
  const { t } = useI18n();
  const active = RUNNING_STATES.has(worker.status);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2.5">
        {worker.agentId && <AgentLogo id={worker.agentId} className="size-5 shrink-0" />}
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold text-foreground">
            {worker.id} · {t(`agent.swarm.role.${worker.role}`)}
          </h3>
          <p className="truncate text-[11px] text-muted">
            {[
              agentName(worker.agentId),
              worker.modelId,
              worker.family ? t(`agent.swarm.family.${worker.family}`) : "",
              worker.rounds ? t("agent.swarm.run.rounds", { count: worker.rounds }) : "",
              worker.reviewOf ? t("agent.swarm.run.reviewOf", { worker: worker.reviewOf }) : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
          <StatusIcon status={worker.status} />
          {t(`agent.swarm.status.${worker.status}`)}
        </span>
        {active && running && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => agent.cancelSwarmWorker(worker.id)}
          >
            <StopCircleIcon size={13} aria-hidden="true" />
            {t("agent.swarm.run.cancelWorker")}
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-auto px-4 py-3 text-xs">
        <section className="space-y-1">
          <h4 className="text-[11px] font-medium text-muted">{t("agent.swarm.view.task")}</h4>
          <p className="whitespace-pre-wrap break-words rounded-md border border-border bg-surface p-2.5 text-foreground">
            {worker.task}
          </p>
        </section>
        {worker.activity && active && (
          <section className="space-y-1">
            <h4 className="text-[11px] font-medium text-muted">{t("agent.swarm.view.activity")}</h4>
            <p className="truncate font-mono text-[11px] text-muted-foreground">
              {worker.activity}
            </p>
          </section>
        )}
        {worker.output && (
          <section className="space-y-1">
            <h4 className="text-[11px] font-medium text-muted">{t("agent.swarm.run.output")}</h4>
            <div className="rounded-md border border-border bg-surface p-3">
              <MarkdownText text={worker.output} />
            </div>
          </section>
        )}
        {worker.error && (
          <p role="alert" className="whitespace-pre-wrap break-words text-error">
            {worker.error}
          </p>
        )}
        {!active && (
          <ChangesList
            key={worker.id}
            worker={worker}
            loadChanges={agent.swarmChanges}
            applyFile={agent.applySwarmFile}
          />
        )}
      </div>
    </div>
  );
}

function BoardFeed({ snapshot }: { snapshot: SwarmSnapshot }) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<string | null>(null);
  const end = useRef<HTMLLIElement>(null);
  const messages: BoardMessage[] = filter
    ? snapshot.messages.filter((message) => message.kind === filter)
    : snapshot.messages;
  const count = messages.length;
  useEffect(() => {
    if (count) end.current?.scrollIntoView({ block: "end" });
  }, [count]);
  const label = (author: string) =>
    author === "coordinator"
      ? t("agent.swarm.run.coordinator")
      : author === "system"
        ? t("agent.swarm.run.system")
        : author;
  const now = Date.now();
  const claims = snapshot.claims.filter((claim) => claim.expiresAt > now);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-3 py-2">
        <h3 className="mr-1 text-xs font-semibold text-foreground">{t("agent.swarm.run.board")}</h3>
        {[null, ...BOARD_FILTERS].map((kind) => (
          <button
            key={kind ?? "all"}
            type="button"
            aria-pressed={filter === kind}
            onClick={() => setFilter(kind)}
            className={`rounded-md px-1.5 py-0.5 text-[11px] transition-colors ${
              filter === kind
                ? "bg-accent/10 text-accent"
                : "text-muted hover:bg-surface hover:text-foreground"
            }`}
          >
            {kind ?? t("agent.swarm.view.filterAll")}
          </button>
        ))}
      </div>
      {count === 0 ? (
        <p className="px-3 py-3 text-xs text-muted">{t("agent.swarm.run.noMessages")}</p>
      ) : (
        <ol className="min-h-0 flex-1 space-y-2.5 overflow-auto px-3 py-3 text-xs">
          {messages.map((message, index) => (
            <li
              key={message.seq}
              ref={index === messages.length - 1 ? end : undefined}
              className="space-y-1"
            >
              <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                <span className="font-medium text-foreground">{label(message.author)}</span>
                <span className="badge">{message.kind}</span>
                {message.taskId && <span>{message.taskId}</span>}
                <span className="ml-auto font-mono text-muted-foreground">#{message.seq}</span>
              </p>
              <div className="rounded-md border border-border bg-surface px-2.5 py-2">
                <MarkdownText text={message.text} />
              </div>
            </li>
          ))}
        </ol>
      )}
      {(claims.length > 0 || Object.keys(snapshot.attribution).length > 0) && (
        <div className="shrink-0 space-y-2 border-t border-border px-3 py-2 text-[11px]">
          {claims.length > 0 && (
            <div>
              <p className="font-medium text-muted">{t("agent.swarm.view.claims")}</p>
              <ul className="mt-1 space-y-0.5">
                {claims.map((claim) => (
                  <li key={claim.key} className="flex gap-2">
                    <span className="truncate font-mono text-foreground">{claim.key}</span>
                    <span className="text-muted">{claim.holder}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {Object.entries(snapshot.attribution).map(([path, workers]) => (
            <p key={path} className="flex gap-2 text-muted">
              <span className="truncate font-mono text-foreground">{path}</span>
              <span>{t("agent.swarm.run.mergedFrom", { workers: workers.join(", ") })}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

/** The Swarm view: workers, the selected worker's work and the shared board, side by side. */
export function SwarmManager({ agent }: { agent: AcademicAgentController }) {
  const { t } = useI18n();
  const snapshot = agent.swarm;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const clock = useSwarmClock(
    snapshot ?? {
      runId: "",
      status: "ended",
      startedAt: 0,
      deadline: 0,
      workers: [],
      messages: [],
      claims: [],
      attribution: {},
    },
  );
  if (!snapshot) return null;
  const running = snapshot.status === "running";
  const counts = workerCounts(snapshot);
  const selected =
    snapshot.workers.find((worker) => worker.id === selectedId) ??
    snapshot.workers.find((worker) => RUNNING_STATES.has(worker.status)) ??
    snapshot.workers[0];
  return (
    <Dialog.Root open={agent.swarmViewOpen} onOpenChange={agent.setSwarmViewOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="motion-fade fixed inset-0 z-[10000] bg-black/45 backdrop-blur-[1px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-3 z-[10001] flex flex-col overflow-hidden rounded-lg border border-border bg-background text-foreground shadow-2xl md:inset-6"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3">
            <UsersThreeIcon size={18} className="shrink-0 text-accent" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <Dialog.Title className="text-sm font-semibold">
                  {t("agent.swarm.view.title")}
                </Dialog.Title>
                <span className={`badge ${running ? "bg-accent/10 text-accent" : ""}`}>
                  {running ? t("agent.swarm.run.running") : t("agent.swarm.run.ended")}
                </span>
                <span className="text-xs text-muted">
                  {running
                    ? `${t("agent.swarm.view.elapsed", { time: clock.elapsed })} · ${t("agent.swarm.view.remaining", { time: clock.remaining })}`
                    : snapshot.endReason
                      ? t("agent.swarm.run.endedReason", { reason: snapshot.endReason })
                      : ""}
                </span>
              </div>
              {snapshot.goal && (
                <p className="mt-0.5 truncate text-xs text-muted-foreground" title={snapshot.goal}>
                  {t("agent.swarm.view.task")}: {snapshot.goal}
                </p>
              )}
            </div>
            <span className="hidden shrink-0 text-xs text-muted md:inline">
              {t("agent.swarm.view.summary", counts)}
            </span>
            {running && (
              <button type="button" className="btn btn-sm" onClick={agent.stopSwarm}>
                <StopCircleIcon size={13} aria-hidden="true" />
                {t("agent.swarm.run.stop")}
              </button>
            )}
            <Dialog.Close className="toolbar-icon-button" aria-label={t("common.close")}>
              <XIcon className="size-4" aria-hidden="true" />
            </Dialog.Close>
          </header>
          <div className="grid min-h-0 flex-1 grid-cols-1 overflow-auto lg:grid-cols-[18rem_minmax(0,1fr)_22rem] lg:overflow-hidden">
            <aside className="flex min-h-0 flex-col border-b border-border lg:border-r lg:border-b-0">
              <h3 className="shrink-0 border-b border-border px-3 py-2 text-xs font-semibold">
                {t("agent.swarm.run.workers")}
              </h3>
              {snapshot.workers.length === 0 ? (
                <p className="px-3 py-3 text-xs text-muted">{t("agent.swarm.run.noWorkers")}</p>
              ) : (
                <ul className="min-h-0 flex-1 space-y-1 overflow-auto p-2">
                  {snapshot.workers.map((worker) => (
                    <WorkerListItem
                      key={worker.id}
                      worker={worker}
                      selected={worker.id === selected?.id}
                      onSelect={() => setSelectedId(worker.id)}
                    />
                  ))}
                </ul>
              )}
            </aside>
            <main className="flex min-h-[20rem] min-w-0 flex-col border-b border-border lg:border-b-0">
              {selected ? (
                <WorkerDetail worker={selected} running={running} agent={agent} />
              ) : (
                <p className="px-4 py-4 text-xs text-muted">{t("agent.swarm.view.selectWorker")}</p>
              )}
            </main>
            <aside className="flex min-h-[20rem] flex-col lg:border-l lg:border-border">
              <BoardFeed snapshot={snapshot} />
            </aside>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
