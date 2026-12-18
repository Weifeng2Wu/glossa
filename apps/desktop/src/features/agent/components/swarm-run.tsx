"use client";

import {
  ArrowsOutSimpleIcon,
  CheckCircleIcon,
  StopCircleIcon,
  UsersThreeIcon,
  WarningCircleIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage, useI18n } from "@/features/i18n";
import { EXTERNAL_AGENTS } from "../lib/external-agent-catalog";
import type { SwarmSnapshot, SwarmWorker, WorkerChange } from "../lib/swarm/controller";
import type { SwarmSettings } from "../lib/swarm/settings";
import type { PendingSwarm } from "../lib/use-academic-agent";
import { AgentLogo } from "./agent-logo";

export const RUNNING_STATES = new Set(["queued", "preparing", "connecting", "running"]);

export function agentName(id?: string) {
  return EXTERNAL_AGENTS.find((entry) => entry.id === id)?.name ?? id ?? "";
}

export function SwarmConfirmCard({
  pending,
  settings,
  onStart,
  onCancel,
}: {
  pending: PendingSwarm;
  settings: SwarmSettings;
  onStart: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const profiles = settings.profiles.filter((profile) => profile.enabled && profile.roles.length);
  return (
    <section
      className="motion-rise space-y-3 rounded-lg border border-border bg-surface p-3 text-xs"
      aria-label={t("agent.swarm.confirm.title")}
    >
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-foreground">{t("agent.swarm.confirm.title")}</h3>
        <p className="leading-5 text-muted">{t("agent.swarm.confirm.body")}</p>
      </div>
      <div>
        <p className="text-[11px] font-medium text-muted">{t("agent.swarm.confirm.task")}</p>
        <p className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-md bg-background p-2 text-foreground">
          {pending.task}
        </p>
      </div>
      <p className="text-muted-foreground">
        {t("agent.swarm.confirm.limits", {
          count: settings.maxConcurrent,
          minutes: settings.maxMinutes,
          rounds: settings.maxRounds,
        })}
      </p>
      <div>
        <p className="text-[11px] font-medium text-muted">{t("agent.swarm.confirm.profiles")}</p>
        <ul className="mt-1 space-y-1">
          {profiles.map((profile) => (
            <li key={profile.id} className="flex items-center gap-2">
              <AgentLogo id={profile.agentId} className="size-3.5 shrink-0" />
              <span className="font-medium text-foreground">{profile.id}</span>
              {profile.modelId && <span className="font-mono text-muted">{profile.modelId}</span>}
              <span className="text-muted">
                {profile.roles.map((role) => t(`agent.swarm.role.${role}`)).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      </div>
      {settings.allowAnalystCode &&
        profiles.some((profile) => profile.roles.includes("analyst")) && (
          <p className="rounded-md bg-warning/15 px-2 py-1.5 leading-5 text-warning">
            {t("agent.swarm.codeNotice")}
          </p>
        )}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-sm" onClick={onCancel}>
          {t("agent.swarm.confirm.cancel")}
        </button>
        <button type="button" className="btn btn-sm btn-primary" onClick={onStart}>
          {t("agent.swarm.confirm.start")}
        </button>
      </div>
    </section>
  );
}

export function StatusIcon({ status }: { status: SwarmWorker["status"] }) {
  if (RUNNING_STATES.has(status)) return <Spinner className="size-3" />;
  if (status === "idle")
    return <CheckCircleIcon size={13} className="text-success" aria-hidden="true" />;
  if (status === "failed")
    return <WarningCircleIcon size={13} className="text-error" aria-hidden="true" />;
  return <XCircleIcon size={13} className="text-muted" aria-hidden="true" />;
}

export function ChangesList({
  worker,
  loadChanges,
  applyFile,
}: {
  worker: SwarmWorker;
  loadChanges: (workerId: string) => Promise<WorkerChange[]>;
  applyFile: (workerId: string, path: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [changes, setChanges] = useState<WorkerChange[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [applied, setApplied] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      setChanges(await loadChanges(worker.id));
    } catch (caught) {
      setError(errorMessage(caught, t));
    } finally {
      setLoading(false);
    }
  }

  async function apply(path: string) {
    setError(null);
    try {
      await applyFile(worker.id, path);
      setApplied((current) => new Set([...current, path]));
    } catch (caught) {
      setError(errorMessage(caught, t));
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium text-muted">{t("agent.swarm.run.changes")}</p>
        <button type="button" className="btn btn-sm" onClick={() => void load()} disabled={loading}>
          {loading && <Spinner className="size-3" />}
          {changes ? t("agent.swarm.run.refreshChanges") : t("agent.swarm.run.loadChanges")}
        </button>
      </div>
      {changes && changes.length === 0 && (
        <p className="text-muted">{t("agent.swarm.run.noChanges")}</p>
      )}
      {changes && changes.length > 0 && (
        <ul className="divide-y divide-border rounded-md border border-border bg-background">
          {changes.map((change) => (
            <li key={change.path} className="space-y-1 px-2 py-1.5">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground">
                  {change.path}
                </span>
                <span className="shrink-0 text-[11px] text-muted">
                  {t(`agent.swarm.run.changeStatus.${change.status}`)} ·{" "}
                  {t(`agent.swarm.run.category.${change.category}`)}
                </span>
                {change.category !== "document" &&
                  (applied.has(change.path) ? (
                    <span className="badge shrink-0 bg-success/15 text-success">
                      {t("agent.swarm.run.applied")}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm shrink-0"
                      disabled={change.projectChanged}
                      title={
                        change.projectChanged ? t("agent.swarm.run.projectChanged") : undefined
                      }
                      onClick={() => void apply(change.path)}
                    >
                      {t("agent.swarm.run.apply")}
                    </button>
                  ))}
              </div>
              {change.category === "document" && (
                <p className="text-[11px] text-muted">{t("agent.swarm.run.inReview")}</p>
              )}
              {change.projectChanged && change.category !== "document" && (
                <p className="text-[11px] text-warning">{t("agent.swarm.run.projectChanged")}</p>
              )}
              {change.category === "text" && change.after !== null && (
                <details>
                  <summary className="cursor-pointer text-[11px] text-muted">{change.path}</summary>
                  <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-surface-secondary p-2 font-mono text-[11px]">
                    {change.after}
                  </pre>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="whitespace-pre-wrap break-words text-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** Remaining or elapsed time as m:ss, refreshed every second while a run is live. */
export function useSwarmClock(snapshot: SwarmSnapshot) {
  const [now, setNow] = useState(() => Date.now());
  const running = snapshot.status === "running";
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  const format = (ms: number) => {
    const seconds = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  };
  return { remaining: format(snapshot.deadline - now), elapsed: format(now - snapshot.startedAt) };
}

export function workerCounts(snapshot: SwarmSnapshot) {
  return {
    running: snapshot.workers.filter((worker) => RUNNING_STATES.has(worker.status)).length,
    done: snapshot.workers.filter((worker) => worker.status === "idle").length,
    failed: snapshot.workers.filter((worker) => worker.status === "failed").length,
  };
}

/** The compact card in the chat; the full run lives in the Swarm view. */
export function SwarmStatusCard({
  snapshot,
  onOpen,
  onStop,
}: {
  snapshot: SwarmSnapshot;
  onOpen: () => void;
  onStop: () => void;
}) {
  const { t } = useI18n();
  const running = snapshot.status === "running";
  const clock = useSwarmClock(snapshot);
  const counts = workerCounts(snapshot);
  return (
    <section
      aria-label={t("agent.swarm.run.title")}
      className="motion-rise space-y-2 rounded-lg border border-border bg-surface p-3 text-xs"
    >
      <div className="flex items-center gap-2">
        <UsersThreeIcon size={16} className="shrink-0 text-accent" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-foreground">{t("agent.swarm.run.title")}</h3>
        <span className={`badge ${running ? "bg-accent/10 text-accent" : ""}`}>
          {running ? t("agent.swarm.run.running") : t("agent.swarm.run.ended")}
        </span>
        <span className="min-w-0 flex-1 truncate text-muted">
          {running
            ? t("agent.swarm.view.remaining", { time: clock.remaining })
            : snapshot.endReason
              ? t("agent.swarm.run.endedReason", { reason: snapshot.endReason })
              : ""}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {snapshot.workers.map((worker) => (
          <span
            key={worker.id}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-1.5 py-0.5"
            title={`${worker.id} · ${t(`agent.swarm.role.${worker.role}`)} · ${t(`agent.swarm.status.${worker.status}`)}`}
          >
            {worker.agentId && <AgentLogo id={worker.agentId} className="size-3.5" />}
            <span className="text-[11px] text-foreground">{worker.id}</span>
            <StatusIcon status={worker.status} />
          </span>
        ))}
        {snapshot.workers.length === 0 && (
          <span className="text-muted">{t("agent.swarm.run.noWorkers")}</span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {t("agent.swarm.view.summary", counts)}
        </span>
        {running && (
          <button type="button" className="btn btn-sm" onClick={onStop}>
            <StopCircleIcon size={13} aria-hidden="true" />
            {t("agent.swarm.run.stop")}
          </button>
        )}
        <button type="button" className="btn btn-sm btn-primary" onClick={onOpen}>
          <ArrowsOutSimpleIcon size={13} aria-hidden="true" />
          {t("agent.swarm.view.open")}
        </button>
      </div>
    </section>
  );
}
