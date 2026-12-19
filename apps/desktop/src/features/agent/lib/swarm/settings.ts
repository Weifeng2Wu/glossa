import { EXTERNAL_AGENTS, type ExternalAgentId } from "../external-agent-catalog";

export const SWARM_ROLES = ["researcher", "analyst", "writer", "verifier"] as const;
export type SwarmRole = (typeof SWARM_ROLES)[number];

export const SWARM_STRENGTHS = [
  "long-context",
  "reasoning",
  "math",
  "code",
  "prose-en",
  "prose-zh",
  "literature",
  "vision",
  "low-cost",
  "fast",
] as const;
export type SwarmStrength = (typeof SWARM_STRENGTHS)[number];

export const MODEL_FAMILIES = [
  "anthropic",
  "openai",
  "google",
  "moonshot",
  "deepseek",
  "xai",
  "zhipu",
  "alibaba",
  "unknown",
] as const;
export type ModelFamily = (typeof MODEL_FAMILIES)[number];

export type SwarmWorkerProfile = {
  id: string;
  enabled: boolean;
  agentId: ExternalAgentId;
  /** Fixed with ACP `setModel`; empty keeps the Agent's default. */
  modelId: string;
  family: ModelFamily;
  roles: SwarmRole[];
  strengths: SwarmStrength[];
  maxConcurrent: number;
  notes: string;
};

export type SwarmSettings = {
  enabled: boolean;
  maxConcurrent: number;
  maxMinutes: number;
  maxRounds: number;
  copyLimitGb: number;
  allowAnalystCode: boolean;
  confirmBeforeStart: boolean;
  profiles: SwarmWorkerProfile[];
};

export const SWARM_LIMITS = {
  maxConcurrent: { min: 1, max: 6, fallback: 3 },
  maxMinutes: { min: 5, max: 60, fallback: 20 },
  maxRounds: { min: 0, max: 5, fallback: 2 },
  copyLimitGb: { min: 0.5, max: 20, fallback: 2 },
  profileConcurrent: { min: 1, max: 6, fallback: 1 },
} as const;

export const DEFAULT_SWARM_SETTINGS: SwarmSettings = {
  enabled: false,
  maxConcurrent: SWARM_LIMITS.maxConcurrent.fallback,
  maxMinutes: SWARM_LIMITS.maxMinutes.fallback,
  maxRounds: SWARM_LIMITS.maxRounds.fallback,
  copyLimitGb: SWARM_LIMITS.copyLimitGb.fallback,
  allowAnalystCode: true,
  confirmBeforeStart: true,
  profiles: [],
};

const AGENT_FAMILIES: Partial<Record<ExternalAgentId, ModelFamily>> = {
  claude: "anthropic",
  codex: "openai",
  antigravity: "google",
  kimi: "moonshot",
  deepseek: "deepseek",
  grok: "xai",
  zcode: "zhipu",
};

const MODEL_PREFIXES: [RegExp, ModelFamily][] = [
  [/claude|anthropic|opus|sonnet|haiku|fable/i, "anthropic"],
  [/gpt|openai|\bo[1-9]\b|codex/i, "openai"],
  [/gemini|google|gemma/i, "google"],
  [/kimi|moonshot/i, "moonshot"],
  [/deepseek/i, "deepseek"],
  [/grok|xai/i, "xai"],
  [/glm|zhipu|z-ai|zai/i, "zhipu"],
  [/qwen|alibaba|dashscope/i, "alibaba"],
];

/**
 * Model family of a worker. Agents bound to one vendor use it; multi-provider Agents
 * (Pi, OpenCode, Qoder) are inferred from the model id, else `unknown`.
 */
export function inferFamily(agentId: ExternalAgentId, modelId = ""): ModelFamily {
  const fromModel = MODEL_PREFIXES.find(([pattern]) => pattern.test(modelId))?.[1];
  return fromModel ?? AGENT_FAMILIES[agentId] ?? "unknown";
}

