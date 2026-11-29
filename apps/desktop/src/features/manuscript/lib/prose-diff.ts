export type DiffPart = { kind: "same" | "added" | "removed"; text: string };
export type ParagraphDiff =
  | { kind: "same" | "added" | "removed"; text: string }
  | { kind: "changed"; parts: DiffPart[] };

/** Longest common subsequence of two lists, as index pairs. */
function lcs<T>(
  a: readonly T[],
  b: readonly T[],
  equal: (x: T, y: T) => boolean,
): [number, number][] {
  const rows = a.length + 1;
  const columns = b.length + 1;
  const table = new Uint32Array(rows * columns);
  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1)
      table[i * columns + j] = equal(a[i] as T, b[j] as T)
        ? (table[(i + 1) * columns + j + 1] ?? 0) + 1
        : Math.max(table[(i + 1) * columns + j] ?? 0, table[i * columns + j + 1] ?? 0);
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (equal(a[i] as T, b[j] as T)) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
    } else if ((table[(i + 1) * columns + j] ?? 0) >= (table[i * columns + j + 1] ?? 0)) i += 1;
    else j += 1;
  }
  return pairs;
}

const paragraphs = (text: string) =>
  text
    .replace(/\r\n/g, "\n")
    .split(/\n[ \t]*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

function similarity(first: string, second: string) {
  const a = words(first);
  const b = words(second);
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared / (a.size + b.size - shared);
}

/** Word-level changes inside one paragraph; whitespace travels with the word before it. */
export function wordDiff(before: string, after: string): DiffPart[] {
  const tokenize = (text: string) => text.match(/\S+\s*/g) ?? [];
  const a = tokenize(before);
  const b = tokenize(after);
  // Very long paragraphs are compared as a whole to keep the table small.
  if (a.length * b.length > 4_000_000)
    return [
      { kind: "removed", text: before },
      { kind: "added", text: after },
    ];
  const parts: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], text: string) => {
    const last = parts.at(-1);
    if (last?.kind === kind) last.text += text;
    else if (text) parts.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  for (const [x, y] of lcs(a, b, (p, q) => p.trim() === q.trim())) {
    while (i < x) push("removed", a[i++] ?? "");
    while (j < y) push("added", b[j++] ?? "");
    push("same", b[j] ?? "");
    i += 1;
    j += 1;
  }
  while (i < a.length) push("removed", a[i++] ?? "");
  while (j < b.length) push("added", b[j++] ?? "");
  return parts;
}

/**
 * Compares two versions of a manuscript paragraph by paragraph. Unchanged paragraphs are
 * matched first; between them, a removed and an added paragraph that share enough words
 * are shown as one changed paragraph with word-level edits.
 */
export function proseDiff(before: string, after: string): ParagraphDiff[] {
  const a = paragraphs(before);
  const b = paragraphs(after);
  const result: ParagraphDiff[] = [];
  const flush = (removed: string[], added: string[]) => {
    const unmatched = [...added];
    for (const old of removed) {
      const best = unmatched
        .map((text, index) => ({ index, score: similarity(old, text) }))
        .sort((first, second) => second.score - first.score)[0];
      if (best && best.score >= 0.3) {
        const [text] = unmatched.splice(best.index, 1);
        result.push({ kind: "changed", parts: wordDiff(old, text ?? "") });
      } else result.push({ kind: "removed", text: old });
    }
    for (const text of unmatched) result.push({ kind: "added", text });
  };
  let i = 0;
  let j = 0;
  for (const [x, y] of lcs(a, b, (p, q) => p === q)) {
    flush(a.slice(i, x), b.slice(j, y));
    result.push({ kind: "same", text: b[y] ?? "" });
    i = x + 1;
    j = y + 1;
  }
  flush(a.slice(i), b.slice(j));
  return result;
}
