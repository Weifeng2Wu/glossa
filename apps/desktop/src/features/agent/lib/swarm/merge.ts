/** Line-based three-way merge for swarm manuscripts. Overlapping edits never auto-resolve. */

export type MergeConflict = {
  /** 1-based line in the base where the conflicting region starts. */
  baseLine: number;
  base: string[];
  ours: string[];
  theirs: string[];
};

export type MergeResult =
  | { ok: true; text: string }
  | { ok: false; text: string; conflicts: MergeConflict[] };

const DP_LIMIT = 4_000_000;

function lcsTable(a: readonly string[], b: readonly string[]) {
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1)
      table[i * width + j] =
        a[i] === b[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
  return table;
}

/** Longest increasing subsequence of `values`, as indexes into it. */
function increasing(values: readonly number[]): number[] {
  const tails: number[] = [];
  const previous = new Array<number>(values.length).fill(-1);
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index] ?? 0;
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((values[tails[middle] ?? 0] ?? 0) < value) low = middle + 1;
      else high = middle;
    }
    if (low > 0) previous[index] = tails[low - 1] ?? -1;
    tails[low] = index;
  }
  const result: number[] = [];
  let cursor = tails[tails.length - 1] ?? -1;
  while (cursor >= 0) {
    result.push(cursor);
    cursor = previous[cursor] ?? -1;
  }
  return result.reverse();
}

/**
 * Matching line pairs `[indexInA, indexInB]`, strictly increasing in both. Exact LCS
 * for small regions; for large ones, patience anchors on lines unique to both sides.
 */
export function matchLines(a: readonly string[], b: readonly string[]): [number, number][] {
  const pairs: [number, number][] = [];
  const solve = (a0: number, a1: number, b0: number, b1: number) => {
    const head: [number, number][] = [];
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) head.push([a0++, b0++]);
    const tail: [number, number][] = [];
    while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) tail.unshift([--a1, --b1]);
    pairs.push(...head);
    const n = a1 - a0;
    const m = b1 - b0;
    if (n > 0 && m > 0) {
      if (n * m <= DP_LIMIT) {
        const left = a.slice(a0, a1);
        const right = b.slice(b0, b1);
        const table = lcsTable(left, right);
        const width = m + 1;
        let i = 0;
        let j = 0;
        while (i < n && j < m) {
          if (left[i] === right[j]) {
            pairs.push([a0 + i, b0 + j]);
            i += 1;
            j += 1;
          } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) i += 1;
          else j += 1;
        }
      } else {
        const counts = new Map<string, { a: number; b: number; ai: number; bi: number }>();
        for (let i = a0; i < a1; i += 1) {
          const line = a[i] ?? "";
          const entry = counts.get(line) ?? { a: 0, b: 0, ai: i, bi: -1 };
          entry.a += 1;
          counts.set(line, entry);
        }
        for (let j = b0; j < b1; j += 1) {
          const entry = counts.get(b[j] ?? "");
          if (!entry) continue;
          entry.b += 1;
          entry.bi = j;
        }
        const anchors = [...counts.values()]
          .filter((entry) => entry.a === 1 && entry.b === 1)
          .sort((left, right) => left.ai - right.ai);
        const chain = increasing(anchors.map((entry) => entry.bi)).map((index) => anchors[index]);
        let ai = a0;
        let bi = b0;
        for (const anchor of chain) {
          if (!anchor) continue;
          solve(ai, anchor.ai, bi, anchor.bi);
          pairs.push([anchor.ai, anchor.bi]);
          ai = anchor.ai + 1;
          bi = anchor.bi + 1;
        }
        if (chain.length) solve(ai, a1, bi, b1);
      }
    }
    pairs.push(...tail);
  };
  solve(0, a.length, 0, b.length);
  return pairs;
}

const same = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((line, index) => line === right[index]);

/**
 * Merges `theirs` (a worker's version) into `ours` (the current review copy), both
 * derived from `base`. Non-overlapping changes combine; identical changes merge once;
 * overlapping different changes are conflicts and keep `ours` in the returned text.
 */
export function merge3(base: string, ours: string, theirs: string): MergeResult {
  if (ours === theirs || theirs === base) return { ok: true, text: ours };
  if (ours === base) return { ok: true, text: theirs };
  const baseLines = base.split("\n");
  const ourLines = ours.split("\n");
  const theirLines = theirs.split("\n");
  const toOurs = new Map(matchLines(baseLines, ourLines));
  const toTheirs = new Map(matchLines(baseLines, theirLines));
  const output: string[] = [];
  const conflicts: MergeConflict[] = [];
  let i = 0;
  let a = 0;
  let b = 0;
  while (i < baseLines.length || a < ourLines.length || b < theirLines.length) {
    while (i < baseLines.length && toOurs.get(i) === a && toTheirs.get(i) === b) {
      output.push(baseLines[i] ?? "");
      i += 1;
      a += 1;
      b += 1;
    }
    if (i >= baseLines.length && a >= ourLines.length && b >= theirLines.length) break;
    let k = i;
    while (k < baseLines.length && !(toOurs.has(k) && toTheirs.has(k))) k += 1;
    const nextOurs = k < baseLines.length ? (toOurs.get(k) ?? ourLines.length) : ourLines.length;
    const nextTheirs =
      k < baseLines.length ? (toTheirs.get(k) ?? theirLines.length) : theirLines.length;
    const baseChunk = baseLines.slice(i, k);
    const ourChunk = ourLines.slice(a, nextOurs);
    const theirChunk = theirLines.slice(b, nextTheirs);
    if (same(ourChunk, baseChunk)) output.push(...theirChunk);
    else if (same(theirChunk, baseChunk) || same(ourChunk, theirChunk)) output.push(...ourChunk);
    else {
      conflicts.push({ baseLine: i + 1, base: baseChunk, ours: ourChunk, theirs: theirChunk });
      output.push(...ourChunk);
    }
    i = k;
    a = nextOurs;
    b = nextTheirs;
  }
  const text = output.join("\n");
  return conflicts.length ? { ok: false, text, conflicts } : { ok: true, text };
}

const CITATION =
  /\\(?:[A-Za-z]*cite[A-Za-z]*|autocite|parencite|textcite)\*?(?:\[[^\]]*\]){0,2}\{([^}]*)\}|\[([^\]]*@[^\]]*)\]/g;

/** Citation keys used in LaTeX (`\cite{a,b}`) or Pandoc (`[@a; @b]`) text. */
export function citationKeys(text: string): Set<string> {
  const keys = new Set<string>();
  for (const match of text.matchAll(CITATION)) {
    if (match[1] !== undefined)
      for (const key of match[1].split(",")) {
        const trimmed = key.trim();
        if (trimmed) keys.add(trimmed);
      }
    if (match[2] !== undefined)
      for (const found of match[2].matchAll(/(?:^|[\s;-])@([\w:.#$%&+?<>~/-]+)/g)) {
        const key = found[1]?.replace(/[.:]+$/, "");
        if (key) keys.add(key);
      }
  }
  return keys;
}
