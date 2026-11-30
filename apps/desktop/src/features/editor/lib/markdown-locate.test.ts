import { describe, expect, it } from "vitest";
import { locateInMarkdown } from "./markdown-locate";

const source = [
  "# Results",
  "",
  "We see **large gains** on [GSM8K](https://example.org/gsm8k) and",
  "`MATH` with `x_1` inputs.",
  "",
  "> 中文段落，含*强调*。",
].join("\n");

describe("locateInMarkdown", () => {
  it("finds plain text at its line and column", () => {
    expect(locateInMarkdown(source, "Results")).toEqual({
      text: "Results",
      startLineNumber: 1,
      startColumn: 3,
      endLineNumber: 1,
      endColumn: 10,
    });
  });

  it("looks past emphasis, links, code and line breaks", () => {
    const found = locateInMarkdown(source, "large gains on GSM8K and MATH with");
    expect(found).toMatchObject({
      startLineNumber: 3,
      startColumn: 10,
      endLineNumber: 4,
      endColumn: 12,
    });
    expect(found?.text).toBe(
      "large gains** on [GSM8K](https://example.org/gsm8k) and\n`MATH` with",
    );
  });

  it("finds CJK text inside a quote", () => {
    expect(locateInMarkdown(source, "中文段落，含强调")).toMatchObject({
      startLineNumber: 6,
      startColumn: 3,
      endLineNumber: 6,
    });
  });

  it("returns null for text the preview made up", () => {
    expect(locateInMarkdown(source, "(Vaswani et al., 2017)")).toBeNull();
    expect(locateInMarkdown(source, "   ")).toBeNull();
  });
});
