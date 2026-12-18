"use client";

import { PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useId, useRef, useState } from "react";
import { useI18n } from "@/features/i18n";
import {
  type AgentStatus,
  EXTERNAL_AGENTS,
  type ExternalAgentId,
} from "../lib/external-agent-catalog";
import {
  DEFAULT_SWARM_SETTINGS,
  defaultProfile,
  inferFamily,
  MODEL_FAMILIES,
  type ModelFamily,
  SWARM_LIMITS,
  SWARM_ROLES,
  SWARM_STRENGTHS,
  type SwarmSettings,
  type SwarmWorkerProfile,
} from "../lib/swarm/settings";
import type { AcademicAgentController } from "../lib/use-academic-agent";
import { AgentLogo } from "./agent-logo";

const inputClass =
  "w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted focus:border-accent focus:outline-none";

function NumberField({
  label,
  value,
  limits,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  limits: { min: number; max: number };
  step?: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[11px] font-medium text-muted">
        {label}
      </label>
      <input
        id={id}
        type="number"
        min={limits.min}
        max={limits.max}
        step={step}
        value={value}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next)) onChange(Math.min(limits.max, Math.max(limits.min, next)));
        }}
        className={inputClass}
      />
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-3.5 accent-accent"
      />
      <span>{label}</span>
    </label>
  );
}

function uniqueId(base: string, taken: readonly SwarmWorkerProfile[]) {
  const ids = new Set(taken.map((profile) => profile.id));
  if (!ids.has(base)) return base;
  let index = 2;
  while (ids.has(`${base}-${index}`)) index += 1;
  return `${base}-${index}`;
}

