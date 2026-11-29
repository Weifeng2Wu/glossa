import { missingCitations } from "@/features/editor/lib/bibliography";
import { countWords } from "@/features/navigator";

export type ObjectKind = "figure" | "table" | "equation";

/** A numbered figure, table or equation of the manuscript. */
export type ManuscriptObject = {
  kind: ObjectKind;
  /** 1-based, per kind, in document order. */
  number: number;
  label: string;
  caption: string;
  files: string[];
  /** How many times the text refers to its label. */
  references: number;
  line: number;
};

export type IssueKind =
  | "undefinedReference"
  | "duplicateLabel"
  | "missingCaption"
  | "missingLabel"
  | "unreferenced"
  | "missingFile"
  | "uncitedCapture"
  | "unknownCitation"
  | "todo"
  | "anonymity"
  | "wordLimit"
  | "pageLimit";

export type Issue = { kind: IssueKind; line?: number; detail: string };

export type CheckOptions = {
  path: string;
  text: string;
  language: "latex" | "markdown";
  /** Every project file, project-relative. */
  files: readonly string[];
  /** Citation keys of the project bibliographies. */
  citationKeys: ReadonlySet<string>;
  wordLimit?: number;
  pageLimit?: number;
  /** Pages of the compiled PDF, when known. */
  pages?: number;
  /** Double-blind review: flag anything that identifies the authors. */
  anonymous?: boolean;
};

export type ManuscriptReport = { words: number; objects: ManuscriptObject[]; issues: Issue[] };

const lineAt = (text: string, offset: number) => text.slice(0, offset).split("\n").length;

/** The content of a `{…}` group starting at `open`, honouring nested braces. */
function braced(text: string, open: number): string {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === "\\") index += 1;
    else if (text[index] === "{") depth += 1;
    else if (text[index] === "}" && --depth === 0) return text.slice(open + 1, index);
  }
  return "";
}

function argument(text: string, command: RegExp): string | undefined {
  const match = command.exec(text);
  if (!match) return undefined;
  return braced(text, match.index + match[0].length - 1);
}

/** PDF captures are named `<paper>-p<page>.png`; their caption must say where they come from. */
const CAPTURE = /-p\d+\.png$/i;
const CREDIT = /\\cite|@[\w:.-]+|\b(source|adapted|reproduced|courtesy|from)\b|©/i;

function directoryOf(path: string) {
  const index = path.lastIndexOf("/");
  return index < 0 ? "" : path.slice(0, index);
}

function join(directory: string, path: string) {
  const parts = [...(directory ? directory.split("/") : []), ...path.split("/")];
  const out: string[] = [];
  for (const part of parts) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return out.join("/");
}

/** Whether a referenced file exists, trying LaTeX's implicit extensions and both roots. */
function exists(files: ReadonlySet<string>, from: string, reference: string, extensions: string[]) {
  const bases = [join(directoryOf(from), reference), join("", reference)];
  return bases.some((base) =>
    ["", ...extensions].some((extension) => files.has(`${base}${extension}`.toLowerCase())),
  );
}

