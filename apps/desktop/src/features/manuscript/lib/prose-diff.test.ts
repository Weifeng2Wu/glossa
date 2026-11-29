import { describe, expect, it } from "vitest";
import { proseDiff, wordDiff } from "./prose-diff";

describe("prose diff", () => {
  it("marks word-level edits inside a paragraph", () => {
    expect(wordDiff("The quick brown fox jumps.", "The slow brown fox leaps.")).toEqual([
      { kind: "same", text: "The " },
      { kind: "removed", text: "quick " },
      { kind: "added", text: "slow " },
      { kind: "same", text: "brown fox " },
      { kind: "removed", text: "jumps." },
      { kind: "added", text: "leaps." },
    ]);
  });

  it("aligns paragraphs and pairs edited ones", () => {
    const before =
      "Intro stays.\n\nMethods use a small model on data.\n\nDropped paragraph entirely.";
    const after =
      "Intro stays.\n\nMethods use a large model on more data.\n\nA brand new conclusion here.";
    const diff = proseDiff(before, after);
    expect(diff.map((paragraph) => paragraph.kind)).toEqual([
      "same",
      "changed",
      "removed",
      "added",
    ]);
    expect(diff[1]).toEqual({
      kind: "changed",
      parts: [
        { kind: "same", text: "Methods use a " },
        { kind: "removed", text: "small " },
        { kind: "added", text: "large " },
        { kind: "same", text: "model on " },
        { kind: "added", text: "more " },
        { kind: "same", text: "data." },
      ],
    });
  });

  it("handles identical and empty documents", () => {
    expect(proseDiff("A\n\nB", "A\r\n\r\nB")).toEqual([
      { kind: "same", text: "A" },
      { kind: "same", text: "B" },
    ]);
    expect(proseDiff("", "New.")).toEqual([{ kind: "added", text: "New." }]);
  });
});
