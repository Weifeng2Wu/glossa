import { randomUUID } from "node:crypto";

export const MAX_DELEGATED_TASKS = 3;
export const DEFAULT_SUBAGENT_TIMEOUT_SEC = 180;
export const MAX_SUBAGENT_TIMEOUT_SEC = 600;
export const MIN_SUBAGENT_TIMEOUT_SEC = 10;
export const SUBAGENT_FALLBACK_GRACE_MS = 30_000;

/**
 * Validates and normalizes the `subagents` section of a `configure` command.
 * Returns `null` when multi-agent delegation is disabled or has no enabled agents.
 */
export function normalizeSubagentsConfig(raw) {
  if (!raw || typeof raw !== "object" || raw.enabled !== true || !Array.isArray(raw.agents)) {
    return null;
  }
  const seen = new Set();
  const agents = [];
  for (const entry of raw.agents) {
    if (!entry || typeof entry !== "object" || entry.enabled === false) continue;
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    if (!id || id.length > 64 || seen.has(id)) continue;
    seen.add(id);
    const name =
      typeof entry.name === "string" && entry.name.trim() ? entry.name.trim().slice(0, 120) : id;
    const specialty =
      typeof entry.specialty === "string" ? entry.specialty.trim().slice(0, 500) : "";
    agents.push({ id, name, specialty });
  }
  if (agents.length === 0) return null;
  return { enabled: true, agents };
}

/**
 * Builds the conditional delegation instructions appended to the system prompt
 * only when sub-agent delegation is enabled (leaving CORE_POLICY untouched).
 */
export function buildSubagentSystemPrompt(config) {
  if (!config || !Array.isArray(config.agents) || config.agents.length === 0) return "";
  const roster = config.agents
    .map(
      (agent) =>
        `- ${agent.id} (${agent.name}): ${agent.specialty || "General read-only analysis"}`,
    )
    .join("\n");
  return [
    "Sub-agent delegation (delegate_agents) is enabled for read-only subtasks:",
    "- Handle literature library queries, reading project files, and small single-file edits yourself without delegating.",
    "- Delegate only when a subtask genuinely benefits from an external agent's specialty or can run as an independent parallel analysis subtask.",
    "- Sub-agents run in read-only mode (best-effort) inside the review workspace. Keep all actual manuscript edits under Glossa after reviewing sub-agent findings.",
    "- Pass each task a complete goal, relevant context, and expected output format. At most 3 tasks per call.",
    "Available sub-agents:",
    roster,
  ].join("\n");
}

function clampTimeoutSec(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_SUBAGENT_TIMEOUT_SEC;
  return Math.max(MIN_SUBAGENT_TIMEOUT_SEC, Math.min(MAX_SUBAGENT_TIMEOUT_SEC, Math.round(value)));
}

/**
 * Manages pending `subagent_request` round-trips between the bridge and the desktop host.
 */
export function createSubagentDelegationManager(send, options = {}) {
  const pending = new Map();
  const graceMs =
    typeof options.graceMs === "number" ? options.graceMs : SUBAGENT_FALLBACK_GRACE_MS;

  function resolveResult(requestId, results) {
    const entry = pending.get(requestId);
    if (!entry) return false;
    entry.finish(results);
    return true;
  }

  function rejectAll(reason = "Sub-agent delegation cancelled.") {
    for (const entry of [...pending.values()]) {
      entry.fail(new Error(reason));
    }
  }

  function createTool(config) {
    if (!config || !Array.isArray(config.agents) || config.agents.length === 0) return null;
    const enabledIds = config.agents.map((agent) => agent.id);
    const enabledSet = new Set(enabledIds);
    const rosterSummary = config.agents
      .map((agent) => `${agent.id} (${agent.name}): ${agent.specialty || "General analysis"}`)
      .join("; ");

    return {
      name: "delegate_agents",
      label: "Delegate to sub-agents",
      description: `Delegate up to ${MAX_DELEGATED_TASKS} independent read-only analysis subtasks concurrently to enabled external agents and wait for all summaries. Enabled agents: ${rosterSummary}.`,
      parameters: {
        type: "object",
        properties: {
          tasks: {
            type: "array",
            minItems: 1,
            maxItems: MAX_DELEGATED_TASKS,
            description: `Up to ${MAX_DELEGATED_TASKS} independent read-only subtasks to run concurrently.`,
            items: {
              type: "object",
              properties: {
                agentId: {
                  type: "string",
                  enum: enabledIds,
                  description: "ID of an enabled external sub-agent.",
                },
                task: {
                  type: "string",
                  minLength: 1,
                  maxLength: 32000,
                  description: "Complete goal, necessary context, and expected output format.",
                },
                timeoutSec: {
                  type: "number",
                  minimum: MIN_SUBAGENT_TIMEOUT_SEC,
                  maximum: MAX_SUBAGENT_TIMEOUT_SEC,
                  description: `Optional timeout in seconds (default ${DEFAULT_SUBAGENT_TIMEOUT_SEC}, max ${MAX_SUBAGENT_TIMEOUT_SEC}).`,
                },
              },
              required: ["agentId", "task"],
              additionalProperties: false,
            },
          },
        },
        required: ["tasks"],
        additionalProperties: false,
      },
      async execute(_callId, args, signal) {
        if (!args || !Array.isArray(args.tasks) || args.tasks.length === 0) {
          throw new Error("delegate_agents requires at least one task.");
        }
        if (args.tasks.length > MAX_DELEGATED_TASKS) {
          throw new Error(
            `delegate_agents supports at most ${MAX_DELEGATED_TASKS} tasks per call.`,
          );
        }
        const normalizedTasks = args.tasks.map((item) => {
          if (!item || typeof item !== "object") {
            throw new Error("Each delegated task must be an object.");
          }
          const agentId = typeof item.agentId === "string" ? item.agentId.trim() : "";
          if (!enabledSet.has(agentId)) {
            throw new Error(`Sub-agent "${agentId}" is not enabled.`);
          }
          const task = typeof item.task === "string" ? item.task.trim() : "";
          if (!task) {
            throw new Error("Delegated task instructions must not be empty.");
          }
          return {
            agentId,
            task: task.slice(0, 32000),
            timeoutSec: clampTimeoutSec(item.timeoutSec),
          };
        });

        const maxTimeoutMs =
          Math.max(...normalizedTasks.map((item) => item.timeoutSec)) * 1000 + graceMs;

        const results = await new Promise((resolve, reject) => {
          if (signal?.aborted) {
            reject(new Error("Sub-agent delegation aborted."));
            return;
          }
          const id = randomUUID();
          const cleanup = () => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", onAbort);
            pending.delete(id);
          };
          const finish = (value) => {
            cleanup();
            resolve(value);
          };
          const fail = (error) => {
            cleanup();
            reject(error);
          };
          const onAbort = () => fail(new Error("Sub-agent delegation aborted."));
          const timer = setTimeout(
            () => fail(new Error("Sub-agent delegation timed out.")),
            maxTimeoutMs,
          );
          pending.set(id, { finish, fail });
          signal?.addEventListener("abort", onAbort, { once: true });
          send({ type: "subagent_request", id, tasks: normalizedTasks });
        });

        return {
          content: [{ type: "text", text: JSON.stringify({ results }) }],
          details: {},
        };
      },
    };
  }

  return {
    createTool,
    resolveResult,
    rejectAll,
    get pendingCount() {
      return pending.size;
    },
  };
}
