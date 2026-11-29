import { invoke } from "@tauri-apps/api/core";
import { appStorage } from "@/lib/storage/app-storage";
import type { PaperMetadata } from "./bibtex";
import type { LibraryItem } from "./library";
import {
  type CitationContext,
  type LookupSource,
  type OpenAlexWork,
  parseCitationContexts,
  parseLookupResponse,
  parseOpenAlexWorks,
  publishedVersionOf,
} from "./metadata";

/* ---------- Identity ---------- */

/** The DOI OpenAlex knows a library entry by; arXiv preprints have DataCite DOIs. */
export function trackingDoi(item: Pick<LibraryItem, "doi" | "arxiv">): string {
  if (item.doi.trim()) return item.doi.trim().toLowerCase();
  return item.arxiv.trim() ? `10.48550/arxiv.${item.arxiv.trim().toLowerCase()}` : "";
}

function metadataDoi(metadata: PaperMetadata) {
  return trackingDoi({ doi: metadata.doi, arxiv: metadata.arxiv });
}

/** The library entry a found paper already is, if any. */
export function libraryMatch(
  items: readonly LibraryItem[],
  metadata: PaperMetadata,
): LibraryItem | undefined {
  const doi = metadataDoi(metadata);
  return doi ? items.find((item) => trackingDoi(item) === doi) : undefined;
}

/* ---------- Retractions and citation counts ---------- */

export type TrackedWork = { citedBy: number; retracted: boolean };
export type TrackingReport = { checkedAt: number; works: Record<string, TrackedWork> };

const BATCH = 50;

/**
 * Asks OpenAlex, 50 DOIs per request, whether each entry was retracted and how often it is
 * cited. Entries without a DOI or arXiv id are not tracked.
 */
export async function checkLibrary(
  items: readonly LibraryItem[],
  onProgress?: (done: number, total: number) => void,
): Promise<TrackingReport> {
  const byDoi = new Map<string, string>();
  for (const item of items) {
    const doi = trackingDoi(item);
    if (/^10\.[^\s|,]+$/.test(doi)) byDoi.set(doi, item.key);
  }
  const dois = [...byDoi.keys()];
  const works: Record<string, TrackedWork> = {};
  for (let start = 0; start < dois.length; start += BATCH) {
    onProgress?.(start, dois.length);
    const body = await invokeLookup("openalex-dois", dois.slice(start, start + BATCH).join("|"));
    for (const work of parseOpenAlexWorks(body)) {
      const key = byDoi.get(metadataDoi(work.metadata));
      if (key) works[key] = { citedBy: work.citedBy, retracted: work.retracted };
    }
  }
  return { checkedAt: Date.now(), works };
}

/* ---------- Citation network ---------- */

export type CitationNetwork = {
  work: OpenAlexWork;
  /** Works this paper cites. */
  references: OpenAlexWork[];
  /** Works citing this paper, most cited first. */
  citations: OpenAlexWork[];
};

/** The paper's place in the literature: what it cites and what cites it (50 of each at most). */
export async function citationNetwork(
  item: Pick<LibraryItem, "doi" | "arxiv">,
): Promise<CitationNetwork | null> {
  const doi = trackingDoi(item);
  if (!doi) return null;
  const [work] = parseOpenAlexWorks(await invokeLookup("openalex-doi", doi));
  if (!work) return null;
  const [references, citations] = await Promise.all([
    invokeLookup("openalex-references", work.id).then(parseOpenAlexWorks),
    invokeLookup("openalex-citations", work.id).then(parseOpenAlexWorks),
  ]);
  return { work, references, citations };
}

/** How Semantic Scholar knows an entry: by DOI, else by arXiv id. */
export function semanticScholarId(item: Pick<LibraryItem, "doi" | "arxiv">): string {
  if (item.doi.trim()) return `DOI:${item.doi.trim()}`;
  return item.arxiv.trim() ? `arXiv:${item.arxiv.trim()}` : "";
}

/** The sentences in which other papers cite this one (100 citing papers at most). */
export async function citationContexts(
  item: Pick<LibraryItem, "doi" | "arxiv">,
): Promise<CitationContext[]> {
  const id = semanticScholarId(item);
  if (!id) return [];
  const contexts = parseCitationContexts(await invokeLookup("semanticscholar-citations", id));
  return contexts.filter((entry) => entry.contexts.length > 0);
}

/** The published version of an arXiv preprint, when there is one. */
export async function publishedVersion(
  item: Pick<LibraryItem, "arxiv">,
): Promise<PaperMetadata | null> {
  if (!item.arxiv.trim()) return null;
  return publishedVersionOf(
    await invokeLookup("semanticscholar-paper", `arXiv:${item.arxiv.trim()}`),
  );
}

