import { describe, expect, it, vi } from "vitest";
import { LocalizedError } from "@/features/i18n";
import { DEFAULT_ACADEMIC_CONFIG } from "./academic-config";
import type { AcpEvent, AcpPermission } from "./acp-client";
import {
  readOnlyPermissionPolicy,
  type SubagentClientLike,
  startSubagentDelegation,
} from "./subagent-runner";

const SAMPLE_OPTIONS: AcpPermission["options"] = [
  { optionId: "allow-1", name: "Allow once", kind: "allow_once" },
  { optionId: "reject-1", name: "Reject once", kind: "reject_once" },
];

describe("readOnlyPermissionPolicy", () => {
  it("allows read, search, fetch, and think tool calls", () => {
    for (const kind of ["read", "search", "fetch", "think"]) {
      expect(readOnlyPermissionPolicy({ kind }, SAMPLE_OPTIONS)).toBe("allow-1");
    }
  });

  it("rejects mutating, execute, other, or missing tool kinds", () => {
    for (const kind of ["edit", "delete", "move", "execute", "other", "", undefined]) {
      expect(readOnlyPermissionPolicy(kind === undefined ? {} : { kind }, SAMPLE_OPTIONS)).toBe(
        "reject-1",
      );
    }
  });

  it("returns null when no reject_once option exists for mutating kinds", () => {
    const onlyAllow: AcpPermission["options"] = [
      { optionId: "allow-1", name: "Allow once", kind: "allow_once" },
    ];
    expect(readOnlyPermissionPolicy({ kind: "edit" }, onlyAllow)).toBeNull();
  });
});

describe("startSubagentDelegation", () => {
  it("runs tasks concurrently and isolates individual failures", async () => {
    const connectPurposes: string[] = [];
    const disconnected: string[] = [];

    const handle = startSubagentDelegation({
      tasks: [
        { agentId: "codex", task: "Verify equations", timeoutSec: 60 },
        { agentId: "claude", task: "Review tone", timeoutSec: 60 },
      ],
      cwd: "/tmp/project",
      config: DEFAULT_ACADEMIC_CONFIG,
      createClient: (onEvent): SubagentClientLike => {
        let currentId = "";
        return {
          async connect(agentId, _cwd, _launch, _replace, purpose) {
            currentId = agentId;
            connectPurposes.push(purpose ?? "none");
            if (agentId === "claude") {
              throw new LocalizedError("agent.external.authUnsupported");
            }
          },
          async prompt() {
            onEvent({ type: "text", text: "Equations " });
            onEvent({ type: "text", text: "verified." });
          },
          async cancel() {},
          async disconnect() {
            disconnected.push(currentId);
          },
        };
      },
    });

    const results = await handle.promise;
    expect(connectPurposes).toEqual(["subagent", "subagent"]);
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      agentId: "codex",
      ok: true,
      summary: "Equations verified.",
    });
    expect(results[1]).toMatchObject({
      agentId: "claude",
      ok: false,
    });
    expect(results[1]?.error).toMatch(/sign in/i);
    expect(disconnected).toEqual(expect.arrayContaining(["codex", "claude"]));
  });

  it("cancels running tasks via cancel() and disconnect()", async () => {
    const cancelSpy = vi.fn(async () => {});
    const disconnectSpy = vi.fn(async () => {});
    let releasePrompt: (() => void) | undefined;

    const handle = startSubagentDelegation({
      tasks: [{ agentId: "codex", task: "Long running task", timeoutSec: 60 }],
      cwd: "/tmp/project",
      config: DEFAULT_ACADEMIC_CONFIG,
      createClient: (_onEvent: (event: AcpEvent) => void): SubagentClientLike => ({
        async connect() {},
        prompt() {
          return new Promise<void>((_resolve, reject) => {
            releasePrompt = () => reject(new Error("cancelled"));
          });
        },
        async cancel() {
          await cancelSpy();
          releasePrompt?.();
        },
        async disconnect() {
          await disconnectSpy();
        },
      }),
    });

    await Promise.resolve();
    await Promise.resolve();
    handle.cancelAll();

    const results = await handle.promise;
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(disconnectSpy).toHaveBeenCalled();
    expect(results[0]).toMatchObject({
      agentId: "codex",
      ok: false,
      cancelled: true,
    });
  });
});
