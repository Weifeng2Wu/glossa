import { describe, expect, it } from "vitest";
import { maskNonProse, proseWords } from "./prose";

const words = (text: string, language: string) =>
  proseWords(text, language).map(({ word }) => word);

describe("maskNonProse", () => {
  it("keeps offsets and line breaks", () => {
    const text = "Text `code`\n$$x$$ end";
    const masked = maskNonProse(text, "markdown");
    expect(masked).toHaveLength(text.length);
    expect(masked).toBe("Text       \n      end");
  });
});

describe("proseWords", () => {
  it("skips Markdown markup, code, math, links and citations", () => {
    const markdown = [
      "---",
      "title: Ignored Frontmatterword",
      "---",
      "Real prose [@vaswani2017] and [a link](https://x.org/zzqq) with `codeword`.",
      "```python",
      "def notprose(): pass",
      "```",
      'Inline $\\alpha$ math, a [[wikinote]], <span class="cls">tagged</span> and http://u.rl/qqzz.',
      "Mail me@x.org or see @smith2020. Acronyms GPU, iPhone, x2 and it's fine.",
    ].join("\n");
    expect(words(markdown, "markdown")).toEqual(
      [
        "Real",
        "prose",
        "and",
        "a",
        "link",
        "with",
        "Inline",
        "math",
        "a",
        "tagged",
        "and",
        "Mail",
        "or",
        "see",
        "Acronyms",
        "and",
        "it's",
        "fine",
      ].filter((word) => word.length >= 2),
    );
  });

  it("skips LaTeX commands, references, math and comments but keeps their prose", () => {
    const latex = [
      "\\section{Introducton} We \\emph{propse} a model~\\cite{vaswani2017}, see Fig.~\\ref{fig:a}.",
      "% a commnt",
      "\\begin{equation} \\mathrm{loss} = x \\end{equation}",
      "\\usepackage[utf8]{inputenc} Inline $\\beta$ text.",
    ].join("\n");
    expect(words(latex, "latex")).toEqual([
      "Introducton",
      "We",
      "propse",
      "model",
      "see",
      "Fig",
      "Inline",
      "text",
    ]);
  });

  it("reports source ranges", () => {
    const [first] = proseWords("  Helo", "markdown");
    expect(first).toEqual({ word: "Helo", start: 2, end: 6 });
  });
});