/* ---------- Feeds ---------- */

export const FEED_SOURCES = ["arxiv", "openalex"] as const;
export type FeedSource = (typeof FEED_SOURCES)[number];

export type LiteratureFeed = {
  id: string;
  name: string;
  source: FeedSource;
  /** arXiv: keywords, or a search expression such as `cat:cs.CL AND abs:retrieval`. OpenAlex: keywords. */
  query: string;
  /** Ids of papers already shown, newest check last; bounded. */
  seen: string[];
};

export type FeedEntry = { id: string; metadata: PaperMetadata; fresh: boolean };

const SEEN_LIMIT = 500;
const ARXIV_FIELD = /\b(?:ti|au|abs|co|jr|cat|rn|id|all):/i;

/** Plain keywords become an all-fields AND search; arXiv expressions pass through. */
export function arxivSearchExpression(query: string): string {
  const text = query.trim();
  if (ARXIV_FIELD.test(text)) return text;
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => `all:${word.replace(/[():"]/g, "")}`)
    .join(" AND ");
}

/** Fetches a feed's newest papers; those not seen at the previous check are `fresh`. */
export async function fetchFeed(feed: LiteratureFeed): Promise<FeedEntry[]> {
  const entries: { id: string; metadata: PaperMetadata }[] =
    feed.source === "arxiv"
      ? parseLookupResponse(
          "arxiv-recent",
          await invokeLookup("arxiv-recent", arxivSearchExpression(feed.query)),
        ).map((metadata) => ({ id: `arxiv:${metadata.arxiv}`, metadata }))
      : parseOpenAlexWorks(await invokeLookup("openalex-recent", feed.query)).map((work) => ({
          id: work.id,
          metadata: work.metadata,
        }));
  const seen = new Set(feed.seen);
  // A feed's first check has nothing to compare with, so nothing is marked new.
  return entries.map((entry) => ({ ...entry, fresh: feed.seen.length > 0 && !seen.has(entry.id) }));
}

/** The feed after its entries were shown. */
export function markSeen(feed: LiteratureFeed, entries: readonly FeedEntry[]): LiteratureFeed {
  const seen = [...new Set([...feed.seen, ...entries.map((entry) => entry.id)])];
  return { ...feed, seen: seen.slice(-SEEN_LIMIT) };
}

/* ---------- Storage ---------- */

const FEEDS_KEY = "glossa-library-feeds-v1:";
const TRACKING_KEY = "glossa-library-tracking-v1:";

function readJson(key: string): unknown {
  try {
    return JSON.parse(appStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    appStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Kept for this session only.
  }
}

function isFeed(value: unknown): value is LiteratureFeed {
  if (!value || typeof value !== "object") return false;
  const feed = value as Record<string, unknown>;
  return (
    typeof feed.id === "string" &&
    typeof feed.name === "string" &&
    FEED_SOURCES.some((source) => source === feed.source) &&
    typeof feed.query === "string" &&
    Array.isArray(feed.seen) &&
    feed.seen.every((id) => typeof id === "string")
  );
}

export function storedFeeds(projectPath: string): LiteratureFeed[] {
  const value = readJson(FEEDS_KEY + encodeURIComponent(projectPath));
  return Array.isArray(value) ? value.filter(isFeed) : [];
}

export function storeFeeds(projectPath: string, feeds: readonly LiteratureFeed[]) {
  writeJson(FEEDS_KEY + encodeURIComponent(projectPath), feeds);
}

export function storedTracking(projectPath: string): TrackingReport | null {
  const value = readJson(TRACKING_KEY + encodeURIComponent(projectPath));
  if (!value || typeof value !== "object") return null;
  const { checkedAt, works } = value as Record<string, unknown>;
  if (typeof checkedAt !== "number" || !works || typeof works !== "object") return null;
  const valid = Object.entries(works).filter(
    ([, work]) =>
      work &&
      typeof (work as TrackedWork).citedBy === "number" &&
      typeof (work as TrackedWork).retracted === "boolean",
  );
  return { checkedAt, works: Object.fromEntries(valid) as Record<string, TrackedWork> };
}

export function storeTracking(projectPath: string, report: TrackingReport) {
  writeJson(TRACKING_KEY + encodeURIComponent(projectPath), report);
}

/* ---------- Transport ---------- */

/** Raw lookup body; a missing record reads as an empty result. */
async function invokeLookup(source: LookupSource, query: string): Promise<string> {
  try {
    return await invoke<string>("library_lookup", { source, query });
  } catch (error) {
    if (String(error).includes("LIBRARY_NOT_FOUND")) return "{}";
    throw error;
  }
}
