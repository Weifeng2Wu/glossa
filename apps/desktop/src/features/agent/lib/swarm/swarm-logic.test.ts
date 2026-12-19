import { describe, expect, it } from "vitest";
import { SWARM_RUN_MARKER as BRIDGE_MARKER } from "../../../../../../../packages/academic-agent/src/swarm-coordination.mjs";
import { citationKeys, matchLines, merge3 } from "./merge";
import { allowedKinds, isBoardToolCall, rolePermissionPolicy, routeWorker } from "./routing";
import {
  DEFAULT_SWARM_SETTINGS,
  defaultProfile,
  delegationTargets,
  displaySwarmPrompt,
  inferFamily,
  normalizeSwarmSettings,
  SWARM_RUN_MARKER,
  type SwarmWorkerProfile,
  swarmBridgePayload,
  swarmTask,
} from "./settings";

const profile = (
  patch: Partial<SwarmWorkerProfile> & Pick<SwarmWorkerProfile, "id">,
): SwarmWorkerProfile => ({
  ...defaultProfile("claude"),
  ...patch,
});

describe("swarm settings", () => {
  it("defaults match the documented values", () => {
    expect(normalizeSwarmSettings(undefined)).toEqual(DEFAULT_SWARM_SETTINGS);
    expect(DEFAULT_SWARM_SETTINGS).toMatchObject({
      enabled: false,
      maxConcurrent: 3,
      maxMinutes: 20,
      maxRounds: 2,
      copyLimitGb: 2,
      allowAnalystCode: true,
      confirmBeforeStart: true,
    });
  });

  it("clamps limits and drops invalid or duplicate profiles", () => {
    const settings = normalizeSwarmSettings({
      enabled: true,
      maxConcurrent: 40,
      maxMinutes: 1,
      maxRounds: -3,
      copyLimitGb: 0.7,
      allowAnalystCode: false,
      profiles: [
        { id: "codex", agentId: "codex", roles: ["analyst", "boss"], strengths: ["code", "x"] },
        { id: "codex", agentId: "codex", roles: ["writer"] },
        { id: "bad id", agentId: "codex", roles: ["writer"] },
        { id: "ghost", agentId: "not-an-agent", roles: ["writer"] },
        {
          id: "pi-gemini",
          agentId: "pi",
          modelId: "gemini-3-pro",
          roles: ["verifier"],
          maxConcurrent: 99,
        },
      ],
    });
    expect(settings).toMatchObject({
      maxConcurrent: 6,
      maxMinutes: 5,
      maxRounds: 0,
      copyLimitGb: 0.5,
      allowAnalystCode: false,
    });
    expect(settings.profiles.map((entry) => entry.id)).toEqual(["codex", "pi-gemini"]);
    expect(settings.profiles[0]).toMatchObject({
      roles: ["analyst"],
      strengths: ["code"],
      family: "openai",
    });
    expect(settings.profiles[1]).toMatchObject({ family: "google", maxConcurrent: 6 });
  });

  it("infers model families from agents and model ids", () => {
    expect(inferFamily("claude")).toBe("anthropic");
    expect(inferFamily("codex")).toBe("openai");
    expect(inferFamily("antigravity")).toBe("google");
    expect(inferFamily("opencode")).toBe("unknown");
    expect(inferFamily("opencode", "deepseek-v4")).toBe("deepseek");
    expect(inferFamily("qoder", "qwen3-coder")).toBe("alibaba");
    expect(inferFamily("pi", "claude-sonnet-5-5")).toBe("anthropic");
  });

  it("sends the bridge only enabled profiles, and nothing when off", () => {
    expect(swarmBridgePayload(undefined)).toBeUndefined();
    expect(
      swarmBridgePayload({ ...DEFAULT_SWARM_SETTINGS, profiles: [defaultProfile("codex")] }),
    ).toBeUndefined();
    const payload = swarmBridgePayload({
      ...DEFAULT_SWARM_SETTINGS,
      enabled: true,
      profiles: [defaultProfile("codex"), { ...defaultProfile("kimi"), enabled: false }],
    });
    expect(payload?.profiles.map((entry) => entry.id)).toEqual(["codex"]);
    expect(payload?.maxRounds).toBe(2);
  });

  it("uses the same run marker as the bridge and hides it in the chat", () => {
    expect(SWARM_RUN_MARKER).toBe(BRIDGE_MARKER);
    expect(displaySwarmPrompt(`${SWARM_RUN_MARKER}\nWrite the intro`)).toBe(
      "/swarm Write the intro",
    );
    expect(displaySwarmPrompt("Plain message")).toBe("Plain message");
  });

  it("recognises /swarm messages", () => {
    expect(swarmTask("/swarm analyse results")).toBe("analyse results");
    expect(swarmTask("  /SWARM\nwrite the intro")).toBe("write the intro");
    expect(swarmTask("/swarm")).toBe("");
    expect(swarmTask("/swarmy")).toBeNull();
    expect(swarmTask("please /swarm")).toBeNull();
  });
});

