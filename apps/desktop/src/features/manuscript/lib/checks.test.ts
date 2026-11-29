import { describe, expect, it } from "vitest";
import { checkManuscript } from "./checks";

const latex = String.raw`\documentclass{article}
\author{Jane Doe}
\begin{document}
See Figure~\ref{fig:a} and Table~\ref{tab:missing}.
\begin{figure}
  \includegraphics[width=\linewidth]{figures/a}
  \caption{A {nested} caption.}
  \label{fig:a}
\end{figure}
\begin{figure}
  \includegraphics{images/vaswani-p3.png}
  \caption{Attention map.}
  \label{fig:b}
\end{figure}
\begin{table}
  \label{fig:a}
\end{table}
\begin{equation}
E = mc^2
\end{equation}
\begin{equation*} x \end{equation*}
As in our previous work \cite{known,unknown}. \todo{polish}
\end{document}`;

describe("checkManuscript", () => {
  it("numbers objects and reports LaTeX problems", () => {
    const report = checkManuscript({
      path: "paper/main.tex",
      text: latex,
      language: "latex",
      files: ["paper/figures/a.pdf", "images/vaswani-p3.png"],
      citationKeys: new Set(["known"]),
      anonymous: true,
      wordLimit: 10,
    });
    expect(
      report.objects.map(({ kind, number, label, caption, references }) => [
        kind,
        number,
        label,
        caption,
        references,
      ]),
    ).toEqual([
      ["figure", 1, "fig:a", "A {nested} caption.", 1],
      ["figure", 2, "fig:b", "Attention map.", 0],
      ["table", 1, "fig:a", "", 1],
      ["equation", 1, "", "", 0],
    ]);
    expect(report.issues.map(({ kind, detail }) => `${kind}:${detail}`)).toEqual([
      "anonymity:\\author{Jane Doe}",
      "undefinedReference:tab:missing",
      "unreferenced:fig:b",
      "uncitedCapture:images/vaswani-p3.png",
      "missingCaption:fig:a",
      "duplicateLabel:fig:a",
      "missingLabel:equation 1",
      "unknownCitation:unknown",
      "todo:\\todo",
      "anonymity:our previous work",
      `wordLimit:${report.words} / 10`,
    ]);
  });

  it("reads pandoc-crossref figures, tables and equations in Markdown", () => {
    const markdown = [
      "As @fig:plot and @tbl:data show, and @eq:missing.",
      "",
      "![Plot from [@smith]](img/plot.png){#fig:plot}",
      "",
      "![](img/none.png)",
      "",
      ": Data table {#tbl:data}",
      "",
      "$$x$$ {#eq:x}",
    ].join("\n");
    const report = checkManuscript({
      path: "drafts/paper.md",
      text: markdown,
      language: "markdown",
      files: ["drafts/img/plot.png"],
      citationKeys: new Set(["smith"]),
    });
    expect(
      report.objects.map(({ kind, number, label, references }) => [
        kind,
        number,
        label,
        references,
      ]),
    ).toEqual([
      ["figure", 1, "fig:plot", 1],
      ["figure", 2, "", 0],
      ["table", 1, "tbl:data", 1],
      ["equation", 1, "eq:x", 0],
    ]);
    expect(report.issues.map(({ kind, detail }) => `${kind}:${detail}`)).toEqual([
      "undefinedReference:eq:missing",
      "missingCaption:figure 2",
      "missingLabel:figure 2",
      "missingFile:img/none.png",
      "unreferenced:eq:x",
    ]);
  });

  it("checks the page limit against the compiled PDF", () => {
    const base = {
      path: "a.tex",
      text: "x",
      language: "latex" as const,
      files: [],
      citationKeys: new Set<string>(),
    };
    expect(checkManuscript({ ...base, pageLimit: 8, pages: 9 }).issues).toEqual([
      { kind: "pageLimit", detail: "9 / 8" },
    ]);
    expect(checkManuscript({ ...base, pageLimit: 8 }).issues).toEqual([]);
  });
});
