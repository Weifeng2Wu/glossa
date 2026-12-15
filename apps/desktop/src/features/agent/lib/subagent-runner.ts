import { errorMessage, LocalizedError, type Translate } from "@/features/i18n";
import type { AcademicConfig, SubagentTaskRequest, SubagentTaskResult } from "./academic-client";
import {
  AcpClient,
  type AcpEvent,
  type AcpPermission,
  type AcpPermissionPolicy,
  type AcpRuntimePurpose,
  sharedPrompt,
} from "./acp-client";
import {
  EXTERNAL_AGENTS,
  type ExternalAgentId,
  type LaunchOverride,
} from "./external-agent-catalog";

const READ_ONLY_TOOL_KINDS = new Set(["read", "search", "fetch", "think"]);
const AUTH_ERROR_KEYS = new Set([
  "agent.external.authUnsupported",
  "agent.external.authCancelled",
  "agent.external.authStillRequired",
]);

/**
 * Best-effort read-only permission policy for delegated sub-agents.
 * Allows read/search/fetch/think tool calls and rejects mutating or unknown kinds.
 */
export const readOnlyPermissionPolicy: AcpPermissionPolicy = (
  toolCall: Record<string, unknown>,
  options: AcpPermission["options"],
): string | null => {
  const kind = typeof toolCall.kind === "string" ? toolCall.kind.toLowerCase() : "";
  if (READ_ONLY_TOOL_KINDS.has(kind)) {
    return options.find((option) => option.kind === "allow_once")?.optionId ?? null;
  }
  return options.find((option) => option.kind === "reject_once")?.optionId ?? null;
};

export type SubagentTaskStatus = "running" | "completed" | "failed" | "cancelled";

export type SubagentRunCard = {
  id: string;
  requestId: string;
  index: number;
  agentId: ExternalAgentId;
  task: string;
  status: SubagentTaskStatus;
  summary: string;
  error?: string;
  startedAt: number;
  durationMs?: number;
};

export type SubagentClientLike = {
  connect: (
    agentId: ExternalAgentId,
    cwd: string,
    launch?: LaunchOverride,
    replaceExisting?: boolean,
    purpose?: AcpRuntimePurpose,
  ) => Promise<void>;
  prompt: (text: string) => Promise<unknown>;
  cancel: () => Promise<void>;
  disconnect: () => Promise<void>;
};

export type SubagentClientFactory = (
  onEvent: (event: AcpEvent) => void,
  permissionPolicy: AcpPermissionPolicy,
) => SubagentClientLike;

export type SubagentRunHandle = {
  promise: Promise<SubagentTaskResult[]>;
  cancelTask: (index: number) => void;
  cancelAll: () => void;
};

function agentDisplayName(agentId: ExternalAgentId): string {
  return EXTERNAL_AGENTS.find((entry) => entry.id === agentId)?.name ?? agentId;
}

function formatSubagentError(
  caught: unknown,
  agentId: ExternalAgentId,
  translate?: Translate,
): string {
  if (caught instanceof LocalizedError && AUTH_ERROR_KEYS.has(caught.key)) {
    return translate
      ? translate("agent.subagents.signInRequired", { agent: agentDisplayName(agentId) })
      : `Please connect ${agentDisplayName(agentId)} once in the Agent panel to sign in first.`;
  }
  if (translate) return errorMessage(caught, translate);
  return caught instanceof Error ? caught.message : String(caught);
}

/**
 * Launches delegated read-only sub-agent tasks concurrently over ACP.
 * Each task runs in its own AcpClient with `purpose: "subagent"`; one failure
 * never aborts sibling tasks.
 */
export function startSubagentDelegation({
  tasks,
  cwd,
  config,
  skills = [],
  translate,
  onTaskUpdate,
  createClient,
}: {
  tasks: readonly SubagentTaskRequest[];
  cwd: string;
  config: AcademicConfig;
  skills?: unknown;
  translate?: Translate;
  onTaskUpdate?: (
    index: number,
    update: Partial<Pick<SubagentRunCard, "status" | "summary" | "error" | "durationMs">>,
  ) => void;
  createClient?: SubagentClientFactory;
}): SubagentRunHandle {
  const factory: SubagentClientFactory =
    createClient ?? ((onEvent, policy) => new AcpClient(onEvent, () => "ask", undefined, policy));

  const taskControllers = tasks.map(() => new AbortController());

  async function runOne(task: SubagentTaskRequest, index: number): Promise<SubagentTaskResult> {
    const startedAt = Date.now();
    const controller = taskControllers[index];
    if (!controller) {
      return {
        agentId: task.agentId,
        ok: false,
        error: "Task controller unavailable.",
        durationMs: 0,
      };
    }

    let summary = "";
    const client = factory((event) => {
      if (event.type === "text") {
        summary += event.text;
        onTaskUpdate?.(index, { summary });
      }
    }, readOnlyPermissionPolicy);

    let timedOut = false;
    const timeoutMs = Math.max(10, Math.min(600, task.timeoutSec || 180)) * 1000;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const onAbort = () => {
      void client
        .cancel()
        .catch(() => {})
        .finally(() => {
          void client.disconnect().catch(() => {});
        });
    };
    controller.signal.addEventListener("abort", onAbort, { once: true });

    try {
      if (controller.signal.aborted) {
        throw new Error(timedOut ? "Sub-agent timed out." : "Sub-agent cancelled.");
      }
      await client.connect(task.agentId, cwd, undefined, false, "subagent");
      if (controller.signal.aborted) {
        throw new Error(timedOut ? "Sub-agent timed out." : "Sub-agent cancelled.");
      }
      const promptText = sharedPrompt(config, skills, task.task, cwd);
      await client.prompt(promptText);
      const durationMs = Date.now() - startedAt;
      if (controller.signal.aborted) {
        const cancelled = !timedOut;
        const message = timedOut
          ? translate
            ? translate("agent.subagents.timedOut")
            : "Sub-agent timed out."
          : translate
            ? translate("agent.subagents.cancelled")
            : "Sub-agent cancelled.";
        onTaskUpdate?.(index, {
          status: cancelled ? "cancelled" : "failed",
          error: message,
          durationMs,
        });
        return { agentId: task.agentId, ok: false, error: message, durationMs, cancelled };
      }
      const trimmed = summary.trim();
      onTaskUpdate?.(index, { status: "completed", summary: trimmed, durationMs });
      return { agentId: task.agentId, ok: true, summary: trimmed, durationMs };
    } catch (caught) {
      const durationMs = Date.now() - startedAt;
      if (controller.signal.aborted && !timedOut) {
        const message = translate ? translate("agent.subagents.cancelled") : "Sub-agent cancelled.";
        onTaskUpdate?.(index, { status: "cancelled", error: message, durationMs });
        return { agentId: task.agentId, ok: false, error: message, durationMs, cancelled: true };
      }
      const message = timedOut
        ? translate
          ? translate("agent.subagents.timedOut")
          : "Sub-agent timed out."
        : formatSubagentError(caught, task.agentId, translate);
      onTaskUpdate?.(index, { status: "failed", error: message, durationMs });
      return { agentId: task.agentId, ok: false, error: message, durationMs };
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener("abort", onAbort);
      await client.disconnect().catch(() => {});
    }
  }

  const promise = Promise.all(tasks.map((task, index) => runOne(task, index)));

  return {
    promise,
    cancelTask(index: number) {
      taskControllers[index]?.abort();
    },
    cancelAll() {
      for (const controller of taskControllers) controller.abort();
    },
  };
}
