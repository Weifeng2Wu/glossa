/**
 * Venue templates: a conference's own sample `.tex` (from its author kit) is the template.
 * Its preamble, title block and bibliography style are kept; the manuscript's title,
 * authors, abstract, body and bibliography are put in their place.
 */

/** What a manuscript contributes to a template, already in LaTeX. */
export type LatexManuscript = {
  title?: string;
  author?: string;
  abstract?: string;
  /** May contain `BIBLIOGRAPHY_MARK` where the references should go (before an appendix). */
  body: string;
  /** `.bib` files as the output names them, without the extension. */
  bibliographies: readonly string[];
};

export const BIBLIOGRAPHY_MARK = "%%GLOSSA-BIBLIOGRAPHY%%";
const BEGIN = "\\begin{document}";
const END = "\\end{document}";

/** The text with every comment blanked out, so offsets match the original. */
function maskComments(tex: string): string {
  return tex.replace(/(^|[^\\])((?:\\\\)*)%.*$/gm, (match, before: string, slashes: string) =>
    (before + slashes).padEnd(match.length, " "),
  );
}

/** The offset just past the brace group opening at `open`, or -1. */
function groupEnd(masked: string, open: number): number {
  let depth = 0;
  for (let index = open; index < masked.length; index++) {
    const character = masked[index];
    if (character === "\\") index++;
    else if (character === "{") depth++;
    else if (character === "}" && --depth === 0) return index + 1;
  }
  return -1;
}

type Command = { start: number; end: number; argument: string };

/** Occurrences of `\name[opt]{argument}` outside comments. */
function commands(tex: string, name: string, masked = maskComments(tex)): Command[] {
  const found: Command[] = [];
  const pattern = new RegExp(`\\\\${name}\\*?\\s*(?:\\[[^\\]]*\\]\\s*)?\\{`, "g");
  for (const match of masked.matchAll(pattern)) {
    const open = match.index + match[0].length - 1;
    const end = groupEnd(masked, open);
    if (end < 0) continue;
    found.push({ start: match.index, end, argument: tex.slice(open + 1, end - 1) });
    pattern.lastIndex = end;
  }
  return found;
}

/** Replaces the argument of every `\name{…}`, keeping any optional argument. */
function replaceArgument(tex: string, name: string, value: string): string {
  let out = "";
  let cursor = 0;
  for (const command of commands(tex, name)) {
    // Everything before the argument's opening brace: the name and any optional argument.
    const head = tex.slice(command.start, command.end - command.argument.length - 2);
    out += `${tex.slice(cursor, command.start)}${head}{${value}}`;
    cursor = command.end;
  }
  return out + tex.slice(cursor);
}

type Split = { preamble: string; body: string; masked: string; bodyStart: number };

function splitDocument(tex: string): Split {
  const masked = maskComments(tex);
  const begin = masked.indexOf(BEGIN);
  const end = masked.lastIndexOf(END);
  if (begin < 0 || end < begin) throw new Error("EXPORT_TEMPLATE_DOCUMENT");
  const bodyStart = begin + BEGIN.length;
  return { preamble: tex.slice(0, begin), body: tex.slice(bodyStart, end), masked, bodyStart };
}

type PackageStatement = { raw: string; names: string[] };

function packageStatements(preamble: string): PackageStatement[] {
  const masked = maskComments(preamble);
  return [
    ...masked.matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)?\{([^}]*)\}/g),
  ].map((match) => ({
    raw: preamble.slice(match.index, match.index + match[0].length),
    names: (match[1] ?? "")
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean),
  }));
}

/** Packages a preamble loads with `\usepackage` or `\RequirePackage`. */
export function loadedPackages(preamble: string): string[] {
  return packageStatements(preamble).flatMap((statement) => statement.names);
}

/** The citation command a template's own sample text uses. */
export function templateCiteCommand(template: string): string {
  const masked = maskComments(template);
  if (/\\parencite\b/.test(masked)) return "parencite";
  if (/\\citep\b/.test(masked)) return "citep";
  return "cite";
}

/** Whether a LaTeX template is a whole document rather than a Pandoc `$body$` template. */
export function isDocumentTemplate(template: string): boolean {
  return !template.includes("$body$") && maskComments(template).includes(BEGIN);
}

/**
 * Fills a venue's sample document with a manuscript: its preamble and everything up to
 * `\maketitle` stay (with the title and authors replaced), then the abstract, the body,
 * and the bibliography in the template's style.
 */
