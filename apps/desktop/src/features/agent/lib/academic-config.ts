import { appStorage } from "@/lib/storage/app-storage";
import { readCapabilityProfiles } from "../../../../../../packages/academic-agent/src/model-capabilities.mjs";
import type { AcademicConfig, SubagentEntryConfig, SubagentsConfig } from "./academic-client";
import { EXTERNAL_AGENTS, type ExternalAgentId } from "./external-agent-catalog";
import { normalizeSwarmSettings } from "./swarm/settings";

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

function subagentsConfig(value: object): { subagents?: SubagentsConfig } {
  if (!("subagents" in value) || !value.subagents || typeof value.subagents !== "object") {
    return {};
  }
  const raw = value.subagents as Record<string, unknown>;
  const enabled = raw.enabled === true;
  const agents: SubagentEntryConfig[] = [];
  if (Array.isArray(raw.agents)) {
    const seen = new Set<string>();
    for (const item of raw.agents) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      if (typeof entry.id !== "string" || !VALID_EXTERNAL_IDS.has(entry.id) || seen.has(entry.id))
        continue;
      seen.add(entry.id);
      agents.push({
        id: entry.id as ExternalAgentId,
        enabled: entry.enabled === true,
        specialty: typeof entry.specialty === "string" ? entry.specialty.slice(0, 500) : "",
      });
    }
  }
  return { subagents: { enabled, agents } };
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
        ...subagentsConfig(value),
        ...("swarm" in value && value.swarm ? { swarm: normalizeSwarmSettings(value.swarm) } : {}),
      };
    }
  } catch {}
  return DEFAULT_ACADEMIC_CONFIG;
}
