import type { EditorSelection } from "@/types/editor-selection";

/** Markup the preview does not show as text. */
const MARKUP = new Set(["*", "_", "`", "~", "#", ">", "[", "]"]);

/**
 * The source text with markup dropped and runs of whitespace as one space, and for each of
 * its characters the source offset it came from. Link and image targets — `](…)` — are
 * dropped whole, since the preview shows only their text.
 */
function plainText(source: string): { text: string; offsets: number[] } {
  let text = "";
  const offsets: number[] = [];
  for (let index = 0; index < source.length; index++) {
    const character = source[index] ?? "";
    if (character === "]" && source[index + 1] === "(") {
      const close = source.indexOf(")", index + 2);
      if (close > 0) {
        index = close;
        continue;
      }
    }
    if (MARKUP.has(character)) continue;
    if (/\s/.test(character)) {
      if (text.endsWith(" ") || !text) continue;
      text += " ";
    } else text += character;
    offsets.push(index);
  }
  return { text, offsets };
}

const normalize = (text: string) =>
  [...text]
    .filter((character) => !MARKUP.has(character))
    .join("")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Where text selected in the rendered preview sits in the Markdown source, as an editor
 * range. Markup inside the passage (emphasis, code, links) is allowed; text the preview
 * makes up, such as formatted citations, is not found. Returns null when it is not found.
 */
export function locateInMarkdown(source: string, selected: string): EditorSelection | null {
  const wanted = normalize(selected);
  if (!wanted) return null;
  const plain = plainText(source);
  const at = plain.text.indexOf(wanted);
  if (at < 0) return null;
  const start = plain.offsets[at];
  const last = plain.offsets[at + wanted.length - 1];
  if (start === undefined || last === undefined) return null;
  const position = (offset: number) => {
    const before = source.slice(0, offset).split("\n");
    return { line: before.length, column: (before.at(-1)?.length ?? 0) + 1 };
  };
  const from = position(start);
  const to = position(last + 1);
  return {
    text: source.slice(start, last + 1),
    startLineNumber: from.line,
    startColumn: from.column,
    endLineNumber: to.line,
    endColumn: to.column,
  };
}