function latexObjects(text: string) {
  const objects: Omit<ManuscriptObject, "number" | "references">[] = [];
  const environments =
    /\\begin\{(figure|table|equation|align|gather|multline)(\*?)\}([\s\S]*?)\\end\{\1\2\}/g;
  for (const match of text.matchAll(environments)) {
    const name = match[1] ?? "";
    const body = match[3] ?? "";
    const kind: ObjectKind = name === "figure" ? "figure" : name === "table" ? "table" : "equation";
    // Unnumbered equations need neither label nor reference.
    if (kind === "equation" && match[2]) continue;
    objects.push({
      kind,
      label: argument(body, /\\label\{/) ?? "",
      caption: (argument(body, /\\caption(?:\[[^\]]*\])?\{/) ?? "").replace(/\s+/g, " ").trim(),
      files: [...body.matchAll(/\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g)].map((m) =>
        (m[1] ?? "").trim(),
      ),
      line: lineAt(text, match.index),
    });
  }
  return objects;
}

function markdownObjects(text: string) {
  const objects: Omit<ManuscriptObject, "number" | "references">[] = [];
  // Captions may hold one level of brackets, as citations do: `![Plot [@smith]](a.png)`.
  const image = /!\[((?:[^[\]]|\[[^\]]*\])*)\]\(([^)\s]+)[^)]*\)(\{#(fig:[\w:.-]+)[^}]*\})?/g;
  for (const match of text.matchAll(image))
    objects.push({
      kind: "figure",
      label: match[4] ?? "",
      caption: (match[1] ?? "").trim(),
      files: [decodeURIComponent(match[2] ?? "")],
      line: lineAt(text, match.index),
    });
  for (const match of text.matchAll(/^:\s*(.+?)\s*\{#(tbl:[\w:.-]+)\}\s*$/gm))
    objects.push({
      kind: "table",
      label: match[2] ?? "",
      caption: match[1] ?? "",
      files: [],
      line: lineAt(text, match.index),
    });
  for (const match of text.matchAll(/\$\$[\s\S]+?\$\$\s*\{#(eq:[\w:.-]+)\}/g))
    objects.push({
      kind: "equation",
      label: match[1] ?? "",
      caption: "",
      files: [],
      line: lineAt(text, match.index),
    });
  return objects.sort((first, second) => first.line - second.line);
}

function references(text: string, language: CheckOptions["language"]) {
  const found: { label: string; line: number }[] = [];
  const pattern =
    language === "latex"
      ? /\\(?:[cC]ref|autoref|eqref|pageref|ref)\{([^}]+)\}/g
      : /(?<![\w@])@((?:fig|tbl|eq|sec):[\w:.-]*\w)/g;
  for (const match of text.matchAll(pattern))
    for (const label of (match[1] ?? "").split(","))
      found.push({ label: label.trim(), line: lineAt(text, match.index) });
  return found;
}

function labels(text: string, language: CheckOptions["language"]) {
  const pattern =
    language === "latex" ? /\\label\{([^}]+)\}/g : /\{#((?:fig|tbl|eq|sec):[\w:.-]+)[^}]*\}/g;
  return [...text.matchAll(pattern)].map((match) => ({
    label: (match[1] ?? "").trim(),
    line: lineAt(text, match.index),
  }));
}

const IDENTIFYING = [
  /\\author\{(?!\s*anonymous)[^}]*[A-Za-z][^}]*\}/i,
  /\\thanks\{/,
  /\\(?:section|subsection)\*?\{\s*acknowledg/i,
  /^#+\s*acknowledg/im,
  /https?:\/\/(?:www\.)?(?:github|gitlab|bitbucket)\.(?:com|org)\/[\w-]+/i,
  /\b(?:our|my) (?:previous|prior|earlier) (?:work|paper|study)\b/i,
];

/**
 * Pre-submission checks for a LaTeX or Markdown manuscript: cross-references, figures,
 * tables and equations, image files, citations, leftover TODOs, length limits and, for
 * double-blind review, anything that identifies the authors.
 */
export function checkManuscript(options: CheckOptions): ManuscriptReport {
  const { text, language } = options;
  const files = new Set(options.files.map((path) => path.toLowerCase()));
  const refs = references(text, language);
  const counts = new Map<string, number>();
  for (const { label } of refs) counts.set(label, (counts.get(label) ?? 0) + 1);
  const numbering = new Map<ObjectKind, number>();
  const objects = (language === "latex" ? latexObjects(text) : markdownObjects(text)).map(
    (object) => {
      const number = (numbering.get(object.kind) ?? 0) + 1;
      numbering.set(object.kind, number);
      return { ...object, number, references: object.label ? (counts.get(object.label) ?? 0) : 0 };
    },
  );

  const issues: Issue[] = [];
  const defined = labels(text, language);
  const seen = new Map<string, number>();
  for (const { label, line } of defined) {
    if (seen.has(label)) issues.push({ kind: "duplicateLabel", line, detail: label });
    seen.set(label, line);
  }
  for (const { label, line } of refs)
    if (!seen.has(label)) issues.push({ kind: "undefinedReference", line, detail: label });
  const extensions = language === "latex" ? [".pdf", ".png", ".jpg", ".jpeg", ".eps"] : [];
  for (const object of objects) {
    const name = object.label || `${object.kind} ${object.number}`;
    if (object.kind !== "equation" && !object.caption)
      issues.push({ kind: "missingCaption", line: object.line, detail: name });
    if (!object.label) issues.push({ kind: "missingLabel", line: object.line, detail: name });
    else if (!object.references)
      issues.push({ kind: "unreferenced", line: object.line, detail: object.label });
    for (const file of object.files) {
      if (!/^https?:/i.test(file) && !exists(files, options.path, file, extensions))
        issues.push({ kind: "missingFile", line: object.line, detail: file });
      if (CAPTURE.test(file) && !CREDIT.test(object.caption))
        issues.push({ kind: "uncitedCapture", line: object.line, detail: file });
    }
  }
  if (options.citationKeys.size)
    for (const { key, start } of missingCitations(text, language, options.citationKeys))
      issues.push({ kind: "unknownCitation", line: lineAt(text, start), detail: key });
  for (const match of text.matchAll(/\\todo(?:\[[^\]]*\])?\{|\bTODO\b|\bFIXME\b|\bXXX\b/g))
    issues.push({
      kind: "todo",
      line: lineAt(text, match.index),
      detail: match[0].replace(/[{[]$/, ""),
    });
  if (options.anonymous)
    for (const pattern of IDENTIFYING) {
      const match = new RegExp(pattern.source, pattern.flags.replace("g", "")).exec(text);
      if (match)
        issues.push({
          kind: "anonymity",
          line: lineAt(text, match.index),
          detail: match[0].slice(0, 60),
        });
    }
  const words = countWords(text, language);
  if (options.wordLimit && words > options.wordLimit)
    issues.push({ kind: "wordLimit", detail: `${words} / ${options.wordLimit}` });
  if (options.pageLimit && options.pages && options.pages > options.pageLimit)
    issues.push({ kind: "pageLimit", detail: `${options.pages} / ${options.pageLimit}` });
  // One entry per distinct problem, in reading order; limits, which have no line, last.
  const unique = [
    ...new Map(
      issues.map((issue) => [`${issue.kind}-${issue.line}-${issue.detail}`, issue]),
    ).values(),
  ];
  const order = (issue: Issue) => issue.line ?? Number.POSITIVE_INFINITY;
  unique.sort((first, second) => order(first) - order(second));
  return { words, objects, issues: unique };
}
