import { appStorage } from "@/lib/storage/app-storage";
import { readCapabilityProfiles } from "../../../../../../packages/academic-agent/src/model-capabilities.mjs";
import type { AcademicConfig, SubagentsConfig } from "./academic-client";
import { EXTERNAL_AGENTS, type ExternalAgentId } from "./external-agent-catalog";
import {
  type LegacyDelegate,
  mergeLegacyDelegates,
  normalizeSwarmSettings,
  type SwarmSettings,
} from "./swarm/settings";

export const DEFAULT_ACADEMIC_CONFIG: AcademicConfig = {
  provider: "glossa-custom",
  protocol: "openai",
  baseUrl: "https://api.openai.com/v1",
  model: "",
  imageGeneration: { baseUrl: "https://api.openai.com/v1", model: "" },
  webSearch: { baseUrl: "https://api.tavily.com" },
  personalPrompt: "",
  answerLanguage: "zh",
  skillIds: [],
  permissionMode: "ask",
};

function headerConfig(value: object): { customHeaders?: string } {
  return "customHeaders" in value && typeof value.customHeaders === "string"
    ? { customHeaders: value.customHeaders }
    : {};
}

const VALID_EXTERNAL_IDS = new Set<string>(EXTERNAL_AGENTS.map((entry) => entry.id));

/**
 * Delegation switch plus the team list. Settings saved before the list was shared kept
 * their own delegation agents; those move into `swarm.profiles`.
 */
function teamConfig(value: object): { subagents?: SubagentsConfig; swarm?: SwarmSettings } {
  const raw =
    "subagents" in value && value.subagents && typeof value.subagents === "object"
      ? (value.subagents as Record<string, unknown>)
      : undefined;
  const delegates: LegacyDelegate[] = [];
  if (raw && Array.isArray(raw.agents)) {
    const seen = new Set<string>();
    for (const item of raw.agents) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      if (
        entry.enabled !== true ||
        typeof entry.id !== "string" ||
        !VALID_EXTERNAL_IDS.has(entry.id) ||
        seen.has(entry.id)
      )
        continue;
      seen.add(entry.id);
      delegates.push({
        agentId: entry.id as ExternalAgentId,
        specialty: typeof entry.specialty === "string" ? entry.specialty.slice(0, 500) : "",
      });
    }
  }
  const stored = "swarm" in value && value.swarm ? normalizeSwarmSettings(value.swarm) : undefined;
  const swarm = mergeLegacyDelegates(stored, delegates);
  return {
    ...(raw ? { subagents: { enabled: raw.enabled === true } } : {}),
    ...(swarm ? { swarm } : {}),
  };
}

export function readConfig(storageKey: string): AcademicConfig {
  try {
    const value: unknown = JSON.parse(
      appStorage.getItem(storageKey) ?? appStorage.getItem("glossa-agent-config-v1:") ?? "null",
    );
    if (
      value &&
      typeof value === "object" &&
      "provider" in value &&
      typeof value.provider === "string" &&
      "model" in value &&
      typeof value.model === "string" &&
      "skillIds" in value &&
      Array.isArray(value.skillIds) &&
      value.skillIds.every((identifier: unknown) => typeof identifier === "string")
    ) {
      return {
        provider: value.provider,
        protocol:
          "protocol" in value &&
          (value.protocol === "openai" ||
            value.protocol === "anthropic" ||
            value.protocol === "gemini")
            ? value.protocol
            : "",
        baseUrl: "baseUrl" in value && typeof value.baseUrl === "string" ? value.baseUrl : "",
        model: value.model,
        ...headerConfig(value),
        ...("modelCapabilities" in value
          ? { modelCapabilities: readCapabilityProfiles(value.modelCapabilities) }
          : {}),
        imageGeneration:
          "imageGeneration" in value &&
          value.imageGeneration &&
          typeof value.imageGeneration === "object" &&
          "baseUrl" in value.imageGeneration &&
          typeof value.imageGeneration.baseUrl === "string" &&
          "model" in value.imageGeneration &&
          typeof value.imageGeneration.model === "string"
            ? {
                baseUrl: value.imageGeneration.baseUrl,
                model: value.imageGeneration.model,
                ...headerConfig(value.imageGeneration),
              }
            : DEFAULT_ACADEMIC_CONFIG.imageGeneration,
        webSearch:
          "webSearch" in value &&
          value.webSearch &&
          typeof value.webSearch === "object" &&
          "baseUrl" in value.webSearch &&
          typeof value.webSearch.baseUrl === "string"
            ? { baseUrl: value.webSearch.baseUrl, ...headerConfig(value.webSearch) }
            : DEFAULT_ACADEMIC_CONFIG.webSearch,
        personalPrompt:
          "personalPrompt" in value && typeof value.personalPrompt === "string"
            ? value.personalPrompt
            : "",
        skillIds: value.skillIds,
        answerLanguage:
          "answerLanguage" in value &&
          (value.answerLanguage === "en" || value.answerLanguage === "ko")
            ? value.answerLanguage
            : "zh",
        permissionMode:
          "permissionMode" in value
            ? value.permissionMode === "ask" || value.permissionMode === "auto"
              ? value.permissionMode
              : "restricted"
            : "allowRead" in value &&
                value.allowRead === true &&
                "allowEdits" in value &&
                value.allowEdits === true
              ? "ask"
              : "restricted",
        ...teamConfig(value),
      };
    }
  } catch {}
  return DEFAULT_ACADEMIC_CONFIG;
}
