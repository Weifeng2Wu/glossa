import { appStorage } from "@/lib/storage/app-storage";
import type { ExternalAgentId } from "./external-agent-catalog";

const KEY = "glossa-acp-model-v1";

function preferences(): Record<string, string> {
  try {
    const value: unknown = JSON.parse(appStorage.getItem(KEY) ?? "{}");
    if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

/** The model last chosen for an ACP Agent, applied to each new session it starts. */
export function preferredAcpModel(agent: ExternalAgentId): string | undefined {
  return preferences()[agent];
}

export function rememberAcpModel(agent: ExternalAgentId, modelId: string) {
  appStorage.setItem(KEY, JSON.stringify({ ...preferences(), [agent]: modelId }));
}