describe("swarm routing", () => {
  const profiles = [
    profile({
      id: "claude",
      family: "anthropic",
      roles: ["writer", "verifier"],
      strengths: ["prose-en"],
    }),
    profile({
      id: "codex",
      agentId: "codex",
      family: "openai",
      roles: ["analyst", "verifier"],
      strengths: ["code", "math"],
    }),
    profile({
      id: "deepseek",
      agentId: "deepseek",
      family: "deepseek",
      roles: ["analyst", "verifier"],
      strengths: ["math", "low-cost"],
    }),
  ];

  it("picks by role and strengths, then low cost, then order", () => {
    const code = routeWorker(profiles, { role: "analyst", strengths: ["code"] });
    expect(code.ok && code.profile.id).toBe("codex");
    const math = routeWorker(profiles, { role: "analyst", strengths: ["math"] });
    expect(math.ok && math.profile.id).toBe("deepseek");
    expect(routeWorker(profiles, { role: "researcher" })).toEqual({
      ok: false,
      reason: "noProfile",
    });
    const named = routeWorker(profiles, {
      role: "analyst",
      profileId: "codex",
      strengths: ["low-cost"],
    });
    expect(named.ok && named.profile.id).toBe("codex");
  });

  it("keeps verifiers out of the author's family", () => {
    const review = routeWorker(profiles, {
      role: "verifier",
      avoidFamily: "openai",
      strengths: ["code"],
    });
    expect(review.ok && review.profile.id).toBe("deepseek");
    expect(review.ok && review.crossFamily).toBe(true);
    const onlySame = routeWorker([profiles[1] as SwarmWorkerProfile], {
      role: "verifier",
      avoidFamily: "openai",
    });
    expect(onlySame.ok && onlySame.crossFamily).toBe(false);
    const unknownAuthor = routeWorker(profiles, { role: "verifier", avoidFamily: "unknown" });
    expect(unknownAuthor.ok && unknownAuthor.crossFamily).toBe(false);
  });

  it("waits for a busy cross-family verifier instead of settling for the same family", () => {
    const busy = routeWorker(
      profiles,
      { role: "verifier", avoidFamily: "anthropic" },
      { codex: 1, deepseek: 1 },
    );
    expect(busy).toEqual({ ok: false, reason: "busy" });
    const other = routeWorker(profiles, { role: "analyst" }, { codex: 1 });
    expect(other.ok && other.profile.id).toBe("deepseek");
  });

  it("grants tool kinds per role", () => {
    const options = [
      { optionId: "yes", name: "Allow", kind: "allow_once" },
      { optionId: "no", name: "Reject", kind: "reject_once" },
    ];
    expect(rolePermissionPolicy("researcher", true)({ kind: "edit" }, options)).toBe("no");
    expect(rolePermissionPolicy("researcher", true)({ kind: "read" }, options)).toBe("yes");
    expect(rolePermissionPolicy("writer", true)({ kind: "edit" }, options)).toBe("yes");
    expect(rolePermissionPolicy("writer", true)({ kind: "execute" }, options)).toBe("no");
    expect(
      rolePermissionPolicy("researcher", false)(
        { kind: "other", title: "glossa-swarm-board_board_post" },
        options,
      ),
    ).toBe("yes");
    expect(
      rolePermissionPolicy("researcher", false)({ kind: "other", title: "shell" }, options),
    ).toBe("no");
    expect(rolePermissionPolicy("analyst", true)({ kind: "execute" }, options)).toBe("yes");
    expect(rolePermissionPolicy("analyst", false)({ kind: "execute" }, options)).toBe("no");
    expect(rolePermissionPolicy("analyst", true)({}, options)).toBe("no");
    expect(rolePermissionPolicy("verifier", true)({ kind: "read" }, [])).toBeNull();
    expect(allowedKinds("verifier", true)).not.toContain("edit");
  });

  it("recognises board tools across agent naming styles but never for writes", () => {
    for (const title of [
      "glossa-swarm-board_board_read",
      "mcp__glossa-swarm-board__board_post",
      "glossa-swarm-board/task_claim",
      "glossa-swarm-board.task_release",
    ])
      expect(isBoardToolCall({ kind: "other", title })).toBe(true);
    expect(isBoardToolCall({ kind: "execute", title: "glossa-swarm-board_board_post" })).toBe(
      false,
    );
    expect(isBoardToolCall({ kind: "edit", title: "mcp__glossa-swarm-board__board_post" })).toBe(
      false,
    );
    expect(isBoardToolCall({ kind: "other", title: "other-server_board_post" })).toBe(false);
  });
});

