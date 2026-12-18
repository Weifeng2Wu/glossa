import { afterEach, describe, expect, it, vi } from "vitest";
import type { AcademicConfig } from "../academic-client";
import type { AcpConnectOptions, AcpEvent } from "../acp-client";
import {
  type BoardMessage,
  SwarmController,
  type SwarmSnapshot,
  type WorkerChange,
} from "./controller";
import { DEFAULT_SWARM_SETTINGS, defaultProfile, type SwarmSettings } from "./settings";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

const config = {
  answerLanguage: "en",
  permissionMode: "ask",
  personalPrompt: "",
} as unknown as AcademicConfig;

type FakeClient = {
  agentId?: string;
  options?: AcpConnectOptions;
  prompts: string[];
  models: string[];
  emit: (event: AcpEvent) => void;
  finish: (text?: string) => void;
  cancelled: boolean;
  disconnected: boolean;
};

function harness(settings: Partial<SwarmSettings> = {}) {
  const calls: [string, Record<string, unknown> | undefined][] = [];
  const clients: FakeClient[] = [];
  const changes = new Map<string, WorkerChange[]>();
  const review = new Map<string, string | null>();
  const files: Record<string, string> = {};
  let seq = 0;
  let boardHandler: ((event: { payload: unknown }) => void) | null = null;
  const snapshots: SwarmSnapshot[] = [];
  const invoke = vi.fn(async (command: string, args?: Record<string, unknown>) => {
    calls.push([command, args]);
    switch (command) {
      case "swarm_open":
        return { runId: args?.runId, port: 4242, node: "/node", shim: "/shim.mjs" };
      case "swarm_worker_prepare":
        return {
          dir: `/lab/${String(args?.workerId)}`,
          token: `token-${String(args?.workerId)}`,
          port: 4242,
          files: 3,
        };
      case "swarm_board_post": {
        const post = args?.post as { author: string; kind: string; text: string; taskId?: string };
        seq += 1;
        const message: BoardMessage = { seq, ts: 0, runId: String(args?.runId), ...post };
        boardHandler?.({ payload: { runId: args?.runId, message } });
        return message;
      }
      case "swarm_worker_changes":
        return changes.get(String(args?.workerId)) ?? [];
      case "swarm_review_read":
        return review.get(String(args?.path)) ?? null;
      case "swarm_review_write":
        review.set(String(args?.path), (args?.content as string | null) ?? null);
        return undefined;
      case "get_file_tree":
        // Like the real command: paths relative to the project.
        return [{ name: "refs.bib", path: "refs.bib", type: "file" }];
      case "read_file":
        return files[String(args?.path)] ?? "";
      default:
        return undefined;
    }
  });
  const listen = vi.fn(async (_event: string, handler: (event: { payload: unknown }) => void) => {
    boardHandler = handler;
    return () => {
      boardHandler = null;
    };
  });
  const profiles = [
    {
      ...defaultProfile("codex"),
      id: "codex",
      roles: ["analyst", "verifier"] as SwarmSettings["profiles"][number]["roles"],
    },
    {
      ...defaultProfile("claude"),
      id: "claude",
      roles: ["writer", "verifier"] as SwarmSettings["profiles"][number]["roles"],
    },
  ];
  const controller = new SwarmController({
    settings: { ...DEFAULT_SWARM_SETTINGS, enabled: true, profiles, ...settings },
    config,
    project: "/p",
    onChange: (snapshot) => snapshots.push(snapshot),
    invoke: invoke as never,
    listen: listen as never,
    createClient: (onEvent) => {
      let resolvePrompt: (() => void) | null = null;
      const client: FakeClient = {
        prompts: [],
        models: [],
        emit: onEvent,
        finish: (text) => {
          if (text) onEvent({ type: "text", text });
          resolvePrompt?.();
        },
        cancelled: false,
        disconnected: false,
      };
      clients.push(client);
      return {
        async connect(agentId, _cwd, _launch, _replace, _purpose, options) {
          client.agentId = agentId;
          client.options = options;
        },
        prompt(text) {
          client.prompts.push(text);
          return new Promise<void>((resolve) => {
            resolvePrompt = resolve;
          });
        },
        async setModel(modelId) {
          client.models.push(modelId);
        },
        async cancel() {
          client.cancelled = true;
          resolvePrompt?.();
        },
        async disconnect() {
          client.disconnected = true;
        },
      };
    },
  });
  return {
    controller,
    calls,
    clients,
    changes,
    review,
    files,
    snapshots,
    post: (m: Omit<BoardMessage, "seq" | "ts" | "runId">) => {
      seq += 1;
      boardHandler?.({
        payload: {
          runId: controller.runId,
          message: { seq, ts: 0, runId: controller.runId, ...m },
        },
      });
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => vi.useRealTimers());

describe("SwarmController", () => {
  it("opens a run, launches a worker in its lab copy with the board injected, and records its result", async () => {
    const { controller, calls, clients } = harness({ maxConcurrent: 4 });
    await controller.open();
    expect(calls[0]).toEqual(["external_agent_set_subagent_limit", { limit: 4 }]);
    expect(calls[1]?.[0]).toBe("swarm_open");
    expect(calls[1]?.[1]).toMatchObject({ copyLimitMb: 2048 });

    const assigned = await controller.handle("assign", {
      taskId: "s1",
      role: "analyst",
      task: "Analyse data.csv",
      strengths: ["code"],
    });
    expect(assigned).toMatchObject({ workerId: "w1", profile: "codex", family: "openai" });
    await settle();
    const client = clients[0] as FakeClient;
    expect(client.agentId).toBe("codex");
    expect(client.options?.swarmWorker).toEqual({ runId: controller.runId, workerId: "w1" });
    expect(client.options?.mcpServers?.[0]).toEqual({
      name: "glossa-swarm-board",
      command: "/node",
      args: ["/shim.mjs"],
      env: [
        { name: "GLOSSA_SWARM_PORT", value: "4242" },
        { name: "GLOSSA_SWARM_TOKEN", value: "token-w1" },
      ],
    });
    expect(client.prompts[0]).toContain("Role: analyst");
    expect(client.prompts[0]).toContain("Analyse data.csv");

    const waiting = controller.handle("wait", { until: "any", timeoutSec: 30 });
    client.finish("Mean accuracy 0.91 from analysis/run.py");
    const result = (await waiting) as {
      timedOut: boolean;
      messages: BoardMessage[];
      workers: { status: string }[];
    };
    expect(result.timedOut).toBe(false);
    expect(result.workers[0]?.status).toBe("idle");
    expect(result.messages.at(-1)).toMatchObject({
      author: "w1",
      kind: "result",
      text: "Mean accuracy 0.91 from analysis/run.py",
    });
  });

  it("does not repeat a result the worker already posted itself", async () => {
    const { controller, calls, clients, post } = harness();
    await controller.open();
    await controller.handle("assign", { taskId: "s1", role: "analyst", task: "x" });
    await settle();
    post({ author: "w1", kind: "result", text: "Posted by the worker" });
    (clients[0] as FakeClient).finish("Final text");
    await settle();
    expect(calls.filter(([command]) => command === "swarm_board_post")).toHaveLength(0);
  });

  it("queues work beyond the concurrency limit and starts it when a slot frees", async () => {
    const { controller, clients } = harness({ maxConcurrent: 1 });
    await controller.open();
    await controller.handle("assign", { taskId: "s1", role: "analyst", task: "a" });
    const second = await controller.handle("assign", {
      taskId: "s2",
      role: "writer",
      task: "b",
      files: ["intro.tex"],
    });
    expect(second).toMatchObject({ workerId: "w2", status: "queued" });
    await settle();
    expect(clients).toHaveLength(1);
    (clients[0] as FakeClient).finish("done");
    await settle();
    await settle();
    expect(clients).toHaveLength(2);
    expect(controller.state.workers.find((worker) => worker.id === "w2")?.status).toBe("running");
  });

  it("claims a writer's files and gives verifiers a different family and the author's changes", async () => {
    const { controller, calls, clients, changes } = harness({ maxConcurrent: 3 });
    await controller.open();
    await controller.handle("assign", {
      taskId: "s1",
      role: "writer",
      task: "Rewrite intro",
      files: ["intro.tex"],
    });
    await settle();
    expect(calls).toContainEqual([
      "swarm_claim",
      { runId: controller.runId, holder: "w1", params: { path: "intro.tex" }, release: false },
    ]);
    changes.set("w1", [
      {
        path: "intro.tex",
        status: "modified",
        category: "document",
        size: 9,
        before: "Old intro",
        after: "New intro",
        projectChanged: false,
      },
    ]);
    (clients[0] as FakeClient).finish("Rewrote the introduction.");
    await settle();
    const review = await controller.handle("assign", {
      taskId: "s1-review",
      role: "verifier",
      task: "Check it",
      reviewOf: "w1",
    });
    expect(review).toMatchObject({ profile: "codex", family: "openai", crossFamily: true });
    await settle();
    const prompt = (clients[1] as FakeClient).prompts[0] ?? "";
    expect(prompt).toContain("Role: verifier");
    expect(prompt).toContain("Rewrote the introduction.");
    expect(prompt).toContain("New intro");
  });

  it("follows up with idle workers only", async () => {
    const { controller, clients } = harness();
    await controller.open();
    await controller.handle("assign", { taskId: "s1", role: "analyst", task: "a" });
    await settle();
    await expect(controller.handle("message", { workerId: "w1", text: "more" })).rejects.toThrow(
      /running/,
    );
    (clients[0] as FakeClient).finish("first");
    await settle();
    await controller.handle("message", { workerId: "w1", text: "Plot it too" });
    await settle();
    expect((clients[0] as FakeClient).prompts[1]).toContain("Plot it too");
    expect(controller.state.workers[0]?.rounds).toBe(2);
  });

  it("merges manuscripts into the review copy, reports conflicts, code changes and unknown citations", async () => {
    const { controller, clients, changes, review, files, calls } = harness({ maxConcurrent: 3 });
    await controller.open();
    await controller.handle("assign", { taskId: "s1", role: "writer", task: "a" });
    await controller.handle("assign", { taskId: "s2", role: "analyst", task: "b" });
    await settle();
    for (const client of clients) client.finish("ok");
    await settle();
    files["/p/refs.bib"] = "@article{known2020, title={T}}";
    review.set("intro.tex", "A\nB\nC");
    review.set("method.tex", "M1\nM2");
    changes.set("w1", [
      {
        path: "intro.tex",
        status: "modified",
        category: "document",
        size: 1,
        before: "A\nB\nC",
        after: "A\nB \\cite{known2020,ghost2021}\nC",
        projectChanged: false,
      },
      {
        path: "method.tex",
        status: "modified",
        category: "document",
        size: 1,
        before: "M1\nM2",
        after: "M1 (w1)\nM2",
        projectChanged: false,
      },
    ]);
    changes.set("w2", [
      {
        path: "method.tex",
        status: "modified",
        category: "document",
        size: 1,
        before: "M1\nM2",
        after: "M1 (w2)\nM2",
        projectChanged: false,
      },
      {
        path: "analysis/run.py",
        status: "modified",
        category: "text",
        size: 1,
        before: "a",
        after: "b",
        projectChanged: false,
      },
      {
        path: "figures/acc.png",
        status: "added",
        category: "binary",
        size: 10,
        before: null,
        after: null,
        projectChanged: false,
      },
    ]);
    const report = (await controller.handle("merge", { workerIds: ["w1", "w2"] })) as Awaited<
      ReturnType<SwarmController["merge"]>
    >;
    expect(review.get("intro.tex")).toBe("A\nB \\cite{known2020,ghost2021}\nC");
    expect(review.get("method.tex")).toBe("M1 (w1)\nM2");
    expect(report.merged).toEqual([
      { path: "intro.tex", workers: ["w1"] },
      { path: "method.tex", workers: ["w1"] },
    ]);
    expect(report.conflicts).toEqual([{ path: "method.tex", workerId: "w2", regions: 1 }]);
    expect(report.forUser).toEqual([
      { workerId: "w2", path: "analysis/run.py", category: "text" },
      { workerId: "w2", path: "figures/acc.png", category: "binary" },
    ]);
    expect(report.missingCitations).toEqual([{ path: "intro.tex", keys: ["ghost2021"] }]);
    expect(controller.state.attribution).toEqual({ "intro.tex": ["w1"], "method.tex": ["w1"] });
    expect(calls.some(([command]) => command === "swarm_apply_file")).toBe(false);
  });

  it("refuses to merge a worker that is still running", async () => {
    const { controller } = harness();
    await controller.open();
    await controller.handle("assign", { taskId: "s1", role: "writer", task: "a" });
    await settle();
    await expect(controller.handle("merge", { workerIds: ["w1"] })).rejects.toThrow(
      /still running/,
    );
  });

  it("frees the slot of an idle worker and reattaches it for a follow-up", async () => {
    const { controller, clients } = harness({ maxConcurrent: 2 });
    await controller.open();
    await controller.handle("assign", { taskId: "s1", role: "analyst", task: "a" });
    await controller.handle("assign", { taskId: "s2", role: "writer", task: "b" });
    await settle();
    (clients[0] as FakeClient).finish("first");
    await settle();
    (clients[1] as FakeClient).finish("second");
    await settle();
    await controller.handle("assign", { taskId: "s3", role: "verifier", task: "c" });
    await settle();
    expect(clients).toHaveLength(3);
    expect((clients[0] as FakeClient).disconnected).toBe(true);
    expect((clients[1] as FakeClient).disconnected).toBe(false);
    expect(controller.state.workers.find((worker) => worker.id === "w1")?.status).toBe("idle");
    (clients[2] as FakeClient).finish("third");
    await settle();
    await controller.handle("message", { workerId: "w1", text: "please revise" });
    await settle();
    expect(clients).toHaveLength(4);
    expect((clients[1] as FakeClient).disconnected).toBe(true);
    const followUp = (clients[3] as FakeClient).prompts[0] ?? "";
    expect(followUp).toContain("Your previous report:\nfirst");
    expect(followUp).toContain("please revise");
    expect((clients[3] as FakeClient).options?.swarmWorker).toEqual({
      runId: controller.runId,
      workerId: "w1",
    });
  });

  it("closing keeps finished workers idle and only disconnects them", async () => {
    const { controller, clients } = harness();
    await controller.open();
    await controller.handle("assign", { taskId: "s1", role: "analyst", task: "a" });
    await settle();
    (clients[0] as FakeClient).finish("done");
    await settle();
    await controller.close("finished");
    expect(controller.state.workers[0]?.status).toBe("idle");
    expect((clients[0] as FakeClient).cancelled).toBe(false);
    expect((clients[0] as FakeClient).disconnected).toBe(true);
  });

  it("closing cancels workers, closes the board and rejects later tool calls", async () => {
    const { controller, clients, calls } = harness();
    await controller.open();
    await controller.handle("assign", { taskId: "s1", role: "analyst", task: "a" });
    await settle();
    const waiting = controller.handle("wait", { until: "all", timeoutSec: 60 });
    await controller.close("stopped by the user");
    expect(((await waiting) as { runEnded: boolean }).runEnded).toBe(true);
    expect((clients[0] as FakeClient).cancelled).toBe(true);
    expect((clients[0] as FakeClient).disconnected).toBe(true);
    expect(controller.state).toMatchObject({ status: "ended", endReason: "stopped by the user" });
    expect(controller.state.workers[0]?.status).toBe("cancelled");
    expect(calls.some(([command]) => command === "swarm_close")).toBe(true);
    await expect(
      controller.handle("assign", { taskId: "s2", role: "analyst", task: "b" }),
    ).rejects.toThrow(/ended/);
  });

  it("ends the run at the time limit", async () => {
    vi.useFakeTimers();
    const { controller } = harness({ maxMinutes: 5 });
    await controller.open();
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 10);
    expect(controller.state).toMatchObject({ status: "ended", endReason: "time limit reached" });
  });

  it("fails assignments no profile can take", async () => {
    const { controller } = harness();
    await controller.open();
    await expect(
      controller.handle("assign", { taskId: "s1", role: "researcher", task: "a" }),
    ).rejects.toThrow(/researcher/);
  });
});
