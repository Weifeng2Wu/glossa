"use client";

import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { useI18n } from "@/features/i18n";
import type { SubagentEntryConfig } from "../lib/academic-client";
import {
  type AgentStatus,
  EXTERNAL_AGENTS,
  type ExternalAgentId,
} from "../lib/external-agent-catalog";
import type { AcademicAgentController } from "../lib/use-academic-agent";
import { AgentLogo } from "./agent-logo";

function defaultSpecialty(id: ExternalAgentId, t: ReturnType<typeof useI18n>["t"]): string {
  const key = `agent.subagents.defaultSpecialty.${id}`;
  const value = t(key);
  return value === key ? t("agent.subagents.defaultSpecialty.fallback") : value;
}

export function SubagentsSettings({ agent }: { agent: AcademicAgentController }) {
  const { t } = useI18n();
  const [statuses, setStatuses] = useState<AgentStatus[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void invoke<AgentStatus[]>("external_agent_detect")
      .then((detected) => {
        if (!cancelled) setStatuses(detected);
      })
      .catch(() => {
        if (!cancelled) setStatuses([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const subagents = agent.config.subagents ?? { enabled: false, agents: [] };
  const installed = EXTERNAL_AGENTS.filter((entry) => {
    const status = statuses.find((item) => item.id === entry.id);
    return Boolean(status && (status.installed || status.acpReady));
  });

  function updateSubagents(next: { enabled: boolean; agents: SubagentEntryConfig[] }) {
    agent.setConfig((current) => ({ ...current, subagents: next }));
  }

  function entryFor(id: ExternalAgentId): SubagentEntryConfig {
    return (
      subagents.agents.find((item) => item.id === id) ?? {
        id,
        enabled: false,
        specialty: defaultSpecialty(id, t),
      }
    );
  }

  function upsertEntry(id: ExternalAgentId, patch: Partial<SubagentEntryConfig>) {
    const existing = entryFor(id);
    const updated: SubagentEntryConfig = { ...existing, ...patch, id };
    const others = subagents.agents.filter((item) => item.id !== id);
    updateSubagents({ enabled: subagents.enabled, agents: [...others, updated] });
  }

  return (
    <section className="space-y-3 rounded-lg border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3 className="text-sm font-semibold text-foreground">{t("agent.subagents.title")}</h3>
          <p className="text-xs leading-5 text-muted">{t("agent.subagents.description")}</p>
        </div>
        <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
          <input
            type="checkbox"
            checked={subagents.enabled}
            onChange={(event) =>
              updateSubagents({ enabled: event.target.checked, agents: subagents.agents })
            }
            className="size-4 accent-accent"
          />
          <span>{t("agent.subagents.enable")}</span>
        </label>
      </div>

      {subagents.enabled && (
        <div className="space-y-3 pt-1">
          <p className="rounded-md border border-border bg-background px-3 py-2 text-xs leading-5 text-muted-foreground">
            {t("agent.subagents.privacyNotice")}
          </p>

          {loading ? (
            <p className="text-xs text-muted">{t("common.loading")}</p>
          ) : installed.length === 0 ? (
            <p className="text-xs text-muted">{t("agent.subagents.noneInstalled")}</p>
          ) : (
            <div className="divide-y divide-border rounded-md border border-border bg-background">
              {installed.map((entry) => {
                const current = entryFor(entry.id);
                const specialtyId = `subagent-specialty-${entry.id}`;
                return (
                  <div key={entry.id} className="space-y-2 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <AgentLogo id={entry.id} className="size-4 shrink-0" />
                        <span className="truncate text-[13px] font-medium text-foreground">
                          {entry.name}
                        </span>
                      </div>
                      <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={current.enabled}
                          onChange={(event) =>
                            upsertEntry(entry.id, { enabled: event.target.checked })
                          }
                          className="size-3.5 accent-accent"
                        />
                        <span>{t("agent.subagents.useAsSubagent")}</span>
                      </label>
                    </div>
                    {current.enabled && (
                      <div className="space-y-1">
                        <label
                          htmlFor={specialtyId}
                          className="block text-[11px] font-medium text-muted"
                        >
                          {t("agent.subagents.specialtyLabel")}
                        </label>
                        <input
                          id={specialtyId}
                          type="text"
                          value={current.specialty}
                          onChange={(event) =>
                            upsertEntry(entry.id, { specialty: event.target.value })
                          }
                          placeholder={defaultSpecialty(entry.id, t)}
                          maxLength={500}
                          className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted focus:border-accent focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