function ProfileEditor({
  profile,
  installed,
  onChange,
  onRemove,
}: {
  profile: SwarmWorkerProfile;
  installed: readonly ExternalAgentId[];
  onChange: (next: SwarmWorkerProfile) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const agentName =
    EXTERNAL_AGENTS.find((entry) => entry.id === profile.agentId)?.name ?? profile.agentId;
  const toggle = <T extends string>(list: readonly T[], value: T, on: boolean) =>
    on ? [...new Set([...list, value])] : list.filter((item) => item !== value);
  return (
    <div className="space-y-3 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <AgentLogo id={profile.agentId} className="size-4 shrink-0" />
          <span className="truncate text-[13px] font-medium text-foreground">{profile.id}</span>
          <span className="badge shrink-0">{t(`agent.swarm.family.${profile.family}`)}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Toggle
            label={t("agent.swarm.profileEnabled")}
            checked={profile.enabled}
            onChange={(enabled) => onChange({ ...profile, enabled })}
          />
          <button
            type="button"
            className="toolbar-icon-button"
            aria-label={t("agent.swarm.removeProfile")}
            title={t("agent.swarm.removeProfile")}
            onClick={onRemove}
          >
            <TrashIcon size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <label htmlFor={`${id}-name`} className="block text-[11px] font-medium text-muted">
            {t("agent.swarm.profileId")}
          </label>
          <input
            id={`${id}-name`}
            value={profile.id}
            maxLength={64}
            onChange={(event) =>
              onChange({
                ...profile,
                id: event.target.value.replace(/[^A-Za-z0-9_-]/g, "") || profile.id,
              })
            }
            className={inputClass}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-agent`} className="block text-[11px] font-medium text-muted">
            {t("agent.swarm.agentLabel")}
          </label>
          <select
            id={`${id}-agent`}
            value={profile.agentId}
            onChange={(event) => {
              const agentId = event.target.value as ExternalAgentId;
              onChange({ ...profile, agentId, family: inferFamily(agentId, profile.modelId) });
            }}
            className={inputClass}
          >
            {[...new Set([profile.agentId, ...installed])].map((agentId) => (
              <option key={agentId} value={agentId}>
                {EXTERNAL_AGENTS.find((entry) => entry.id === agentId)?.name ?? agentName}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-model`} className="block text-[11px] font-medium text-muted">
            {t("agent.swarm.modelLabel")}
          </label>
          <input
            id={`${id}-model`}
            value={profile.modelId}
            maxLength={200}
            placeholder={t("agent.swarm.modelPlaceholder")}
            onChange={(event) => {
              const modelId = event.target.value.trim();
              onChange({ ...profile, modelId, family: inferFamily(profile.agentId, modelId) });
            }}
            className={`${inputClass} font-mono`}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-family`} className="block text-[11px] font-medium text-muted">
            {t("agent.swarm.familyLabel")}
          </label>
          <select
            id={`${id}-family`}
            value={profile.family}
            onChange={(event) =>
              onChange({ ...profile, family: event.target.value as ModelFamily })
            }
            className={inputClass}
          >
            {MODEL_FAMILIES.map((family) => (
              <option key={family} value={family}>
                {t(`agent.swarm.family.${family}`)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <fieldset className="space-y-1">
        <legend className="text-[11px] font-medium text-muted">
          {t("agent.swarm.rolesLabel")}
        </legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {SWARM_ROLES.map((role) => (
            <Toggle
              key={role}
              label={t(`agent.swarm.role.${role}`)}
              checked={profile.roles.includes(role)}
              onChange={(on) => onChange({ ...profile, roles: toggle(profile.roles, role, on) })}
            />
          ))}
        </div>
      </fieldset>
      <fieldset className="space-y-1">
        <legend className="text-[11px] font-medium text-muted">
          {t("agent.swarm.strengthsLabel")}
        </legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {SWARM_STRENGTHS.map((strength) => (
            <Toggle
              key={strength}
              label={t(`agent.swarm.strength.${strength}`)}
              checked={profile.strengths.includes(strength)}
              onChange={(on) =>
                onChange({ ...profile, strengths: toggle(profile.strengths, strength, on) })
              }
            />
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-[6rem_1fr] gap-2">
        <NumberField
          label={t("agent.swarm.profileConcurrent")}
          value={profile.maxConcurrent}
          limits={SWARM_LIMITS.profileConcurrent}
          onChange={(maxConcurrent) => onChange({ ...profile, maxConcurrent })}
        />
        <div className="space-y-1">
          <label htmlFor={`${id}-notes`} className="block text-[11px] font-medium text-muted">
            {t("agent.swarm.notesLabel")}
          </label>
          <input
            id={`${id}-notes`}
            value={profile.notes}
            maxLength={500}
            onChange={(event) => onChange({ ...profile, notes: event.target.value })}
            className={inputClass}
          />
        </div>
      </div>
    </div>
  );
}

export function SwarmSettingsSection({ agent }: { agent: AcademicAgentController }) {
  const { t } = useI18n();
  const [statuses, setStatuses] = useState<AgentStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const settings = agent.config.swarm ?? DEFAULT_SWARM_SETTINGS;
  // Stable row keys: profile names are editable, so they cannot key the rows.
  const rowKeys = useRef<string[]>([]);
  while (rowKeys.current.length < settings.profiles.length)
    rowKeys.current.push(crypto.randomUUID());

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

  const installed = EXTERNAL_AGENTS.filter((entry) => {
    const status = statuses.find((item) => item.id === entry.id);
    return Boolean(status && (status.installed || status.acpReady));
  }).map((entry) => entry.id);

  function update(patch: Partial<SwarmSettings>) {
    agent.setConfig((current) => ({
      ...current,
      swarm: { ...(current.swarm ?? DEFAULT_SWARM_SETTINGS), ...patch },
    }));
  }

  function setEnabled(enabled: boolean) {
    const profiles =
      enabled && settings.profiles.length === 0
        ? installed.map((agentId) => defaultProfile(agentId))
        : settings.profiles;
    update({ enabled, profiles });
  }

  function addProfile() {
    const agentId = installed[0] ?? EXTERNAL_AGENTS[0]?.id;
    if (!agentId) return;
    const profile = defaultProfile(agentId);
    rowKeys.current.splice(settings.profiles.length, 0, crypto.randomUUID());
    update({
      profiles: [...settings.profiles, { ...profile, id: uniqueId(profile.id, settings.profiles) }],
    });
  }

  function changeProfile(index: number, next: SwarmWorkerProfile) {
    const others = settings.profiles.filter((_, position) => position !== index);
    const fixed = { ...next, id: uniqueId(next.id, others) };
    update({
      profiles: settings.profiles.map((profile, position) =>
        position === index ? fixed : profile,
      ),
    });
  }

  return (
    <section className="space-y-3 rounded-lg border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3 className="text-sm font-semibold text-foreground">{t("agent.swarm.title")}</h3>
          <p className="text-xs leading-5 text-muted">{t("agent.swarm.description")}</p>
          <p className="text-xs leading-5 text-muted">{t("agent.swarm.usage")}</p>
        </div>
        <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(event) => setEnabled(event.target.checked)}
            className="size-4 accent-accent"
          />
          <span>{t("agent.swarm.enable")}</span>
        </label>
      </div>

      {settings.enabled && (
        <div className="space-y-4 pt-1">
          <div className="space-y-2 rounded-md border border-border bg-background px-3 py-2 text-xs leading-5 text-muted-foreground">
            <p>{t("agent.swarm.privacyNotice")}</p>
            <p className="text-warning">{t("agent.swarm.codeNotice")}</p>
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-foreground">
              {t("agent.swarm.limitsTitle")}
            </h4>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <NumberField
                label={t("agent.swarm.maxConcurrent")}
                value={settings.maxConcurrent}
                limits={SWARM_LIMITS.maxConcurrent}
                onChange={(maxConcurrent) => update({ maxConcurrent })}
              />
              <NumberField
                label={t("agent.swarm.maxMinutes")}
                value={settings.maxMinutes}
                limits={SWARM_LIMITS.maxMinutes}
                onChange={(maxMinutes) => update({ maxMinutes })}
              />
              <NumberField
                label={t("agent.swarm.maxRounds")}
                value={settings.maxRounds}
                limits={SWARM_LIMITS.maxRounds}
                onChange={(maxRounds) => update({ maxRounds })}
              />
              <NumberField
                label={t("agent.swarm.copyLimitGb")}
                value={settings.copyLimitGb}
                limits={SWARM_LIMITS.copyLimitGb}
                step={0.5}
                onChange={(copyLimitGb) => update({ copyLimitGb })}
              />
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 pt-1">
              <Toggle
                label={t("agent.swarm.allowAnalystCode")}
                checked={settings.allowAnalystCode}
                onChange={(allowAnalystCode) => update({ allowAnalystCode })}
              />
              <Toggle
                label={t("agent.swarm.confirmBeforeStart")}
                checked={settings.confirmBeforeStart}
                onChange={(confirmBeforeStart) => update({ confirmBeforeStart })}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-xs font-semibold text-foreground">
                  {t("agent.swarm.profilesTitle")}
                </h4>
                <p className="text-[11px] leading-5 text-muted">{t("agent.swarm.profilesHint")}</p>
              </div>
              <button type="button" className="btn btn-sm shrink-0" onClick={addProfile}>
                <PlusIcon size={13} aria-hidden="true" />
                {t("agent.swarm.addProfile")}
              </button>
            </div>
            {loading ? (
              <p className="text-xs text-muted">{t("common.loading")}</p>
            ) : installed.length === 0 && settings.profiles.length === 0 ? (
              <p className="text-xs text-muted">{t("agent.swarm.noneInstalled")}</p>
            ) : settings.profiles.length === 0 ? (
              <p className="text-xs text-muted">{t("agent.swarm.noProfiles")}</p>
            ) : (
              <div className="divide-y divide-border rounded-md border border-border bg-background">
                {settings.profiles.map((profile, index) => (
                  <ProfileEditor
                    key={rowKeys.current[index]}
                    profile={profile}
                    installed={installed}
                    onChange={(next) => changeProfile(index, next)}
                    onRemove={() => {
                      rowKeys.current.splice(index, 1);
                      update({
                        profiles: settings.profiles.filter((_, position) => position !== index),
                      });
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
