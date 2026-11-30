import { describe, expect, it } from "vitest";
import { paragraphAt, sentenceAt } from "./focus-mode";

describe("paragraphAt", () => {
  const lines = ["# Title", "", "First line", "second line", "  ", "Last"];
  const content = (line: number) => lines[line - 1] ?? "";

  it("runs to the nearest blank lines", () => {
    expect(paragraphAt(content, lines.length, 4)).toEqual({ start: 3, end: 4 });
    expect(paragraphAt(content, lines.length, 1)).toEqual({ start: 1, end: 1 });
    expect(paragraphAt(content, lines.length, 6)).toEqual({ start: 6, end: 6 });
  });

  it("is just the line on a blank one", () => {
    expect(paragraphAt(content, lines.length, 5)).toEqual({ start: 5, end: 5 });
  });
});

describe("sentenceAt", () => {
  const sentence = (text: string, offset: number) => {
    const { start, end } = sentenceAt(text, offset);
    return text.slice(start, end);
  };

  it("finds the sentence around the cursor", () => {
    const text = "We test it. It works! Does it?  Yes.";
    expect(sentence(text, 3)).toBe("We test it.");
    expect(sentence(text, 15)).toBe("It works!");
    expect(sentence(text, text.length)).toBe("Yes.");
  });

  it("does not end at abbreviations, decimals or before lowercase words", () => {
    const text = "As in Fig. 2 and Smith et al. (2020), e.g. the 3.5 gain holds. Next one.";
    expect(sentence(text, 5)).toBe(
      "As in Fig. 2 and Smith et al. (2020), e.g. the 3.5 gain holds.",
    );
    expect(sentence("See p. 4 here. Then", 2)).toBe("See p.");
  });

  it("splits Chinese sentences without spaces and keeps closing quotes", () => {
    const text = "第一句。第二句！“第三句？”";
    expect(sentence(text, 1)).toBe("第一句。");
    expect(sentence(text, 5)).toBe("第二句！");
    expect(sentence(text, 9)).toBe("“第三句？”");
    expect(sentence('He said "yes." Then left.', 3)).toBe('He said "yes."');
  });

  it("covers an empty paragraph", () => {
    expect(sentenceAt("", 0)).toEqual({ start: 0, end: 0 });
  });
});
