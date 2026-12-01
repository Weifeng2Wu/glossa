import CSL from "citeproc";
import rehypeKatex from "rehype-katex";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { rehypeChatHtml } from "@/components/markdown/safe-html";
import type { BibliographyRecord } from "@/features/editor/lib/bibliography";
import { type CitationCluster, findCitations } from "./citations";
import { bibtexToCsl, type CslItem } from "./csl-items";

/** A CSL style and the locales it may ask for. */
export type CitationStyle = { xml: string; locale: (language: string) => string };

export type RenderOptions = {
  markdown: string;
  records: readonly Pick<BibliographyRecord, "type" | "key" | "fields">[];
  style: CitationStyle;
  /** Heading of the bibliography, unless the front matter sets `reference-section-title`. */
  referencesTitle: string;
  /** Rewrites image sources, e.g. to asset URLs for printing; unchanged when absent. */
  resolveImage?: (source: string) => string | undefined;
};

export type RenderedManuscript = { html: string; title: string; missing: string[] };

export type Node = {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
};

/** Pandoc-style YAML front matter: simple `key: value` lines and `[a, b]` lists. */
export function frontMatter(markdown: string): { body: string; meta: Record<string, string> } {
  const match = /^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(markdown);
  if (!match) return { body: markdown, meta: {} };
  const meta: Record<string, string> = {};
  let listKey = "";
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const item = /^\s+-\s+(.+)$/.exec(line);
    if (item && listKey) {
      meta[listKey] = [meta[listKey], unquote(item[1] ?? "")].filter(Boolean).join(", ");
      continue;
    }
    const field = /^([\w-]+):\s*(.*)$/.exec(line);
    if (!field?.[1]) continue;
    listKey = field[1];
    const value = (field[2] ?? "").trim();
    meta[field[1]] = /^\[.*\]$/.test(value)
      ? value.slice(1, -1).split(",").map(unquote).filter(Boolean).join(", ")
      : unquote(value);
  }
  return { body: markdown.slice(match[0].length), meta };
}

