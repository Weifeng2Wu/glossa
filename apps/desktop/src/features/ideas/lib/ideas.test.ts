import { describe, expect, it } from "vitest";
import { parseInbox } from "./app-inbox";
import {
  extractTags,
  filterIdeas,
  ideaPath,
  ideaSlug,
  ideaTags,
  ideaTitle,
  isIdeaPath,
  notePathForIdea,
  parseIdea,
  serializeIdea,
  sortIdeas,
  withLine,
  withStatus,
} from "./ideas";

const labels = { source: "Source:", page: "p. {n}", line: "line {n}" };
const created = new Date(2026, 11, 19, 15, 30, 12);

describe("ideas", () => {
  it("extracts #tags but not Markdown headings", () => {
    expect(extractTags("# Heading\nTry #Contrastive loss for #rq2, again #rq2 (#方法)")).toEqual([
      "contrastive",
      "rq2",
      "方法",
    ]);
    expect(extractTags("issue#12 and C# code")).toEqual([]);
  });

  it("names the file after the time and the first line", () => {
    expect(ideaSlug("## Use #attention maps as priors!")).toBe("use-attention-maps-as-priors");
    expect(ideaSlug("试试用注意力图做先验 #方法 #rq2")).toBe("试试用注意力图做先验");
    expect(ideaSlug("#only #tags")).toBe("only");
    expect(ideaSlug("用注意力图作为先验")).toBe("用注意力图作为先验");
    expect(ideaSlug("???")).toBe("idea");
    const draft = { text: "Hello world", created };
    expect(ideaPath(draft)).toBe("ideas/2026-12-19-153012-hello-world.md");
    expect(ideaPath(draft, new Set(["ideas/2026-12-19-153012-hello-world.md"]))).toBe(
      "ideas/2026-12-19-153012-hello-world-2.md",
    );
    expect(isIdeaPath("ideas/a.md")).toBe(true);
    expect(isIdeaPath("notes/a.md")).toBe(false);
  });

  it("writes front matter, the quote and a link to the source", () => {
    const content = serializeIdea(
      {
        text: "Check whether #ablation covers depth",
        created,
        source: { path: "papers/smith2024.pdf", page: 7, quote: "Depth matters.\nA lot." },
      },
      labels,
    );
    expect(content).toMatch(/^---\ncreated: "2026-12-19T15:30:12[+-]\d{2}:\d{2}"\n/);
    expect(content).toContain('status: inbox\ntags: ["ablation"]\nsource: "papers/smith2024.pdf"');
    expect(content).toContain("page: 7\n---\n\nCheck whether #ablation covers depth\n\n");
    expect(content).toContain(
      "> Depth matters.\n> A lot.\n\nSource: [[papers/smith2024.pdf]] · p. 7\n",
    );

    const idea = parseIdea("ideas/x.md", content);
    expect(idea).toMatchObject({
      status: "inbox",
      tags: ["ablation"],
      title: "Check whether #ablation covers depth",
      source: { path: "papers/smith2024.pdf", page: 7 },
    });
  });

  it("puts no space after a full-width colon", () => {
    const content = serializeIdea(
      { text: "想法", created, source: { path: "main.tex", line: 3 } },
      { source: "来源：", page: "第 {n} 页", line: "第 {n} 行" },
    );
    expect(content).toContain("来源：`main.tex` · 第 3 行");
  });

  it("links non-note sources as code and records the line", () => {
    const content = serializeIdea(
      { text: "Rephrase", created, source: { path: "main.tex", line: 42 } },
      labels,
    );
    expect(content).toContain("line: 42");
    expect(content).toContain("Source: `main.tex` · line 42");
    expect(parseIdea("ideas/x.md", content).source).toEqual({ path: "main.tex", line: 42 });
  });

  it("reads hand-written files", () => {
    const idea = parseIdea(
      "ideas/2026-01-02-030405-x.md",
      "---\ntags: [Foo, 'bar']\nstatus: done\n---\n- first line\nmore #baz",
    );
    expect(idea).toMatchObject({
      created: "2026-01-02T03:04:05",
      status: "done",
      tags: ["foo", "bar", "baz"],
      title: "first line",
    });
    expect(parseIdea("ideas/plain.md", "Just text").status).toBe("inbox");
    expect(ideaTitle("> quote\n\nreal")).toBe("real");
  });

  it("changes status and appends lines without touching the rest", () => {
    const content = serializeIdea({ text: "A", created }, labels);
    const done = withStatus(content, "done");
    expect(done).toContain("status: done");
    expect(done.endsWith("\nA\n")).toBe(true);
    expect(withStatus("No front matter", "done")).toBe("---\nstatus: done\n---\n\nNo front matter");
    const linked = withLine(content, "Paper: [[papers/a.pdf]]");
    expect(linked.endsWith("A\n\nPaper: [[papers/a.pdf]]\n")).toBe(true);
    expect(withLine(linked, "Paper: [[papers/a.pdf]]")).toBe(linked);
  });

  it("sorts, filters and counts tags", () => {
    const a = parseIdea("ideas/a.md", '---\ncreated: "2026-01-01T00:00:00"\n---\nalpha #x');
    const b = parseIdea(
      "ideas/b.md",
      '---\ncreated: "2026-02-01T00:00:00"\nstatus: done\n---\nbeta #x #y',
    );
    expect(sortIdeas([a, b]).map((idea) => idea.path)).toEqual(["ideas/b.md", "ideas/a.md"]);
    expect(filterIdeas([a, b], { status: "inbox" })).toEqual([a]);
    expect(filterIdeas([a, b], { query: "#y" })).toEqual([b]);
    expect(filterIdeas([a, b], { query: "ALPHA" })).toEqual([a]);
    expect(filterIdeas([a, b], { tag: "x", status: "all" })).toHaveLength(2);
    expect(ideaTags([a, b])).toEqual(["x", "y"]);
  });

  it("picks a free note path", () => {
    const idea = parseIdea("ideas/a.md", "My idea");
    expect(notePathForIdea(idea, new Set())).toBe("notes/my-idea.md");
    expect(notePathForIdea(idea, new Set(["notes/my-idea.md"]))).toBe("notes/my-idea-2.md");
  });

  it("ignores malformed app inbox data", () => {
    expect(parseInbox("not json")).toEqual([]);
    expect(parseInbox('[{"id":"1","created":"x","text":"t"},{"id":2}]')).toEqual([
      { id: "1", created: "x", text: "t" },
    ]);
  });
});