/** Editable starting points; users change roles and strengths in Settings. */
const DEFAULT_STRENGTHS: Partial<Record<ExternalAgentId, SwarmStrength[]>> = {
  claude: ["reasoning", "prose-en", "code"],
  codex: ["code", "reasoning", "math"],
  antigravity: ["long-context", "vision", "code"],
  kimi: ["long-context", "prose-zh", "literature"],
  deepseek: ["reasoning", "math", "low-cost"],
  grok: ["fast", "reasoning"],
  zcode: ["prose-zh", "code", "low-cost"],
  qoder: ["code"],
};

export function defaultProfile(agentId: ExternalAgentId): SwarmWorkerProfile {
  return {
    id: agentId,
    enabled: true,
    agentId,
    modelId: "",
    family: inferFamily(agentId),
    roles: [...SWARM_ROLES],
    strengths: DEFAULT_STRENGTHS[agentId] ?? [],
    maxConcurrent: 1,
    notes: "",
  };
}

/** Profile name based on `base` that no profile in `taken` uses yet. */
export function uniqueProfileId(base: string, taken: readonly SwarmWorkerProfile[]) {
  const ids = new Set(taken.map((profile) => profile.id));
  if (!ids.has(base)) return base;
  let index = 2;
  while (ids.has(`${base}-${index}`)) index += 1;
  return `${base}-${index}`;
}

/** The built-in specialty shown and sent when a team member has none of its own. */
export function defaultSpecialty(agentId: ExternalAgentId, t: (key: string) => string): string {
  const key = `agent.subagents.defaultSpecialty.${agentId}`;
  const value = t(key);
  return value === key ? t("agent.subagents.defaultSpecialty.fallback") : value;
}

/** Matches the storage layer, which keeps at most 32 profiles. */
export const MAX_PROFILES = 32;

/** An agent enabled for delegation in settings saved before the team list was shared. */
export type LegacyDelegate = { agentId: ExternalAgentId; specialty: string };

/**
 * Moves agents enabled for delegation into the shared team list: an agent with no
 * profile gets one, and its specialty fills profiles whose specialty is still empty.
 */
export function mergeLegacyDelegates(
  settings: SwarmSettings | undefined,
  delegates: readonly LegacyDelegate[],
): SwarmSettings | undefined {
  if (!delegates.length) return settings;
  const base = settings ?? { ...DEFAULT_SWARM_SETTINGS, profiles: [] };
  const profiles = [...base.profiles];
  for (const { agentId, specialty } of delegates) {
    const text = specialty.trim();
    if (!profiles.some((profile) => profile.agentId === agentId)) {
      if (profiles.length >= MAX_PROFILES) continue;
      profiles.push({
        ...defaultProfile(agentId),
        id: uniqueProfileId(agentId, profiles),
        notes: text,
      });
      continue;
    }
    if (!text) continue;
    for (const [index, profile] of profiles.entries()) {
      if (profile.agentId === agentId && !profile.notes.trim())
        profiles[index] = { ...profile, notes: text };
    }
  }
  return { ...base, profiles };
}

/**
 * Agents Glossa Agent may delegate to: each agent with an enabled profile, once, with
 * the first specialty written for it, else `fallback`.
 */
export function delegationTargets(
  profiles: readonly SwarmWorkerProfile[],
  fallback: (agentId: ExternalAgentId) => string,
): { agentId: ExternalAgentId; specialty: string }[] {
  const specialties = new Map<ExternalAgentId, string>();
  for (const profile of profiles) {
    if (!profile.enabled) continue;
    const text = profile.notes.trim();
    if (!specialties.get(profile.agentId)) specialties.set(profile.agentId, text);
  }
  return [...specialties].map(([agentId, specialty]) => ({
    agentId,
    specialty: specialty || fallback(agentId),
  }));
}

function clampNumber(value: unknown, limits: { min: number; max: number; fallback: number }) {
  if (typeof value !== "number" || !Number.isFinite(value)) return limits.fallback;
  return Math.min(limits.max, Math.max(limits.min, value));
}

const AGENT_IDS = new Set<string>(EXTERNAL_AGENTS.map((agent) => agent.id));

