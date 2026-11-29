import type { CitationItem } from "citeproc";

/** One bracketed Pandoc citation such as `[see @a, p. 3; -@b]`, with its range in the text. */
export type CitationCluster = { start: number; end: number; items: CitationItem[] };

const KEY = /^(-?)@([\p{L}\p{N}_](?:[\p{L}\p{N}_:.#$%&+?<>~/-]*[\p{L}\p{N}_])?)/u;

const LABELS: [RegExp, string][] = [
  [/^(?:pp?|pages?)\.?$/i, "page"],
  [/^(?:ch|chap|chapters?)\.?$/i, "chapter"],
  [/^(?:sec|sections?|§§?)\.?$/i, "section"],
  [/^(?:figs?|figures?)\.?$/i, "figure"],
  [/^(?:vols?|volumes?)\.?$/i, "volume"],
  [/^(?:para|paragraphs?|¶¶?)\.?$/i, "paragraph"],
  [/^(?:ll?|lines?)\.?$/i, "line"],
  [/^(?:nn?|notes?)\.?$/i, "note"],
];

/** Reads `p. 33`, `chap. 2, emphasis added` or a bare page number after a key. */
function locator(text: string): Pick<CitationItem, "locator" | "label" | "suffix"> {
  const rest = text.replace(/^\s*,?\s*/, "");
  if (!rest) return {};
  const labelled = /^([^\s\d]+)\s*(\d[\w–—-]*(?:\s*[,–—-]\s*\d[\w–—-]*)*)(.*)$/u.exec(rest);
  const label = labelled && LABELS.find(([pattern]) => pattern.test(labelled[1] ?? ""))?.[1];
  if (labelled && label)
    return { label, locator: (labelled[2] ?? "").trim(), ...suffix(labelled[3] ?? "") };
  const bare = /^(\d[\w–—-]*)(.*)$/u.exec(rest);
  if (bare) return { label: "page", locator: bare[1], ...suffix(bare[2] ?? "") };
  return { suffix: `, ${rest.trim()}` };
}

function suffix(text: string) {
  const value = text.trim();
  return value ? { suffix: value.startsWith(",") ? value : ` ${value}` } : {};
}

function parseItem(text: string): CitationItem | null {
  // `@` must start a word, so an e-mail address is not a citation.
  const at = text.search(/(?<!\S)-?@[\p{L}\p{N}_]/u);
  if (at < 0) return null;
  const match = KEY.exec(text.slice(at));
  if (!match?.[2]) return null;
  const prefix = text.slice(0, at).trim();
  return {
    id: match[2],
    ...(prefix ? { prefix: `${prefix} ` } : {}),
    ...(match[1] ? { "suppress-author": true } : {}),
    ...locator(text.slice(at + match[0].length)),
  };
}

/** Bracketed citations in a run of text; a bracket followed by `(` is a link, not a citation. */
export function findCitations(text: string): CitationCluster[] {
  const clusters: CitationCluster[] = [];
  for (const match of text.matchAll(/\[([^[\]\n]*@[^[\]\n]*)\](?![([])/gu)) {
    const items = (match[1] ?? "").split(";").map(parseItem);
    if (!items.length || items.some((item) => !item)) continue;
    clusters.push({
      start: match.index,
      end: match.index + match[0].length,
      items: items as CitationItem[],
    });
  }
  return clusters;
}

/** Swaps each known citation cluster in a run of text for its rendering. */
export function replaceCitations(text: string, rendered: ReadonlyMap<string, string>): string {
  let result = text;
  for (const cluster of findCitations(text).reverse()) {
    const replacement = rendered.get(text.slice(cluster.start, cluster.end));
    if (replacement !== undefined)
      result = result.slice(0, cluster.start) + replacement + result.slice(cluster.end);
  }
  return result;
}
