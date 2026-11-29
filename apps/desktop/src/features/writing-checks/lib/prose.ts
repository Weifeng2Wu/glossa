/** Replaces each match with spaces of the same length, keeping line breaks. */
function blank(text: string, pattern: RegExp) {
  return text.replace(pattern, (match) => match.replace(/[^\n]/g, " "));
}

const MARKDOWN: RegExp[] = [
  /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?=\r?\n|$)/, // front matter, only at the start
  /^(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\1[ \t]*$|$(?![\s\S]))/gm, // fenced code
  /`[^`\n]+`/g, // inline code
  /\$\$[\s\S]+?\$\$/g, // display math
  /(?<![\\$])\$(?!\s)[^$\n]+?(?<!\s)\$/g, // inline math
  /<!--[\s\S]*?-->/g, // comments
  /<\/?[a-zA-Z][^>\n]*>/g, // HTML tags
  /\[\[[^\]\n]*\]\]/g, // wiki links
  /\[[^\]\n]*@[^\]\n]*\]/g, // citations
  /\]\([^)\n]*\)/g, // link targets
  /^\s*\[[^\]\n]+\]:.*$/gm, // reference definitions
];

const LATEX_ARGUMENT_COMMANDS =
  "cite[a-zA-Z]*|[a-zA-Z]*ref|label|begin|end|usepackage|documentclass|input|include|includegraphics|bibliography|bibliographystyle|url|href|newcommand|renewcommand|newenvironment|DeclareMathOperator|setlength|addbibresource|graphicspath|hypersetup|definecolor|color|textcolor|pagestyle|thispagestyle|vspace|hspace";
const LATEX_MATH_ENVIRONMENTS =
  "equation|align|gather|multline|flalign|alignat|eqnarray|math|displaymath|verbatim|lstlisting|minted|tikzpicture|tabular";

const LATEX: RegExp[] = [
  /(?<!\\)%.*$/gm, // comments
  new RegExp(`\\\\begin\\{(${LATEX_MATH_ENVIRONMENTS})\\*?\\}[\\s\\S]*?\\\\end\\{\\1\\*?\\}`, "g"),
  /\\\[[\s\S]*?\\\]/g, // display math
  /\\\([\s\S]*?\\\)/g, // inline math
  /\$\$[\s\S]+?\$\$/g,
  /(?<!\\)\$[^$]+?(?<!\\)\$/g,
  new RegExp(`\\\\(?:${LATEX_ARGUMENT_COMMANDS})\\*?(?:\\[[^\\]]*\\])*(?:\\{[^{}]*\\})+`, "g"),
  /\\[a-zA-Z@]+\*?(?:\[[^\]\n]*\])?/g, // other commands; their {text} stays
];

const SHARED: RegExp[] = [
  /\bhttps?:\/\/[^\s)>\]]+/g, // URLs
  /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, // e-mail addresses
  /(?<![\w@])@[\p{L}\p{N}_][\p{L}\p{N}_:.-]*/gu, // bare citation keys and mentions
  /\b[\w-]+\.(?:md|tex|bib|pdf|png|jpe?g|svg|csv|json|py|js|ts)\b/gi, // file names
];

/**
 * The document with everything that is not prose — code, math, markup, links, citations —
 * replaced by spaces. Offsets are unchanged, so results map straight back to the source.
 */
export function maskNonProse(text: string, language: string): string {
  let masked = text;
  if (language === "markdown") {
    for (const pattern of MARKDOWN) masked = blank(masked, pattern);
  } else if (language === "latex") {
    for (const pattern of LATEX) masked = blank(masked, pattern);
    masked = masked.replace(/[{}]/g, " ");
  }
  for (const pattern of SHARED) masked = blank(masked, pattern);
  return masked;
}

export type ProseWord = { word: string; start: number; end: number };

const WORD = /[A-Za-zÀ-ɏ]+(?:['’][A-Za-zÀ-ɏ]+)*/g;

/**
 * Words worth spell-checking: Latin-script words of two letters or more, skipping
 * acronyms (`GPU`), mixed case (`iPhone`, `BERT-base`) and words joined to digits (`x2`).
 */
export function proseWords(text: string, language: string): ProseWord[] {
  const masked = maskNonProse(text, language);
  const words: ProseWord[] = [];
  for (const match of masked.matchAll(WORD)) {
    const word = match[0];
    const start = match.index;
    const end = start + word.length;
    if (
      word.length < 2 ||
      /[0-9_]/.test(masked[start - 1] ?? "") ||
      /[0-9_]/.test(masked[end] ?? "")
    )
      continue;
    if (/^\p{Lu}+$/u.test(word.replace(/['’]/g, "")) || /\p{Ll}\p{Lu}/u.test(word)) continue;
    words.push({ word: word.replace(/’/g, "'"), start, end });
  }
  return words;
}
