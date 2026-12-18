import type { AcpPermissionPolicy } from "../acp-client";
import type { ModelFamily, SwarmRole, SwarmStrength, SwarmWorkerProfile } from "./settings";

export type RouteRequest = {
  role: SwarmRole;
  strengths?: readonly SwarmStrength[];
  profileId?: string;
  /** For verifiers: the family of the worker whose output is checked. */
  avoidFamily?: ModelFamily;
};

export type RouteResult =
  | {
      ok: true;
      profile: SwarmWorkerProfile;
      /** For verifiers: whether the family differs from the author's; null when not checked. */
      crossFamily: boolean | null;
    }
  | { ok: false; reason: "noProfile" | "busy" };

/**
 * Picks the worker profile for a subtask:
 * 1. the profile must be enabled and allow the role (and match `profileId` when given);
 * 2. a verifier must not share the author's model family, when another profile can do it;
 * 3. then the most requested strengths, then low cost, then the configured order.
 * Profiles at their own concurrency limit are skipped; if only those remain, the result
 * is `busy` so the caller can queue the subtask.
 */
export function routeWorker(
  profiles: readonly SwarmWorkerProfile[],
  request: RouteRequest,
  running: Readonly<Record<string, number>> = {},
): RouteResult {
  const eligible = profiles.filter(
    (profile) =>
      profile.enabled &&
      profile.roles.includes(request.role) &&
      (!request.profileId || profile.id === request.profileId),
  );
  if (!eligible.length) return { ok: false, reason: "noProfile" };
  const free = eligible.filter((profile) => (running[profile.id] ?? 0) < profile.maxConcurrent);
  if (!free.length) return { ok: false, reason: "busy" };

  const avoid = request.role === "verifier" ? request.avoidFamily : undefined;
  const crossFamily = (profile: SwarmWorkerProfile) =>
    avoid === undefined
      ? null
      : avoid !== "unknown" && profile.family !== "unknown" && profile.family !== avoid;
  let pool = free;
  if (avoid !== undefined) {
    const different = free.filter((profile) => crossFamily(profile) === true);
    if (different.length) pool = different;
    else if (eligible.some((profile) => crossFamily(profile) === true))
      // A cross-family verifier exists but is busy: wait for it instead of settling.
      return { ok: false, reason: "busy" };
  }
  const wanted = new Set(request.strengths ?? []);
  const score = (profile: SwarmWorkerProfile) =>
    profile.strengths.filter((strength) => wanted.has(strength)).length * 10 +
    (profile.strengths.includes("low-cost") ? 1 : 0);
  const ranked = pool
    .map((profile, index) => ({ profile, index, score: score(profile) }))
    .sort((left, right) => right.score - left.score || left.index - right.index);
  const chosen = ranked[0]?.profile;
  if (!chosen) return { ok: false, reason: "noProfile" };
  return { ok: true, profile: chosen, crossFamily: crossFamily(chosen) };
}

const READ_KINDS = ["read", "search", "fetch", "think"];

/** Tool kinds each role may run in its own lab copy. */
export function allowedKinds(role: SwarmRole, allowAnalystCode: boolean): readonly string[] {
  switch (role) {
    case "writer":
      return [...READ_KINDS, "edit"];
    case "analyst":
      return allowAnalystCode ? [...READ_KINDS, "edit", "execute", "delete", "move"] : READ_KINDS;
    default:
      return READ_KINDS;
  }
}

/**
 * Best-effort ACP permission policy for a swarm role. Allowed kinds get `allow_once`,
 * everything else `reject_once`. Agents that run native tools without asking are not
 * stopped by this; their changes still stay in the worker's lab copy.
 */
const BOARD_TOOL = /glossa-swarm-board\W*_*(board_read|board_post|task_claim|task_release)\b/i;
const NEVER_FOR_BOARD = new Set(["edit", "execute", "delete", "move"]);

/** True for a call to the swarm board's own MCP tools, however the agent names them. */
export function isBoardToolCall(toolCall: { kind?: unknown; title?: unknown }): boolean {
  const kind = typeof toolCall.kind === "string" ? toolCall.kind.toLowerCase() : "";
  return (
    typeof toolCall.title === "string" &&
    BOARD_TOOL.test(toolCall.title) &&
    !NEVER_FOR_BOARD.has(kind)
  );
}

export function rolePermissionPolicy(
  role: SwarmRole,
  allowAnalystCode: boolean,
): AcpPermissionPolicy {
  const allowed = new Set(allowedKinds(role, allowAnalystCode));
  return (toolCall, options) => {
    const kind = typeof toolCall.kind === "string" ? toolCall.kind.toLowerCase() : "";
    const wanted = allowed.has(kind) || isBoardToolCall(toolCall) ? "allow_once" : "reject_once";
    return options.find((option) => option.kind === wanted)?.optionId ?? null;
  };
}
