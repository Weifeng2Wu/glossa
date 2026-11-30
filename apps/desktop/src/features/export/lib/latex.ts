import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { findCitations } from "./citations";
import {
  applyLatexTemplate,
  isDocumentTemplate,
  loadedPackages,
  templateCiteCommand,
} from "./latex-template";
import { frontMatter } from "./render";

type Node = {
  type: string;
  value?: string;
  depth?: number;
  ordered?: boolean;
  start?: number | null;
  checked?: boolean | null;
  url?: string;
  alt?: string | null;
  lang?: string | null;
  meta?: string | null;
  identifier?: string;
  align?: (string | null)[];
  children?: Node[];
};

export type LatexOptions = {
  /** Command for citations: `cite` (default), `citep`, `parencite`, `autocite`… */
  citeCommand?: string;
  /** `.bib` files as the output should name them, without the extension. */
  bibliographies?: readonly string[];
  /**
   * A Pandoc template with `$body$` where the converted text goes, or a venue's whole sample
   * document (from its author kit), whose preamble and bibliography style are kept.
   */
  template?: string;
};

const SPECIAL: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "&": "\\&",
  "%": "\\%",
  $: "\\$",
  "#": "\\#",
  _: "\\_",
  "{": "\\{",
  "}": "\\}",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
};