describe("three-way merge", () => {
  const base = ["\\section{Intro}", "A", "B", "C", "\\section{Method}", "D", "E", ""].join("\n");

  it("combines edits to different regions", () => {
    const ours = base.replace("A", "A1");
    const theirs = base.replace("E", "E2");
    expect(merge3(base, ours, theirs)).toEqual({
      ok: true,
      text: base.replace("A", "A1").replace("E", "E2"),
    });
  });

  it("takes either side when the other is unchanged and merges identical edits once", () => {
    const edited = base.replace("C", "C!");
    expect(merge3(base, base, edited)).toEqual({ ok: true, text: edited });
    expect(merge3(base, edited, base)).toEqual({ ok: true, text: edited });
    expect(merge3(base, edited, edited)).toEqual({ ok: true, text: edited });
  });

  it("handles insertions and deletions next to other edits", () => {
    const ours = base.replace("B\n", "");
    const theirs = base.replace("D", "D\nD2");
    expect(merge3(base, ours, theirs)).toEqual({ ok: true, text: ours.replace("D", "D\nD2") });
  });

  it("reports overlapping edits as conflicts and keeps ours", () => {
    const ours = base.replace("B", "B-ours");
    const theirs = base.replace("B", "B-theirs");
    const result = merge3(base, ours, theirs);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.text).toBe(ours);
    expect(result.conflicts).toEqual([
      { baseLine: 3, base: ["B"], ours: ["B-ours"], theirs: ["B-theirs"] },
    ]);
  });

  it("matches lines in large files with patience anchors", () => {
    const left = Array.from({ length: 5000 }, (_, index) => `line ${index}`);
    const right = [...left];
    right.splice(2500, 1, "changed");
    right.splice(10, 0, "inserted");
    const pairs = matchLines(left, right);
    expect(pairs.length).toBe(4999);
    for (let index = 1; index < pairs.length; index += 1) {
      const [a, b] = pairs[index] as [number, number];
      const [pa, pb] = pairs[index - 1] as [number, number];
      expect(a > pa && b > pb).toBe(true);
    }
  });

  it("extracts LaTeX and Pandoc citation keys", () => {
    expect([
      ...citationKeys(
        "See \\citep[p.~3]{smith2020, doe21} and \\cite{x} [@lee2019; see @kim2020, p. 4].",
      ),
    ]).toEqual(["smith2020", "doe21", "x", "lee2019", "kim2020"]);
  });
});

describe("delegation targets from the shared team", () => {
  it("lists each enabled agent once with its first specialty, else the fallback", () => {
    const targets = delegationTargets(
      [
        profile({ id: "claude-a", agentId: "claude", notes: "" }),
        profile({ id: "claude-b", agentId: "claude", notes: "Reviews prose" }),
        profile({ id: "codex", agentId: "codex", notes: "  " }),
        profile({ id: "kimi", agentId: "kimi", enabled: false, notes: "Long documents" }),
      ],
      (agentId) => `default ${agentId}`,
    );
    expect(targets).toEqual([
      { agentId: "claude", specialty: "Reviews prose" },
      { agentId: "codex", specialty: "default codex" },
    ]);
  });
});
