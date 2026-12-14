// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";
import { parseChatPapers, parseInteractiveSegments } from "../components/chat-interactive-blocks";
import {
  addMemory,
  applyMemoryAction,
  buildSharedMemoryPrompt,
  deleteMemory,
  listAllMemories,
  listMemories,
  parseMemoryActions,
  updateMemory,
} from "./memory";

beforeEach(() => {
  window.localStorage.clear();
});

describe("shared agent memory CRUD", () => {
  it("creates, updates, toggles, lists, and deletes global and project memories", () => {
    const globalItem = addMemory({
      scope: "global",
      category: "background",
      title: "Research area",
      content: "LLM reasoning and retrieval augmented generation",
    });
    const projectItem = addMemory(
      {
        scope: "project",
        category: "current_work",
        title: "ACL 2026 submission",
        content: "Evaluating sparse attention on long context benchmarks",
      },
      "/work/acl-paper",
    );

    if (!globalItem || !projectItem) throw new Error("expected created items");
    expect(listMemories("global")).toHaveLength(1);
    expect(listMemories("project", "/work/acl-paper")).toHaveLength(1);
    expect(listAllMemories("/work/acl-paper")).toHaveLength(2);

    const updated = updateMemory(globalItem.id, "global", {
      content: "Updated focus: multi-agent systems",
      enabled: false,
    });
    expect(updated?.enabled).toBe(false);

    // Disabled global item is excluded from prompt; enabled project item is included.
    const prompt = buildSharedMemoryPrompt("/work/acl-paper");
    expect(prompt).not.toContain("Updated focus: multi-agent systems");
    expect(prompt).toContain("ACL 2026 submission");

    expect(deleteMemory(projectItem.id, "project", "/work/acl-paper")).toBe(true);
    expect(listMemories("project", "/work/acl-paper")).toHaveLength(0);
  });

  it("parses and applies agent-proposed glossa-memory actions", () => {
    const actions = parseMemoryActions(
      JSON.stringify([
        {
          op: "add",
          scope: "global",
          category: "preference",
          title: "Notation",
          content: "Use bold lowercase letters for vectors",
        },
        {
          op: "update",
          scope: "global",
          category: "preference",
          title: "Notation",
          content: "Use bold lowercase letters for vectors and uppercase for matrices",
        },
      ]),
    );
    expect(actions).toHaveLength(2);
    for (const action of actions) applyMemoryAction(action);
    const saved = listMemories("global");
    expect(saved).toHaveLength(1);
    expect(saved[0]?.content).toContain("uppercase for matrices");
  });
});

describe("chat interactive blocks", () => {
  it("splits markdown, glossa-papers, and glossa-memory fenced blocks cleanly", () => {
    const text = [
      "Here are two papers:",
      "```glossa-papers",
      '[{"title":"Attention Is All You Need","authors":["Vaswani, Ashish"],"year":"2017","venue":"NeurIPS","arxiv":"1706.03762"}]',
      "```",
      "And a memory note:",
      "```glossa-memory",
      '{"op":"add","scope":"global","category":"background","title":"Focus","content":"NLP"}',
      "```",
    ].join("\n");

    const segments = parseInteractiveSegments(text);
    expect(segments.map((s) => s.type)).toEqual(["markdown", "papers", "markdown", "memory"]);
    const papers = parseChatPapers(segments[1]?.type === "papers" ? segments[1].raw : "");
    expect(papers).toHaveLength(1);
    expect(papers[0]?.metadata.title).toBe("Attention Is All You Need");
    expect(papers[0]?.pdfUrl).toBe("https://arxiv.org/pdf/1706.03762.pdf");
  });
});
