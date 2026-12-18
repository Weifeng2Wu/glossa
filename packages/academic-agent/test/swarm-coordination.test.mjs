import assert from "node:assert/strict";
import net from "node:net";
import test from "node:test";
import { connectBoard, handleMessage, lineReader, TOOLS } from "../src/swarm-board-mcp.mjs";
import {
  buildSwarmSystemPrompt,
  createSwarmCoordinationManager,
  normalizeSwarmConfig,
  SWARM_RUN_MARKER,
} from "../src/swarm-coordination.mjs";

const profiles = [
  {
    id: "codex-reasoning",
    agentId: "codex",
    family: "openai",
    roles: ["analyst", "verifier"],
    strengths: ["code", "bogus"],
  },
  {
    id: "claude-writer",
    agentId: "claude",
    family: "anthropic",
    roles: ["writer"],
    notes: "x".repeat(900),
  },
  { id: "no-roles", agentId: "kimi", roles: [] },
  { id: "bad id!", agentId: "kimi", roles: ["researcher"] },
  { id: "off", agentId: "kimi", roles: ["researcher"], enabled: false },
];

test("normalizeSwarmConfig keeps only enabled profiles with roles and is null when off", () => {
  assert.equal(normalizeSwarmConfig(undefined), null);
  assert.equal(normalizeSwarmConfig({ enabled: false, profiles }), null);
  assert.equal(normalizeSwarmConfig({ enabled: true, profiles: [profiles[2]] }), null);
  const config = normalizeSwarmConfig({ enabled: true, maxRounds: 9, profiles });
  assert.deepEqual(
    config.profiles.map((profile) => profile.id),
    ["codex-reasoning", "claude-writer"],
  );
  assert.equal(config.maxRounds, 5);
  assert.deepEqual(config.profiles[0].strengths, ["code"]);
  assert.equal(config.profiles[1].notes.length, 500);
});

test("the coordinator prompt names the run marker, rounds and roster", () => {
  const config = normalizeSwarmConfig({ enabled: true, maxRounds: 1, profiles });
  const prompt = buildSwarmSystemPrompt(config);
  assert.match(prompt, new RegExp(SWARM_RUN_MARKER.replace(/[[\]]/g, "\\$&")));
  assert.match(prompt, /at most 1 time/);
  assert.match(prompt, /codex-reasoning: codex \(openai\)/);
  assert.equal(buildSwarmSystemPrompt(null), "");
});

test("swarm tools validate input and round-trip through the host", async () => {
  const sent = [];
  const manager = createSwarmCoordinationManager((event) => sent.push(event));
  const config = normalizeSwarmConfig({ enabled: true, profiles });
  const tools = Object.fromEntries(manager.createTools(config).map((tool) => [tool.name, tool]));
  assert.deepEqual(Object.keys(tools).sort(), [
    "board_post",
    "board_read",
    "swarm_assign",
    "swarm_cancel",
    "swarm_merge",
    "swarm_message",
    "swarm_status",
    "swarm_wait",
  ]);
  await assert.rejects(
    tools.swarm_assign.execute("c", { taskId: "s1", role: "boss", task: "x" }),
    /Unknown swarm role/,
  );
  await assert.rejects(
    tools.swarm_assign.execute("c", { taskId: "s1", role: "writer", task: "x", profileId: "nope" }),
    /Unknown worker profile/,
  );
  await assert.rejects(
    tools.board_post.execute("c", { kind: "result", text: "x" }),
    /kind must be/,
  );
  await assert.rejects(tools.swarm_merge.execute("c", { workerIds: [] }), /at least one/);

  const pending = tools.swarm_assign.execute("c", {
    taskId: "s1",
    role: "analyst",
    task: "Analyse results.csv",
    strengths: ["code", "nonsense"],
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, "swarm_request");
  assert.equal(sent[0].action, "assign");
  assert.deepEqual(sent[0].params.strengths, ["code"]);
  assert.equal(manager.resolveResult(sent[0].id, true, { workerId: "w1" }), true);
  const output = await pending;
  assert.deepEqual(JSON.parse(output.content[0].text), { workerId: "w1" });

  const failing = tools.swarm_status.execute("c", {});
  manager.resolveResult(sent[1].id, false, undefined, "No active swarm run.");
  await assert.rejects(failing, /No active swarm run/);
  assert.equal(manager.resolveResult("unknown", true, {}), false);

  void tools.swarm_wait.execute("c", { timeoutSec: 999 }).catch(() => {});
  assert.equal(sent[2].params.timeoutSec, 120);
  assert.equal(sent[2].params.until, "any");
  manager.rejectAll();
  assert.equal(manager.pendingCount, 0);
});

test("swarm tools stop when the turn is aborted", async () => {
  const manager = createSwarmCoordinationManager(() => {});
  const config = normalizeSwarmConfig({ enabled: true, profiles });
  const wait = manager.createTools(config).find((tool) => tool.name === "swarm_wait");
  const controller = new AbortController();
  const pending = wait.execute("c", {}, controller.signal);
  controller.abort();
  await assert.rejects(pending, /aborted/);
  assert.equal(manager.pendingCount, 0);
});

test("the MCP shim answers initialize, lists only board tools and forwards calls", async () => {
  const calls = [];
  const call = async (method, params) => {
    calls.push([method, params]);
    if (method === "post") return { seq: 4 };
    throw new Error("This swarm run has ended.");
  };
  const init = await handleMessage(
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } },
    call,
  );
  assert.equal(init.result.protocolVersion, "2025-03-26");
  assert.ok(init.result.capabilities.tools);
  assert.equal(
    await handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, call),
    null,
  );
  const list = await handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, call);
  assert.deepEqual(
    list.result.tools.map((tool) => tool.name),
    TOOLS.map((tool) => tool.name),
  );
  const posted = await handleMessage(
    {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "board_post", arguments: { kind: "finding", text: "x" } },
    },
    call,
  );
  assert.deepEqual(JSON.parse(posted.result.content[0].text), { seq: 4 });
  assert.deepEqual(calls[0], ["post", { kind: "finding", text: "x" }]);
  const failed = await handleMessage(
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "board_read", arguments: {} } },
    call,
  );
  assert.equal(failed.result.isError, true);
  const unknown = await handleMessage(
    { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "constructor" } },
    call,
  );
  assert.equal(unknown.error.code, -32602);
  const missing = await handleMessage({ jsonrpc: "2.0", id: 6, method: "resources/list" }, call);
  assert.equal(missing.error.code, -32601);
});

test("the MCP shim authenticates to the board with its token", async () => {
  const server = net.createServer((socket) => {
    socket.setEncoding("utf8");
    let authenticated = false;
    socket.on(
      "data",
      lineReader((value) => {
        if (!authenticated) {
          authenticated = value.token === "secret";
          socket.write(
            `${JSON.stringify(authenticated ? { ok: true, workerId: "w1" } : { ok: false })}\n`,
          );
          if (!authenticated) socket.end();
          return;
        }
        socket.write(
          `${JSON.stringify({ id: value.id, result: { method: value.method, you: "w1" } })}\n`,
        );
      }),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await assert.rejects(connectBoard({ port, token: "wrong" }), /refused/);
    const board = await connectBoard({ port, token: "secret" });
    assert.deepEqual(await board.call("read", {}), { method: "read", you: "w1" });
    board.close();
  } finally {
    server.close();
  }
});
