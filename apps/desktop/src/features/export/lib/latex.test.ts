import { describe, expect, it } from "vitest";
import { escapeLatex, markdownToLatex } from "./latex";

const body = (markdown: string, options = {}) =>
  markdownToLatex(markdown, { template: "$body$", ...options }).trim();

describe("markdownToLatex", () => {
  it("escapes special characters", () => {
    expect(escapeLatex("50% of $x & y_1 {#} ~^\\")).toBe(
      "50\\% of \\$x \\& y\\_1 \\{\\#\\} \\textasciitilde{}\\textasciicircum{}\\textbackslash{}",
    );
  });

  it("converts headings, emphasis, code, links and lists", () => {
    expect(
      body("# Intro {#sec:intro}\n\nSome *new* **bold** `x_1` [site](https://a.org/b%20c)."),
    ).toBe(
      "\\section{Intro}\\label{sec:intro}\n\nSome \\emph{new} \\textbf{bold} \\texttt{x\\_1} \\href{https://a.org/b\\%20c}{site}.",
    );
    expect(body("1. one\n2. two\n\n- [x] done")).toBe(
      "\\begin{enumerate}\n  \\item one\n  \\item two\n\\end{enumerate}\n\n\\begin{itemize}\n  \\item [$\\boxtimes$] done\n\\end{itemize}",
    );
  });

  it("turns citations into \\cite and cross-references into \\ref", () => {
    expect(body("As shown [@a; @b] and [see @c, p. 3]. See @fig:plot and [@tbl:x].")).toBe(
      "As shown \\cite{a,b} and \\cite[see][p.~3]{c}. See \\ref{fig:plot} and \\ref{tbl:x}.",
    );
    expect(body("[@a]", { citeCommand: "citep" })).toBe("\\citep{a}");
    expect(body("---\ncite-command: parencite\n---\n[@a]")).toBe("\\parencite{a}");
  });

  it("makes figures, labelled equations, tables and footnotes", () => {
    expect(body("![A plot [@a]](img/plot.png){#fig:plot width=50%}")).toBe(
      "\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics[width=\\linewidth]{img/plot.png}\n  \\caption{A plot \\cite{a}}\n  \\label{fig:plot}\n\\end{figure}",
    );
    expect(body("$$E = mc^2$$ {#eq:energy}\n\nInline $x^2$.")).toBe(
      "\\begin{equation}\nE = mc^2\n\\label{eq:energy}\n\\end{equation}\n\nInline $x^2$.",
    );
    expect(body("| a | b |\n|:-|--:|\n| 1 | 2 |")).toContain(
      "\\begin{tabular}{lr}\n\\toprule\n  a & b \\\\\n\\midrule\n  1 & 2 \\\\\n\\bottomrule",
    );
    expect(body("Text[^1].\n\n[^1]: A note.")).toBe("Text\\footnote{A note.}.");
  });

  it("fills the default article with front matter and the bibliography", () => {
    const latex = markdownToLatex("---\ntitle: My Paper\nauthor: [Ann, Bo]\n---\n中文 text", {
      bibliographies: ["refs"],
    });
    expect(latex.startsWith("% !TeX program = xelatex\n\\documentclass[11pt]{article}")).toBe(true);
    expect(latex).toContain("\\usepackage{xeCJK}");
    expect(latex).toContain("\\title{My Paper}\n\\author{Ann \\and Bo}");
    expect(latex).toContain("\\maketitle\n中文 text");
    expect(latex).toContain("\\bibliography{refs}\n\\end{document}");
    expect(() => markdownToLatex("x", { template: "no body" })).toThrow("EXPORT_TEMPLATE_BODY");
  });
});
