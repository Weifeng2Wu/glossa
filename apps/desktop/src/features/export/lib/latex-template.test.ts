import { describe, expect, it } from "vitest";
import { markdownToLatex } from "./latex";
import { convertLatexTemplate, isDocumentTemplate, templateCiteCommand } from "./latex-template";

/** Shaped like AAAI's sample: no hyperref, `\cite`, metadata in the preamble. */
const AAAI = String.raw`\documentclass[letterpaper]{article} % DO NOT CHANGE THIS
\usepackage[submission]{aaai2026}
\usepackage{times}
\usepackage{url}
\usepackage{graphicx}
% \usepackage{hyperref} is not allowed
\title{AAAI Press Formatting Instructions}
\author{Written by AAAI Press Staff}
\affiliations{Association for the Advancement of Artificial Intelligence}
\begin{document}
\maketitle
\begin{abstract}
Sample abstract.
\end{abstract}
\section{Introduction}
As shown by \cite{sample}.
\bibliography{aaai2026}
\end{document}
`;

/** Shaped like ICLR's sample: natbib's `\citep`, hyperref, a custom bst. */
const ICLR = String.raw`\documentclass{article}
\usepackage{iclr2026_conference,times}
\input{math_commands.tex}
\usepackage{hyperref}
\usepackage{url}
\title{Formatting Instructions for ICLR 2026}
\author{Antiquus S.~Hippocampus \\ Cranberry-Lemon University}
\newcommand{\fix}{\marginpar{FIX}}
\begin{document}
\maketitle
\begin{abstract}
The abstract paragraph.
\end{abstract}
\section{Submission}
See \citep{Hinton06}.
\bibliography{iclr2026_conference}
\bibliographystyle{iclr2026_conference}
\appendix
\section{Appendix}
\end{document}
`;

const MARKDOWN = `---
title: Sparse Attention
author: [Ann, Bo]
abstract: We study 50% fewer heads.
---
# Method

As shown [@vaswani2017]. See [code](https://x.org/a%20b).

![Model](fig.pdf){#fig:model}
`;

describe("venue templates", () => {
  it("recognises whole documents and the sample's citation command", () => {
    expect(isDocumentTemplate(AAAI)).toBe(true);
    expect(isDocumentTemplate("\\begin{document}$body$\\end{document}")).toBe(false);
    expect(templateCiteCommand(AAAI)).toBe("cite");
    expect(templateCiteCommand(ICLR)).toBe("citep");
  });

  it("fills an AAAI-style template from Markdown", () => {
    const tex = markdownToLatex(MARKDOWN, { template: AAAI, bibliographies: ["refs"] });
    expect(tex.startsWith("\\documentclass[letterpaper]{article} % DO NOT CHANGE THIS")).toBe(true);
    expect(tex).toContain("\\title{Sparse Attention}\n\\author{Ann \\and Bo}");
    expect(tex).toContain("\\affiliations{Association");
    expect(tex).toContain("% \\usepackage{hyperref} is not allowed");
    expect(tex).not.toContain("Sample abstract");
    expect(tex).toContain("\\maketitle\n\n\\begin{abstract}\nWe study 50\\% fewer heads.");
    expect(tex).toContain("As shown \\cite{vaswani2017}.");
    // No hyperref: the link becomes a footnote, and only missing packages are added.
    expect(tex).toContain("\\footnote{\\texttt{https://x.org/a\\%20b}}");
    expect(tex.match(/\\usepackage\{(?:graphicx|url)\}/g)).toHaveLength(2);
    // aaai2026.sty sets the bibliography style; a second \bibliographystyle breaks BibTeX.
    expect(tex).not.toContain("\\bibliographystyle");
    expect(tex).toContain("\\bibliography{refs}\n\n\\end{document}");
  });

  it("uses natbib citations, hyperref and the venue's bst for an ICLR-style template", () => {
    const tex = markdownToLatex(MARKDOWN, { template: ICLR, bibliographies: ["refs"] });
    expect(tex).toContain("\\citep{vaswani2017}");
    expect(tex).toContain("\\href{https://x.org/a\\%20b}{code}");
    expect(tex).toContain("\\bibliographystyle{iclr2026_conference}\n\\bibliography{refs}");
    expect(tex).not.toContain("\\section{Submission}");
  });

  it("moves a LaTeX manuscript from ICLR to AAAI, keeping its macros and appendix", () => {
    const { tex, packages } = convertLatexTemplate(ICLR, AAAI);
    expect(tex).toContain("\\title{Formatting Instructions for ICLR 2026}");
    expect(tex).toContain("\\author{Antiquus S.~Hippocampus \\\\ Cranberry-Lemon University}");
    expect(tex).toContain("\\newcommand{\\fix}{\\marginpar{FIX}}");
    expect(tex).toContain("% \\usepackage{iclr2026_conference,times}");
    expect(tex).toContain("% \\usepackage{hyperref}\n");
    expect(packages).toEqual(["iclr2026_conference", "hyperref"]);
    expect(tex).toContain("\\begin{abstract}\nThe abstract paragraph.\n\\end{abstract}");
    expect(tex).toContain("See \\citep{Hinton06}.\n\\bibliography{iclr2026_conference}");
    expect(tex.indexOf("\\bibliography{")).toBeLessThan(tex.indexOf("\\appendix"));
    expect(tex).not.toContain("Sample abstract");
    expect(tex.match(/\\begin\{document\}/g)).toHaveLength(1);
  });

  it("uses biblatex resources when the template does", () => {
    const template = String.raw`\documentclass{article}
\usepackage[style=apa]{biblatex}
\addbibresource{sample.bib}
\addbibresource{more.bib}
\begin{document}
\printbibliography
\end{document}`;
    const tex = markdownToLatex("Text [@a].", { template, bibliographies: ["refs"] });
    expect(tex).toContain(
      "\\usepackage[style=apa]{biblatex}\n\\addbibresource{refs.bib}\n\n\\begin{document}",
    );
    expect(tex).not.toContain("sample.bib");
    expect(tex).not.toContain("more.bib");
    expect(tex).toContain("Text \\cite{a}.\n\n\\printbibliography\n\n\\end{document}");
  });

  it("rejects a template that is not a document", () => {
    expect(() => convertLatexTemplate(ICLR, "\\section{x}")).toThrow("EXPORT_TEMPLATE_DOCUMENT");
  });
});