export function escapeLatex(text: string): string {
  return text.replace(/[\\&%$#_{}~^]/g, (character) => SPECIAL[character] ?? character);
}

const SECTIONS = ["section", "subsection", "subsubsection", "paragraph", "subparagraph"];
const CROSS_REFERENCE = /(?<![\w@])@((?:fig|tbl|eq|sec|lst):[\w:.-]*\w)/g;
const ATTRIBUTES = /\s*\{#((?:fig|tbl|eq|sec|lst):[\w:.-]*\w)[^}]*\}\s*$/;

/** Converts one run of prose: citations, cross-references, then escaping. */
function proseText(text: string, cite: string): string {
  let out = "";
  let cursor = 0;
  for (const cluster of findCitations(text)) {
    out += crossReferences(text.slice(cursor, cluster.start));
    const isReference = cluster.items.every((item) => /^(?:fig|tbl|eq|sec|lst):/.test(item.id));
    if (isReference) out += cluster.items.map((item) => `\\ref{${item.id}}`).join(", ");
    else {
      const simple = cluster.items.every((item) => !item.prefix && !item.locator && !item.suffix);
      out += simple
        ? `\\${cite}{${cluster.items.map((item) => item.id).join(",")}}`
        : cluster.items
            .map((item) => {
              const pre = item.prefix ? escapeLatex(item.prefix.trim()) : "";
              const locator = item.locator
                ? `${item.label === "page" ? "p.~" : ""}${escapeLatex(item.locator)}`
                : "";
              const post = [
                locator,
                item.suffix ? escapeLatex(item.suffix.replace(/^,\s*/, "")) : "",
              ]
                .filter(Boolean)
                .join(", ");
              const options = pre ? `[${pre}][${post}]` : post ? `[${post}]` : "";
              return `\\${cite}${options}{${item.id}}`;
            })
            .join("; ");
    }
    cursor = cluster.end;
  }
  return out + crossReferences(text.slice(cursor));
}

function crossReferences(text: string): string {
  let out = "";
  let cursor = 0;
  for (const match of text.matchAll(CROSS_REFERENCE)) {
    out += `${escapeLatex(text.slice(cursor, match.index))}\\ref{${match[1]}}`;
    cursor = match.index + match[0].length;
  }
  return out + escapeLatex(text.slice(cursor));
}

class Writer {
  private footnotes = new Map<string, Node>();

  constructor(
    private readonly cite: string,
    root: Node,
    /** Without hyperref (some venues forbid it), links become footnotes. */
    private readonly hyperref = true,
  ) {
    for (const child of root.children ?? [])
      if (child.type === "footnoteDefinition" && child.identifier)
        this.footnotes.set(child.identifier, child);
  }

  inline(nodes: readonly Node[] = []): string {
    return nodes.map((node) => this.inlineNode(node)).join("");
  }

  private inlineNode(node: Node): string {
    switch (node.type) {
      case "text":
        return proseText(node.value ?? "", this.cite);
      case "emphasis":
        return `\\emph{${this.inline(node.children)}}`;
      case "strong":
        return `\\textbf{${this.inline(node.children)}}`;
      case "delete":
        return this.inline(node.children);
      case "inlineCode":
        return `\\texttt{${escapeLatex(node.value ?? "")}}`;
      case "inlineMath":
        return `$${node.value ?? ""}$`;
      case "break":
        return "\\\\\n";
      case "link":
        return this.link(node);
      case "image":
        return `\\includegraphics{${node.url ?? ""}}`;
      case "footnoteReference": {
        const definition = node.identifier ? this.footnotes.get(node.identifier) : undefined;
        return definition ? `\\footnote{${this.blocks(definition.children).trim()}}` : "";
      }
      case "html":
        return "";
      default:
        return this.inline(node.children);
    }
  }

  private link(node: Node): string {
    const url = node.url ?? "";
    const text = this.inline(node.children);
    if (this.hyperref) return `\\href{${url.replace(/[%#\\{}]/g, "\\$&")}}{${text}}`;
    // \url cannot take % or # inside another command's argument.
    const shown = /[%#\\{}]/.test(url) ? `\\texttt{${escapeLatex(url)}}` : `\\url{${url}}`;
    return text === escapeLatex(url) ? shown : `${text}\\footnote{${shown}}`;
  }

  blocks(nodes: readonly Node[] = []): string {
    return nodes
      .map((node) => this.block(node))
      .filter(Boolean)
      .join("\n\n");
  }

  private block(node: Node): string {
    switch (node.type) {
      case "heading": {
        const children = [...(node.children ?? [])];
        const last = children.at(-1);
        const label = last?.type === "text" ? ATTRIBUTES.exec(last.value ?? "")?.[1] : undefined;
        if (label && last)
          children[children.length - 1] = {
            ...last,
            value: (last.value ?? "").replace(ATTRIBUTES, ""),
          };
        const command = SECTIONS[Math.min((node.depth ?? 1) - 1, SECTIONS.length - 1)];
        return `\\${command}{${this.inline(children)}}${label ? `\\label{${label}}` : ""}`;
      }
      case "paragraph":
        return this.paragraph(node);
      case "blockquote":
        return `\\begin{quote}\n${this.blocks(node.children)}\n\\end{quote}`;
      case "list": {
        const environment = node.ordered ? "enumerate" : "itemize";
        const items = (node.children ?? []).map((item) => {
          const box =
            item.checked === true
              ? "[$\\boxtimes$] "
              : item.checked === false
                ? "[$\\square$] "
                : "";
          return `  \\item ${box}${this.blocks(item.children).replace(/\n/g, "\n  ")}`;
        });
        const start =
          node.ordered && node.start && node.start !== 1
            ? `\n  \\setcounter{enumi}{${node.start - 1}}`
            : "";
        return `\\begin{${environment}}${start}\n${items.join("\n")}\n\\end{${environment}}`;
      }
      case "code":
        if (node.lang === EQUATION && node.meta)
          return `\\begin{equation}\n${node.value ?? ""}\n\\label{${node.meta}}\n\\end{equation}`;
        return `\\begin{verbatim}\n${node.value ?? ""}\n\\end{verbatim}`;
      case "math":
        return `\\begin{equation*}\n${node.value ?? ""}\n\\end{equation*}`;
      case "table":
        return this.table(node);
      case "thematicBreak":
        return "\\par\\noindent\\rule{\\linewidth}{0.4pt}\\par";
      case "html":
        return (node.value ?? "")
          .split("\n")
          .map((line) => `% ${line}`)
          .join("\n");
      case "footnoteDefinition":
      case "definition":
        return "";
      default:
        return this.inline(node.children);
    }
  }

  /** A paragraph that is just an image (with `{#fig:…}`) becomes a figure; `$$…$$ {#eq:…}` an equation. */
  private paragraph(node: Node): string {
    const children = (node.children ?? []).filter(
      (child) =>
        !(child.type === "text" && !child.value?.trim() && !ATTRIBUTES.test(child.value ?? "")),
    );
    const [first, second] = children;
    const label = second?.type === "text" ? ATTRIBUTES.exec(second.value ?? "")?.[1] : undefined;
    const alone =
      children.length === 1 ||
      (children.length === 2 && label && !(second?.value ?? "").replace(ATTRIBUTES, "").trim());
    if (first?.type === "image" && alone) {
      const caption = first.alt ? `\n  \\caption{${proseText(first.alt, this.cite)}}` : "";
      return [
        "\\begin{figure}[htbp]",
        "  \\centering",
        `  \\includegraphics[width=\\linewidth]{${first.url ?? ""}}${caption}${label ? `\n  \\label{${label}}` : ""}`,
        "\\end{figure}",
      ].join("\n");
    }
    return this.inline(node.children);
  }

  private table(node: Node): string {
    const rows = node.children ?? [];
    const columns = (node.align ?? rows[0]?.children?.map(() => null) ?? []).map((align) =>
      align === "center" ? "c" : align === "right" ? "r" : "l",
    );
    const line = (row: Node) =>
      `  ${(row.children ?? []).map((cell) => this.inline(cell.children)).join(" & ")} \\\\`;
    const [head, ...body] = rows;
    return [
      "\\begin{table}[htbp]",
      "\\centering",
      `\\begin{tabular}{${columns.join("")}}`,
      "\\toprule",
      ...(head ? [line(head), "\\midrule"] : []),
      ...body.map(line),
      "\\bottomrule",
      "\\end{tabular}",
      "\\end{table}",
    ].join("\n");
  }
}

const EQUATION = "glossa-equation";

/**
 * Equations written as `$$…$$ {#eq:x}` keep their label as a numbered equation. They are
 * parked in a fenced block, which the parser keeps whole, and written out by `Writer`.
 */
function labelledEquations(body: string): string {
  return body.replace(
    /\$\$([\s\S]+?)\$\$\s*\{#(eq:[\w:.-]*\w)\}/g,
    (_, math: string, label: string) => `\n\`\`\`${EQUATION} ${label}\n${math.trim()}\n\`\`\`\n`,
  );
}

const DEFAULT_TEMPLATE = `$preamble$\\documentclass[11pt]{article}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{booktabs}
\\usepackage{hyperref}
$packages$
$title$
\\begin{document}
$maketitle$
$body$

$bibliography$
\\end{document}
`;

/** Packages the converted text needs, by the commands it uses. */
const NEEDED_PACKAGES: readonly [RegExp, string][] = [
  [/\\begin\{equation|\\text\{/, "amsmath"],
  [/\\boxtimes|\\square/, "amssymb"],
  [/\\includegraphics/, "graphicx"],
  [/\\toprule/, "booktabs"],
  [/\\url\{/, "url"],
];

/**
 * Converts a Markdown manuscript to LaTeX: sections, emphasis, lists, tables, figures, math,
 * footnotes, citations (`\\cite`) and pandoc-crossref references (`\\ref`). Without a
 * template, a standalone article is produced.
 */
export function markdownToLatex(markdown: string, options: LatexOptions = {}): string {
  const { body, meta } = frontMatter(markdown);
  const venue =
    options.template && isDocumentTemplate(options.template) ? options.template : undefined;
  const requested = options.citeCommand ?? meta["cite-command"];
  const cite =
    requested && /^[a-zA-Z]+$/.test(requested)
      ? requested
      : venue
        ? templateCiteCommand(venue)
        : "cite";
  const hyperref = !venue || loadedPackages(venue).includes("hyperref");
  const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
  const tree = parser.runSync(parser.parse(labelledEquations(body))) as Node;
  const text = new Writer(cite, tree, hyperref).blocks(tree.children);
  const author = meta.author ? escapeLatex(meta.author).replace(/, /g, " \\and ") : undefined;
  const bibliographies = options.bibliographies ?? [];

  if (venue) {
    const loaded = new Set(loadedPackages(venue));
    const packages = NEEDED_PACKAGES.filter(
      ([pattern, name]) => pattern.test(text) && !loaded.has(name),
    ).map(([, name]) => `\\usepackage{${name}}`);
    return applyLatexTemplate(
      venue,
      {
        title: meta.title ? escapeLatex(meta.title) : undefined,
        author,
        abstract: meta.abstract ? escapeLatex(meta.abstract) : undefined,
        body: text,
        bibliographies,
      },
      packages.join("\n"),
    );
  }

  const title = meta.title
    ? [
        `\\title{${escapeLatex(meta.title)}}`,
        author ? `\\author{${author}}` : "",
        meta.date ? `\\date{${escapeLatex(meta.date)}}` : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "";
  const abstract = meta.abstract
    ? `\\begin{abstract}\n${escapeLatex(meta.abstract)}\n\\end{abstract}\n\n`
    : "";
  const bibliography = bibliographies.length
    ? `\\bibliographystyle{plain}\n\\bibliography{${bibliographies.join(",")}}`
    : "";
  const cjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(body);
  const template = options.template ?? DEFAULT_TEMPLATE;
  if (!template.includes("$body$")) throw new Error("EXPORT_TEMPLATE_BODY");
  const values: Record<string, string> = {
    preamble: cjk && !options.template ? "% !TeX program = xelatex\n" : "",
    packages: cjk && !options.template ? "\\usepackage{xeCJK}" : "",
    title,
    maketitle: meta.title ? "\\maketitle" : "",
    body: abstract + text,
    bibliography,
    author: meta.author ? escapeLatex(meta.author) : "",
    date: meta.date ? escapeLatex(meta.date) : "",
  };
  return template
    .replace(/\$(\w+)\$/g, (placeholder, name: string) =>
      name in values ? (values[name] ?? "") : placeholder,
    )
    .replace(/\n{3,}/g, "\n\n");
}
