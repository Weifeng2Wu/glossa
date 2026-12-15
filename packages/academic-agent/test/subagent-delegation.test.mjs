import assert from "node:assert/strict";
import test from "node:test";
import { digest } from "../src/library.mjs";
import {
  buildSubagentSystemPrompt,
  createSubagentDelegationManager,
  normalizeSubagentsConfig,
} from "../src/subagent-delegation.mjs";

test("normalizeSubagentsConfig returns null when disabled or empty so identity is unchanged", () => {
  assert.equal(normalizeSubagentsConfig(undefined), null);
  assert.equal(normalizeSubagentsConfig({ enabled: false, agents: [{ id: "codex" }] }), null);
  assert.equal(normalizeSubagentsConfig({ enabled: true, agents: [] }), null);
  assert.equal(
    normalizeSubagentsConfig({ enabled: true, agents: [{ id: "codex", enabled: false }] }),
    null,
  );

  const baseIdentity = digest(JSON.stringify({ project: "/tmp/p", permissionMode: "ask" }));
  const offSubagents = normalizeSubagentsConfig({ enabled: false, agents: [{ id: "codex" }] });
  const identityWhenOff = digest(
    JSON.stringify({
      project: "/tmp/p",
      permissionMode: "ask",
      ...(offSubagents ? { subagents: digest(JSON.stringify(offSubagents)) } : {}),
    }),
  );
  assert.equal(identityWhenOff, baseIdentity);
});

test("createTool registers delegate_agents only when enabled and resolves subagent_result", async () => {
  const sent = [];
  const manager = createSubagentDelegationManager((event) => sent.push(event));
  assert.equal(manager.createTool(null), null);

  const config = normalizeSubagentsConfig({
    enabled: true,
    agents: [
      { id: "codex", name: "Codex", specialty: "Code and math verification" },
      { id: "claude", name: "Claude Code", specialty: "Writing critique" },
    ],
  });
  const tool = manager.createTool(config);
  assert.ok(tool);
  assert.equal(tool.name, "delegate_agents");
  assert.deepEqual(tool.parameters.properties.tasks.items.properties.agentId.enum, [
    "codex",
    "claude",
  ]);
  assert.match(buildSubagentSystemPrompt(config), /Code and math verification/);

  const promise = tool.execute("call-1", {
    tasks: [
      { agentId: "codex", task: "Check equations in section 2", timeoutSec: 120 },
      { agentId: "claude", task: "Critique abstract clarity" },
    ],
  });

  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, "subagent_request");
  assert.equal(sent[0].tasks.length, 2);
  assert.equal(sent[0].tasks[1].timeoutSec, 180);

  const resolved = manager.resolveResult(sent[0].id, [
    { agentId: "codex", ok: true, summary: "Equations look consistent.", durationMs: 1200 },
    { agentId: "claude", ok: false, error: "Agent is not signed in.", durationMs: 50 },
  ]);
  assert.equal(resolved, true);

  const result = await promise;
  const parsed = JSON.parse(result.content[0].text);
  assert.equal(parsed.results.length, 2);
  assert.equal(parsed.results[0].ok, true);
  assert.equal(parsed.results[1].ok, false);
  assert.equal(manager.pendingCount, 0);
});

test("rejectAll rejects pending delegations on abort", async () => {
  const sent = [];
  const manager = createSubagentDelegationManager((event) => sent.push(event));
  const config = normalizeSubagentsConfig({
    enabled: true,
    agents: [{ id: "codex", name: "Codex" }],
  });
  const tool = manager.createTool(config);
  const promise = tool.execute("call-abort", {
    tasks: [{ agentId: "codex", task: "Inspect proof" }],
  });
  assert.equal(manager.pendingCount, 1);
  manager.rejectAll("Aborted by user");
  await assert.rejects(promise, /Aborted by user/);
  assert.equal(manager.pendingCount, 0);
});

test("timeout rejects pending delegation when host does not respond", async () => {
  const sent = [];
  const manager = createSubagentDelegationManager((event) => sent.push(event), { graceMs: -9_950 });
  const config = normalizeSubagentsConfig({
    enabled: true,
    agents: [{ id: "codex", name: "Codex" }],
  });
  const tool = manager.createTool(config);
  const promise = tool.execute("call-timeout", {
    tasks: [{ agentId: "codex", task: "Slow analysis", timeoutSec: 10 }],
  });
  await assert.rejects(promise, /timed out/i);
  assert.equal(manager.pendingCount, 0);
});

test("signal abort rejects pending delegation immediately", async () => {
  const sent = [];
  const manager = createSubagentDelegationManager((event) => sent.push(event));
  const config = normalizeSubagentsConfig({
    enabled: true,
    agents: [{ id: "codex", name: "Codex" }],
  });
  const tool = manager.createTool(config);
  const controller = new AbortController();
  const promise = tool.execute(
    "call-signal",
    { tasks: [{ agentId: "codex", task: "Cancel me" }] },
    controller.signal,
  );
  controller.abort();
  await assert.rejects(promise, /aborted/i);
  assert.equal(manager.pendingCount, 0);
});
