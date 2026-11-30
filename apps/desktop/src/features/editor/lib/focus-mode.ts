import type { editor, IDisposable, IRange } from "monaco-editor";

/** What stays clear in focus mode: the paragraph being written, or its sentence. */
export type FocusUnit = "paragraph" | "sentence";

export type FocusOptions = {
  unit: FocusUnit;
  /** Keep the cursor's row in the middle of the editor while writing. */
  typewriter: boolean;
};

const blank = (text: string) => !text.trim();

/**
 * The lines of the paragraph around `line`: up to the nearest blank lines. On a blank line,
 * just that line.
 */
export function paragraphAt(
  lineContent: (line: number) => string,
  lineCount: number,
  line: number,
): { start: number; end: number } {
  if (blank(lineContent(line))) return { start: line, end: line };
  let start = line;
  let end = line;
  while (start > 1 && !blank(lineContent(start - 1))) start--;
  while (end < lineCount && !blank(lineContent(end + 1))) end++;
  return { start, end };
}

/** Abbreviations whose period does not end a sentence. */
const ABBREVIATION =
  /(?:^|[\s(])(?:e\.g|i\.e|et al|cf|vs|etc|Fig|Figs|Eq|Eqs|Sec|Tab|No|Dr|Mr|Mrs|Ms|Prof|approx|resp)\.$/i;

/**
 * The sentence of `text` around `offset`, as `[start, end)` offsets with surrounding space
 * left out. Sentences end at `.`, `!` or `?` followed by space (not after an abbreviation or
 * before a lowercase word), and at `。！？` directly; closing quotes and brackets go with them.
 */
export function sentenceAt(text: string, offset: number): { start: number; end: number } {
  const ends: number[] = [];
  const pattern = /([.!?]+)(["'”’)\]]*)(?=\s+(\S)|$)|([。！？]+)(["'”’」』）]*)/g;
  for (const match of text.matchAll(pattern)) {
    const end = match.index + match[0].length;
    if (match[1]) {
      const next = match[3];
      if (next && /\p{Ll}/u.test(next)) continue;
      if (match[1] === "." && ABBREVIATION.test(text.slice(0, match.index + 1))) continue;
    }
    ends.push(end);
  }
  let start = 0;
  // A cursor just after the closing punctuation still belongs to that sentence.
  for (const end of ends) {
    if (offset <= end) return trimmed(text, start, end);
    start = end;
  }
  return trimmed(text, start, text.length);
}

function trimmed(text: string, start: number, end: number) {
  let from = start;
  let to = end;
  while (from < to && /\s/.test(text[from] ?? "")) from++;
  while (to > from && /\s/.test(text[to - 1] ?? "")) to--;
  return { start: from, end: to };
}

const STYLE_PROPERTIES = ["--focus-top", "--focus-bottom", "--focus-line", "--focus-strength"];

/**
 * Focus mode: while the author is typing, everything but the paragraph (or sentence) being
 * written is dimmed. A mask on the text layer dims outside the paragraph (see `.focus-mode`
 * in components.css), so moving to another paragraph glides; in sentence mode the rest of
 * the paragraph is dimmed by decorations. Reading leaves the text alone: the dimming lifts
 * when the editor loses focus or is scrolled with the wheel, and returns with the next edit.
 */
export function attachFocusMode(
  instance: editor.IStandaloneCodeEditor,
  options: FocusOptions,
): IDisposable {
  const root = instance.getDomNode();
  // The variables go on the content layer so the text and the indent guides beside it both
  // inherit them; only the text layer is masked (masking the whole, very large content
  // layer leaves stale cursor marks on screen).
  const content = root?.querySelector<HTMLElement>(".lines-content");
  const text = content?.querySelector<HTMLElement>(".view-lines");
  if (!root || !content || !text) return { dispose() {} };
  content.classList.add("focus-mode");
  const outside = instance.createDecorationsCollection();
  let frame = 0;
  let active = false;

  const place = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const model = instance.getModel();
      const selection = instance.getSelection();
      if (!model || !selection) return;
      const lineContent = (line: number) => model.getLineContent(line);
      const count = model.getLineCount();
      const first = paragraphAt(lineContent, count, selection.startLineNumber).start;
      const last = paragraphAt(lineContent, count, selection.endLineNumber).end;
      const top = instance.getScrolledVisiblePosition({ lineNumber: first, column: 1 });
      const bottom = instance.getScrolledVisiblePosition({
        lineNumber: last,
        column: model.getLineMaxColumn(last),
      });
      if (!top || !bottom) return;
      // Editor coordinates to the text layer's own, which scrolls with the text.
      const offset = root.getBoundingClientRect().top - text.getBoundingClientRect().top;
      content.style.setProperty("--focus-top", `${top.top + offset}px`);
      content.style.setProperty("--focus-bottom", `${bottom.top + bottom.height + offset}px`);
      content.style.setProperty("--focus-line", `${top.height}px`);

      const ranges: IRange[] = [];
      if (options.unit === "sentence" && selection.isEmpty()) {
        const paragraph = {
          startLineNumber: first,
          startColumn: 1,
          endLineNumber: last,
          endColumn: model.getLineMaxColumn(last),
        };
        const base = model.getOffsetAt({ lineNumber: first, column: 1 });
        const sentence = sentenceAt(
          model.getValueInRange(paragraph),
          model.getOffsetAt(selection.getPosition()) - base,
        );
        const from = model.getPositionAt(base + sentence.start);
        const to = model.getPositionAt(base + sentence.end);
        ranges.push(
          { ...paragraph, endLineNumber: from.lineNumber, endColumn: from.column },
          { ...paragraph, startLineNumber: to.lineNumber, startColumn: to.column },
        );
      }
      outside.set(
        ranges.map((range) => ({ range, options: { inlineClassName: "focus-outside" } })),
      );
    });
  };
  const dim = (on: boolean) => {
    active = on;
    content.style.setProperty("--focus-strength", on ? "1" : "0");
  };
  const read = () => dim(false);
  const center = () => {
    const position = instance.getPosition();
    if (options.typewriter && active && position) instance.revealPositionInCenter(position);
  };

  const listeners = [
    instance.onDidChangeCursorSelection(place),
    instance.onDidChangeCursorPosition((event) => {
      if (event.source === "keyboard") center();
    }),
    instance.onDidLayoutChange(place),
    instance.onDidContentSizeChange(place),
    instance.onDidChangeModelContent((event) => {
      if (!event.isFlush && instance.hasTextFocus()) {
        dim(true);
        center();
      }
      place();
    }),
    instance.onDidChangeModel(() => {
      read();
      place();
    }),
    instance.onDidBlurEditorText(read),
  ];
  root.addEventListener("wheel", read, { passive: true });
  place();
  return {
    dispose() {
      cancelAnimationFrame(frame);
      for (const listener of listeners) listener.dispose();
      root.removeEventListener("wheel", read);
      outside.clear();
      content.classList.remove("focus-mode");
      for (const name of STYLE_PROPERTIES) content.style.removeProperty(name);
    },
  };
}