function normalizeProfile(raw: unknown): SwarmWorkerProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const entry = raw as Record<string, unknown>;
  if (typeof entry.agentId !== "string" || !AGENT_IDS.has(entry.agentId)) return null;
  const agentId = entry.agentId as ExternalAgentId;
  const id = typeof entry.id === "string" ? entry.id.trim().slice(0, 64) : "";
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return null;
  const modelId = typeof entry.modelId === "string" ? entry.modelId.trim().slice(0, 200) : "";
  const family = MODEL_FAMILIES.includes(entry.family as ModelFamily)
    ? (entry.family as ModelFamily)
    : inferFamily(agentId, modelId);
  const roles = Array.isArray(entry.roles)
    ? SWARM_ROLES.filter((role) => (entry.roles as unknown[]).includes(role))
    : [...SWARM_ROLES];
  const strengths = Array.isArray(entry.strengths)
    ? SWARM_STRENGTHS.filter((strength) => (entry.strengths as unknown[]).includes(strength))
    : [];
  return {
    id,
    enabled: entry.enabled !== false,
    agentId,
    modelId,
    family,
    roles,
    strengths,
    maxConcurrent: Math.round(clampNumber(entry.maxConcurrent, SWARM_LIMITS.profileConcurrent)),
    notes: typeof entry.notes === "string" ? entry.notes.slice(0, 500) : "",
  };
}

export function normalizeSwarmSettings(raw: unknown): SwarmSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_SWARM_SETTINGS, profiles: [] };
  const value = raw as Record<string, unknown>;
  const seen = new Set<string>();
  const profiles: SwarmWorkerProfile[] = [];
  for (const item of Array.isArray(value.profiles) ? value.profiles : []) {
    const profile = normalizeProfile(item);
    if (!profile || seen.has(profile.id)) continue;
    seen.add(profile.id);
    profiles.push(profile);
  }
  return {
    enabled: value.enabled === true,
    maxConcurrent: Math.round(clampNumber(value.maxConcurrent, SWARM_LIMITS.maxConcurrent)),
    maxMinutes: Math.round(clampNumber(value.maxMinutes, SWARM_LIMITS.maxMinutes)),
    maxRounds: Math.round(clampNumber(value.maxRounds, SWARM_LIMITS.maxRounds)),
    copyLimitGb: Math.round(clampNumber(value.copyLimitGb, SWARM_LIMITS.copyLimitGb) * 2) / 2,
    allowAnalystCode: value.allowAnalystCode !== false,
    confirmBeforeStart: value.confirmBeforeStart !== false,
    profiles,
  };
}

/** The `swarm` section sent to the bridge with `configure`; undefined when off. */
export function swarmBridgePayload(settings: SwarmSettings | undefined) {
  if (!settings?.enabled) return undefined;
  const profiles = settings.profiles
    .filter((profile) => profile.enabled && profile.roles.length)
    .map(({ id, agentId, modelId, family, roles, strengths, notes }) => ({
      id,
      enabled: true,
      agentId,
      ...(modelId ? { modelId } : {}),
      family,
      roles,
      strengths,
      notes,
    }));
  return profiles.length ? { enabled: true, maxRounds: settings.maxRounds, profiles } : undefined;
}

export const SWARM_COMMAND = /^\/swarm(?:\s+|$)/i;

/** The task text of a `/swarm …` message, or null when the message is not a swarm request. */
export function swarmTask(text: string): string | null {
  const trimmed = text.trim();
  if (!SWARM_COMMAND.test(trimmed)) return null;
  return trimmed.replace(SWARM_COMMAND, "").trim();
}

/** Prefix the bridge requires before swarm tools may run (kept in sync with swarm-coordination.mjs). */
export const SWARM_RUN_MARKER = "[Glossa swarm run active]";

/** Shows a stored swarm prompt as the `/swarm …` message the user typed. */
export function displaySwarmPrompt(content: string): string {
  return content.startsWith(`${SWARM_RUN_MARKER}\n`)
    ? `/swarm ${content.slice(SWARM_RUN_MARKER.length + 1)}`
    : content;
}