export function applyLatexTemplate(
  template: string,
  manuscript: LatexManuscript,
  extraPreamble = "",
): string {
  const split = splitDocument(template);
  const maketitle = /\\maketitle\b/.exec(split.masked.slice(split.bodyStart));
  let head = maketitle ? split.body.slice(0, maketitle.index + maketitle[0].length) : "";
  let preamble = split.preamble;
  for (const [name, value] of [
    ["title", manuscript.title],
    ["author", manuscript.author],
  ] as const) {
    if (value === undefined) continue;
    preamble = replaceArgument(preamble, name, value);
    head = replaceArgument(head, name, value);
  }
  const bibs = manuscript.bibliographies;
  let bibliography = "";
  if (loadedPackages(preamble).includes("biblatex")) {
    const resources = commands(preamble, "addbibresource");
    const lines = bibs.map((bib) => `\\addbibresource{${bib}.bib}`).join("\n");
    const first = resources[0];
    if (first) {
      let out = preamble.slice(0, first.start) + lines;
      let cursor = first.end;
      for (const resource of resources.slice(1)) {
        out += preamble.slice(cursor, resource.start).replace(/\n$/, "");
        cursor = resource.end;
      }
      preamble = out + preamble.slice(cursor);
    } else if (lines) preamble = `${preamble.trimEnd()}\n${lines}\n`;
    if (bibs.length) bibliography = "\\printbibliography";
  } else if (bibs.length) {
    // A venue's style package may set the style itself (AAAI does); a second one breaks BibTeX.
    const style = commands(template, "bibliographystyle")[0]?.argument.trim();
    const setByPackage = !style && commands(template, "bibliography").length > 0;
    const line = setByPackage ? "" : `\\bibliographystyle{${style || "plain"}}\n`;
    bibliography = `${line}\\bibliography{${bibs.join(",")}}`;
  }
  const extra = extraPreamble.trim() ? `${extraPreamble.trim()}\n\n` : "";
  const abstract = manuscript.abstract?.trim()
    ? `\\begin{abstract}\n${manuscript.abstract.trim()}\n\\end{abstract}\n\n`
    : "";
  const body = manuscript.body.includes(BIBLIOGRAPHY_MARK)
    ? manuscript.body.replace(BIBLIOGRAPHY_MARK, bibliography)
    : `${manuscript.body.trim()}\n\n${bibliography}`;
  return `${preamble.trimEnd()}\n\n${extra}${BEGIN}${head}\n\n${abstract}${body.trim()}\n\n${END}\n`.replace(
    /\n{3,}/g,
    "\n\n",
  );
}

/** Definitions worth carrying to another template: macros, operators, theorems, colours. */
const DEFINITION =
  /\\(?:newcommand|renewcommand|providecommand|DeclareMathOperator|DeclareRobustCommand|newenvironment|renewenvironment|newtheorem|theoremstyle|definecolor|def|let)\b/g;

function definitions(preamble: string): string[] {
  const masked = maskComments(preamble);
  const found: string[] = [];
  let skipUntil = 0;
  for (const match of masked.matchAll(DEFINITION)) {
    if (match.index < skipUntil) continue;
    let depth = 0;
    let index = match.index;
    for (; index < masked.length; index++) {
      const character = masked[index];
      if (character === "\\") index++;
      else if (character === "{") depth++;
      else if (character === "}") depth--;
      else if (character === "\n" && depth <= 0) break;
    }
    skipUntil = index;
    found.push(preamble.slice(match.index, index).trimEnd());
  }
  return found;
}

export type ConvertedLatex = { tex: string; packages: string[] };

/**
 * Moves a LaTeX manuscript into another venue's template. Its definitions come along;
 * packages the target does not load are listed, commented out, for the author to decide.
 */
export function convertLatexTemplate(source: string, template: string): ConvertedLatex {
  const split = splitDocument(source);
  const { masked, bodyStart } = split;
  const bodyMasked = masked.slice(bodyStart, bodyStart + split.body.length);
  const find = (name: string) => commands(source, name, masked)[0]?.argument.trim();

  let start = 0;
  const maketitle = /\\maketitle\b/.exec(bodyMasked);
  if (maketitle) start = maketitle.index + maketitle[0].length;
  let abstract: string | undefined;
  const opening = /\\begin\{abstract\}/.exec(bodyMasked);
  const closing = /\\end\{abstract\}/.exec(bodyMasked);
  const firstSection = /\\(?:section|chapter)\*?\s*[[{]/.exec(bodyMasked)?.index ?? Infinity;
  if (opening && closing && closing.index > opening.index && opening.index < firstSection) {
    abstract = split.body.slice(opening.index + opening[0].length, closing.index).trim();
    start = Math.max(start, closing.index + closing[0].length);
  }

  // The references move to wherever the source had them, so an appendix stays after them.
  let body = "";
  let cursor = start;
  let marked = false;
  const bodyCommands = ["bibliographystyle", "bibliography", "printbibliography"]
    .flatMap((name) =>
      name === "printbibliography"
        ? [...bodyMasked.matchAll(/\\printbibliography\b(?:\[[^\]]*\])?/g)].map((match) => ({
            start: match.index,
            end: match.index + match[0].length,
          }))
        : commands(split.body, name, bodyMasked),
    )
    .filter((command) => command.start >= start)
    .sort((a, b) => a.start - b.start);
  for (const command of bodyCommands) {
    body += split.body.slice(cursor, command.start);
    if (!marked) body += BIBLIOGRAPHY_MARK;
    marked = true;
    cursor = command.end;
  }
  body += split.body.slice(cursor);

  const bibliographies = [
    ...commands(split.body, "bibliography", bodyMasked).flatMap((command) =>
      command.argument.split(","),
    ),
    ...commands(split.preamble, "addbibresource").map((command) => command.argument),
  ]
    .map((bib) => bib.trim().replace(/\.bib$/i, ""))
    .filter(Boolean);

  const target = splitDocument(template).preamble;
  const loaded = new Set(loadedPackages(target));
  const missing = packageStatements(split.preamble).filter((statement) =>
    statement.names.some((name) => !loaded.has(name)),
  );
  const packages = [
    ...new Set(missing.flatMap((statement) => statement.names.filter((name) => !loaded.has(name)))),
  ];
  // A definition the template already has would be defined twice.
  const macros = definitions(split.preamble).filter((macro) => !target.includes(macro));
  const extra = [
    macros.length ? `% Definitions from the original preamble\n${macros.join("\n")}` : "",
    missing.length
      ? `% Packages the original loaded that this template does not. Uncomment those the venue allows.\n${missing.map((statement) => `% ${statement.raw}`).join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const tex = applyLatexTemplate(
    template,
    { title: find("title"), author: find("author"), abstract, body, bibliographies },
    extra,
  );
  return { tex, packages };
}