function unquote(value: string) {
  return value.trim().replace(/^(["'])(.*)\1$/, "$2");
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function walk(node: Node, visit: (node: Node) => void) {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

/** `[[path/Note|label]]` reads as its label, or the note's name, outside the app. */
function plainWikiLinks(text: string) {
  return text.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, label?: string) =>
    (label ?? target.split("/").pop() ?? target).replace(/\.(md|markdown|pdf)$/i, ""),
  );
}

function rehypeResolveImages(resolve?: (source: string) => string | undefined) {
  return (tree: Node) => {
    if (!resolve) return;
    walk(tree, (node) => {
      if (node.tagName !== "img" || typeof node.properties?.src !== "string") return;
      const resolved = resolve(node.properties.src);
      if (resolved) node.properties.src = resolved;
    });
  };
}

const DOCUMENT_CSS = `
:root { color-scheme: light; }
body { margin: 0; background: #fff; color: #1a1a1a;
  font: 12pt/1.6 "Times New Roman", Georgia, "Noto Serif", "Source Han Serif SC", "Songti SC", serif; }
main { max-width: 46em; margin: 0 auto; padding: 3em 2em; }
header { text-align: center; margin-bottom: 2em; }
header h1 { margin-top: 0; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.4em 0 0.5em; }
p { margin: 0.6em 0; }
img { max-width: 100%; height: auto; }
pre { overflow-x: auto; padding: 0.8em; background: #f5f5f5; border-radius: 4px; font-size: 0.85em; }
code { font-family: ui-monospace, Consolas, "Courier New", monospace; font-size: 0.9em; }
blockquote { margin: 1em 0; padding-left: 1em; border-left: 3px solid #ccc; color: #444; }
table { border-collapse: collapse; margin: 1em auto; }
th, td { border: 1px solid #ccc; padding: 0.3em 0.6em; }
.references .csl-entry { margin: 0.4em 0; }
.references.hanging .csl-entry { padding-left: 2em; text-indent: -2em; }
.csl-left-margin { float: left; min-width: 2.5em; }
.csl-right-inline { margin-left: 2.5em; }
/* Defining the page margin boxes, even empty, stops Chromium (WebView2) printing its own
   header and footer (date, title, URL, page number) into the margins. */
@page { margin: 2.2cm; @top-center { content: ""; } @bottom-center { content: ""; } }
@media print { main { padding: 0; max-width: none; } a { color: inherit; text-decoration: none; } }
`;

/** What the citation step found, for the bibliography and the missing-key report. */
export type CitationContext = {
  items: ReadonlyMap<string, CslItem>;
  style: CitationStyle;
  cited: string[];
  missing: Set<string>;
  engine?: InstanceType<typeof CSL.Engine>;
  /** Each cluster's source text and what it became, in document order. */
  rendered: [string, string][];
};

export function citationItems(records: RenderOptions["records"]): Map<string, CslItem> {
  const items = new Map<string, CslItem>();
  for (const record of records)
    if (!items.has(record.key)) items.set(record.key, bibtexToCsl(record));
  return items;
}

/**
 * Formats every bracketed citation in the tree's text nodes with the style. Items are
 * registered in order of first citation, which numbers them that way in numeric styles.
 */
export function formatCitations(tree: Node, context: CitationContext) {
  const found: { node: Node; clusters: CitationCluster[] }[] = [];
  walk(tree, (node) => {
    if (node.type !== "text" || !node.value) return;
    node.value = plainWikiLinks(node.value);
    const clusters = findCitations(node.value);
    if (!clusters.length) return;
    found.push({ node, clusters });
    for (const { items: cluster } of clusters)
      for (const { id } of cluster) {
        if (!context.items.has(id)) context.missing.add(id);
        else if (!context.cited.includes(id)) context.cited.push(id);
      }
  });
  const engine = new CSL.Engine(
    { retrieveLocale: context.style.locale, retrieveItem: (id) => context.items.get(id) },
    context.style.xml,
  );
  engine.updateItems(context.cited);
  engine.setOutputFormat("text");
  context.engine = engine;
  for (const { node, clusters } of found) {
    let text = node.value ?? "";
    for (const cluster of [...clusters].reverse()) {
      const known = cluster.items.filter((item) => context.items.has(item.id));
      const unknown = cluster.items.filter((item) => !context.items.has(item.id));
      const rendered = [
        known.length ? engine.makeCitationCluster(known) : "",
        unknown.length ? `[${unknown.map((item) => `${item.id}?`).join("; ")}]` : "",
      ]
        .filter(Boolean)
        .join(" ");
      context.rendered.unshift([text.slice(cluster.start, cluster.end), rendered]);
      text = text.slice(0, cluster.start) + rendered + text.slice(cluster.end);
    }
    node.value = text;
  }
}

/** Replaces bracketed citations in text nodes with the style's rendering. */
function remarkCitations(context: CitationContext) {
  return (tree: Node) => formatCitations(tree, context);
}

/**
 * Renders a Markdown manuscript to a standalone HTML document. Bracketed Pandoc citations
 * are formatted by the CSL style and a bibliography of the cited works is appended. Raw HTML
 * is sanitised as in the preview, and math is MathML, so the file needs nothing else.
 */
export async function renderManuscript(options: RenderOptions): Promise<RenderedManuscript> {
  const { body, meta } = frontMatter(options.markdown);
  const context: CitationContext = {
    items: citationItems(options.records),
    style: options.style,
    cited: [],
    missing: new Set(),
    rendered: [],
  };
  const content = String(
    await unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkMath)
      .use(remarkCitations, context)
      .use(remarkRehype, { allowDangerousHtml: true })
      .use(rehypeChatHtml, { allowImages: true })
      .use(rehypeResolveImages, options.resolveImage)
      .use(rehypeKatex, { output: "mathml" })
      .use(rehypeStringify)
      .process(body),
  );
  const { engine, cited, missing } = context;
  engine?.setOutputFormat("html");
  const bibliography = engine && cited.length ? engine.makeBibliography() : false;
  const references = bibliography
    ? `<section class="references${bibliography[0].hangingindent ? " hanging" : ""}"><h2>${escapeHtml(
        meta["reference-section-title"] || options.referencesTitle,
      )}</h2>${bibliography[0].bibstart}${bibliography[1].join("")}${bibliography[0].bibend}</section>`
    : "";
  const header = meta.title
    ? `<header><h1>${escapeHtml(meta.title)}</h1>${["author", "date"]
        .filter((name) => meta[name])
        .map((name) => `<p class="${name}">${escapeHtml(meta[name] ?? "")}</p>`)
        .join("")}</header>`
    : "";
  const title = meta.title || /^#\s+(.+)$/m.exec(body)?.[1]?.trim() || "";
  const html = `<!doctype html>
<html lang="${escapeHtml(meta.lang || "en")}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Glossa">
<title>${escapeHtml(title)}</title>
<style>${DOCUMENT_CSS}</style>
</head>
<body>
<main>
${header}${content}
${references}
</main>
</body>
</html>
`;
  return { html, title, missing: [...missing] };
}
