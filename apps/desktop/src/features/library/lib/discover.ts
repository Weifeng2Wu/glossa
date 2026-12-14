import { invoke } from "@tauri-apps/api/core";
import { appStorage } from "@/lib/storage/app-storage";
import { EMPTY_METADATA, type PaperMetadata } from "./bibtex";

export type DiscoverTab = "conferences" | "arxiv" | "disciplines";
export type DiscoverSort = "relevance" | "newest" | "citations";

export const OPENALEX_KEY_SCOPE = '["","openalex",""]';
export const SEMANTIC_SCHOLAR_KEY_SCOPE = '["","semanticscholar",""]';
export const OPENALEX_API_URL = "https://openalex.org/settings/api";
export const SEMANTIC_SCHOLAR_API_URL = "https://www.semanticscholar.org/product/api";
export const DISCOVER_GUIDE_SEEN_KEY = "glossa-discover-key-guide-seen-v1";

export type DiscoveryKeyProvider = "openalex" | "semanticscholar";
export type DiscoveryKeysStatus = { openalex: boolean; semanticscholar: boolean };

function keyScopeOf(provider: DiscoveryKeyProvider): string {
  return provider === "openalex" ? OPENALEX_KEY_SCOPE : SEMANTIC_SCHOLAR_KEY_SCOPE;
}

export async function readDiscoveryKeysStatus(): Promise<DiscoveryKeysStatus> {
  const [openalex, semanticscholar] = await Promise.all([
    invoke<string | null>("agent_api_key_read", { scope: OPENALEX_KEY_SCOPE }).catch(() => null),
    invoke<string | null>("agent_api_key_read", { scope: SEMANTIC_SCHOLAR_KEY_SCOPE }).catch(
      () => null,
    ),
  ]);
  return {
    openalex: Boolean(openalex?.trim()),
    semanticscholar: Boolean(semanticscholar?.trim()),
  };
}

export function saveDiscoveryKey(provider: DiscoveryKeyProvider, apiKey: string): Promise<void> {
  return invoke<void>("agent_api_key_write", {
    scope: keyScopeOf(provider),
    apiKey: apiKey.trim(),
  });
}

export function deleteDiscoveryKey(provider: DiscoveryKeyProvider): Promise<void> {
  return invoke<void>("agent_api_key_delete", {
    scope: keyScopeOf(provider),
  });
}

export function isDiscoverGuideSeen(): boolean {
  try {
    return appStorage.getItem(DISCOVER_GUIDE_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markDiscoverGuideSeen(): void {
  try {
    appStorage.setItem(DISCOVER_GUIDE_SEEN_KEY, "1");
  } catch {}
}

export type DiscoverPaper = {
  id: string;
  metadata: PaperMetadata;
  abstract?: string;
  /** Author note / acceptance comment from arXiv (e.g. "Accepted at ICLR 2025 Spotlight"). */
  comment?: string;
  /** Direct HTTPS link to an open-access PDF when available. */
  pdfUrl?: string;
  citedBy?: number;
  retracted?: boolean;
  categories?: string[];
  publishedDate?: string;
  source: "arxiv" | "crossref" | "openalex" | "semanticscholar";
};

export type DiscoverParams = {
  tab: DiscoverTab;
  query: string;
  categories: string[];
  excludeCategories?: string[];
  venues?: string[];
  customVenue?: string;
  yearFrom?: number;
  yearTo?: number;
  sort: DiscoverSort;
  openAccessOnly?: boolean;
  offset?: number;
  limit?: number;
  /** Only use OpenAlex or Semantic Scholar when the user has explicitly configured their API keys. */
  keys?: DiscoveryKeysStatus;
};

export type DiscoverResult = {
  papers: DiscoverPaper[];
  total?: number;
  hasMore: boolean;
  fallbackUsed?: boolean;
};

export const CONFERENCE_YEARS: readonly number[] = [2026, 2025, 2024, 2023, 2022];

export type ArxivCategoryGroup = {
  id: "aiMl" | "systems" | "mathPhysics" | "bioEcon";
  categories: readonly { code: string; label: string }[];
};

export const ARXIV_CATEGORY_GROUPS: readonly ArxivCategoryGroup[] = [
  {
    id: "aiMl",
    categories: [
      { code: "cs.AI", label: "cs.AI" },
      { code: "cs.LG", label: "cs.LG" },
      { code: "cs.CL", label: "cs.CL" },
      { code: "cs.CV", label: "cs.CV" },
      { code: "cs.IR", label: "cs.IR" },
      { code: "cs.RO", label: "cs.RO" },
      { code: "cs.NE", label: "cs.NE" },
      { code: "stat.ML", label: "stat.ML" },
    ],
  },
  {
    id: "systems",
    categories: [
      { code: "cs.SE", label: "cs.SE" },
      { code: "cs.CR", label: "cs.CR" },
      { code: "cs.DB", label: "cs.DB" },
      { code: "cs.DC", label: "cs.DC" },
      { code: "cs.HC", label: "cs.HC" },
      { code: "cs.PL", label: "cs.PL" },
    ],
  },
  {
    id: "mathPhysics",
    categories: [
      { code: "math.OC", label: "math.OC" },
      { code: "math.ST", label: "math.ST" },
      { code: "quant-ph", label: "quant-ph" },
      { code: "physics.comp-ph", label: "physics.comp-ph" },
    ],
  },
  {
    id: "bioEcon",
    categories: [
      { code: "q-bio.QM", label: "q-bio.QM" },
      { code: "q-bio.NC", label: "q-bio.NC" },
      { code: "econ.EM", label: "econ.EM" },
      { code: "q-fin.ST", label: "q-fin.ST" },
    ],
  },
];

export type ConferencePreset = {
  id: string;
  label: string;
  /** Short token used in arXiv `co:` acceptance comments (e.g. "NeurIPS", "ICLR"). */
  arxivComment: string;
  /** Container title search string for Crossref proceedings queries. */
  crossrefVenue: string;
};

export type ConferenceGroup = {
  id: "aiMl" | "nlp" | "cv" | "dataIr" | "systemsSec";
  venues: readonly ConferencePreset[];
};

export const TOP_CONFERENCE_GROUPS: readonly ConferenceGroup[] = [
  {
    id: "aiMl",
    venues: [
      {
        id: "neurips",
        label: "NeurIPS",
        arxivComment: "NeurIPS",
        crossrefVenue: "Neural Information Processing Systems",
      },
      {
        id: "icml",
        label: "ICML",
        arxivComment: "ICML",
        crossrefVenue: "International Conference on Machine Learning",
      },
      {
        id: "iclr",
        label: "ICLR",
        arxivComment: "ICLR",
        crossrefVenue: "International Conference on Learning Representations",
      },
      {
        id: "aaai",
        label: "AAAI",
        arxivComment: "AAAI",
        crossrefVenue: "AAAI Conference on Artificial Intelligence",
      },
      {
        id: "ijcai",
        label: "IJCAI",
        arxivComment: "IJCAI",
        crossrefVenue: "International Joint Conference on Artificial Intelligence",
      },
    ],
  },
  {
    id: "nlp",
    venues: [
      {
        id: "acl",
        label: "ACL",
        arxivComment: "ACL",
        crossrefVenue: "Association for Computational Linguistics",
      },
      {
        id: "emnlp",
        label: "EMNLP",
        arxivComment: "EMNLP",
        crossrefVenue: "Empirical Methods in Natural Language Processing",
      },
      {
        id: "naacl",
        label: "NAACL",
        arxivComment: "NAACL",
        crossrefVenue: "North American Chapter of the Association for Computational Linguistics",
      },
    ],
  },
  {
    id: "cv",
    venues: [
      {
        id: "cvpr",
        label: "CVPR",
        arxivComment: "CVPR",
        crossrefVenue: "Computer Vision and Pattern Recognition",
      },
      {
        id: "iccv",
        label: "ICCV",
        arxivComment: "ICCV",
        crossrefVenue: "International Conference on Computer Vision",
      },
      {
        id: "eccv",
        label: "ECCV",
        arxivComment: "ECCV",
        crossrefVenue: "European Conference on Computer Vision",
      },
    ],
  },
  {
    id: "dataIr",
    venues: [
      {
        id: "kdd",
        label: "KDD",
        arxivComment: "KDD",
        crossrefVenue: "Knowledge Discovery and Data Mining",
      },
      {
        id: "sigir",
        label: "SIGIR",
        arxivComment: "SIGIR",
        crossrefVenue: "Research and Development in Information Retrieval",
      },
      {
        id: "www",
        label: "WWW",
        arxivComment: "WWW",
        crossrefVenue: "The Web Conference",
      },
    ],
  },
  {
    id: "systemsSec",
    venues: [
      {
        id: "sosp",
        label: "SOSP",
        arxivComment: "SOSP",
        crossrefVenue: "Symposium on Operating Systems Principles",
      },
      {
        id: "osdi",
        label: "OSDI",
        arxivComment: "OSDI",
        crossrefVenue: "Operating Systems Design and Implementation",
      },
      {
        id: "sp",
        label: "IEEE S&P",
        arxivComment: "IEEE S&P",
        crossrefVenue: "IEEE Symposium on Security and Privacy",
      },
      {
        id: "ccs",
        label: "CCS",
        arxivComment: "CCS",
        crossrefVenue: "Computer and Communications Security",
      },
    ],
  },
];

export const ALL_CONFERENCE_PRESETS: readonly ConferencePreset[] = TOP_CONFERENCE_GROUPS.flatMap(
  (group) => group.venues,
);

export type DisciplinePreset = {
  id: string;
  key: string;
  /** Topic term appended when browsing this discipline via Crossref. */
  crossrefTerm: string;
};

/** Major academic disciplines for cross-field literature discovery. */
export const OPENALEX_FIELDS: readonly DisciplinePreset[] = [
  { id: "fields/17", key: "cs", crossrefTerm: "computer science" },
  { id: "fields/27", key: "medicine", crossrefTerm: "clinical medicine" },
  { id: "fields/13", key: "biology", crossrefTerm: "molecular biology" },
  { id: "fields/31", key: "physics", crossrefTerm: "physics" },
  { id: "fields/26", key: "mathematics", crossrefTerm: "mathematics" },
  { id: "fields/22", key: "engineering", crossrefTerm: "engineering" },
  { id: "fields/20", key: "economics", crossrefTerm: "economics" },
  { id: "fields/32", key: "psychology", crossrefTerm: "psychology" },
  { id: "fields/33", key: "socialSciences", crossrefTerm: "social science" },
  { id: "fields/16", key: "chemistry", crossrefTerm: "chemistry" },
  { id: "fields/25", key: "materials", crossrefTerm: "materials science" },
  { id: "fields/23", key: "environmental", crossrefTerm: "environmental science" },
  { id: "fields/28", key: "neuroscience", crossrefTerm: "neuroscience" },
  { id: "fields/19", key: "earth", crossrefTerm: "earth science" },
];

const ARXIV_DOI = /^10\.48550\/arxiv\.(.+)$/i;
const CROSSREF_TYPES: Record<string, string> = {
  "journal-article": "article",
  "proceedings-article": "inproceedings",
  "book-chapter": "incollection",
  book: "book",
  monograph: "book",
  "edited-book": "book",
  dissertation: "phdthesis",
  report: "techreport",
};
const OPENALEX_TYPES: Record<string, string> = {
  article: "article",
  book: "book",
  "book-chapter": "incollection",
  dissertation: "phdthesis",
  report: "techreport",
};

function text(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function first(value: unknown): string {
  return Array.isArray(value) ? text(value[0]) : text(value);
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function authorName(name: string): string {
  const parts = name.trim().split(/\s+/);
  const family = parts.pop() ?? "";
  return parts.length ? `${family}, ${parts.join(" ")}` : family;
}

function httpsUrl(value: unknown): string | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  if (raw.startsWith("https://")) return raw;
  if (raw.startsWith("http://arxiv.org/")) return `https://${raw.slice("http://".length)}`;
  return undefined;
}

/** Strips JATS / XML markup that Crossref embeds in abstract strings. */
export function cleanCrossrefAbstract(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/^\s*abstract\s*:?\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Resolves a downloadable PDF URL for a paper, preferring explicit OA PDF links and arXiv. */
export function resolvePaperPdfUrl(
  paper: Pick<DiscoverPaper, "pdfUrl" | "metadata">,
): string | undefined {
  if (paper.pdfUrl?.startsWith("https://")) return paper.pdfUrl;
  const arxiv = paper.metadata.arxiv.trim();
  if (arxiv) return `https://arxiv.org/pdf/${arxiv}.pdf`;
  return undefined;
}

/** Reconstructs plain text from OpenAlex's `abstract_inverted_index`. */
export function reconstructAbstract(inverted: unknown): string {
  if (!inverted || typeof inverted !== "object") return "";
  const pairs: [number, string][] = [];
  for (const [word, positions] of Object.entries(inverted as Record<string, unknown>)) {
    if (!Array.isArray(positions)) continue;
    for (const position of positions) {
      if (typeof position === "number" && Number.isFinite(position)) {
        pairs.push([position, word]);
      }
    }
  }
  if (!pairs.length) return "";
  pairs.sort((first, second) => first[0] - second[0]);
  return pairs
    .map(([, word]) => word)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseArxivDiscover(
  body: string,
  offset = 0,
  limit = 25,
  venueHint?: string,
): DiscoverResult {
  const feed = new DOMParser().parseFromString(body, "application/xml");
  const child = (parent: Element, name: string) =>
    text(parent.getElementsByTagName(name)[0]?.textContent);
  const totalRaw = Number.parseInt(
    text(feed.getElementsByTagName("opensearch:totalResults")[0]?.textContent),
    10,
  );
  const total = Number.isFinite(totalRaw) ? totalRaw : undefined;
  const papers: DiscoverPaper[] = [...feed.getElementsByTagName("entry")].flatMap((entry) => {
    const title = child(entry, "title");
    const id = /arxiv\.org\/abs\/(.+?)(?:v\d+)?$/i.exec(child(entry, "id"))?.[1] ?? "";
    if (!title || !id) return [];
    const published = child(entry, "published");
    const comment = child(entry, "arxiv:comment") || undefined;
    const journalRef = child(entry, "arxiv:journal_ref");
    const categories = [...entry.getElementsByTagName("category")]
      .map((node) => text(node.getAttribute("term")))
      .filter(Boolean);
    const metadata: PaperMetadata = {
      ...EMPTY_METADATA,
      type: venueHint ? "inproceedings" : "misc",
      title,
      authors: [...entry.getElementsByTagName("author")].map((author) =>
        authorName(child(author, "name")),
      ),
      year: published.slice(0, 4),
      venue: journalRef || venueHint || "",
      doi: child(entry, "arxiv:doi"),
      arxiv: id,
      url: `https://arxiv.org/abs/${id}`,
    };
    return [
      {
        id: `arxiv:${id}`,
        metadata,
        abstract: child(entry, "summary") || undefined,
        comment,
        pdfUrl: `https://arxiv.org/pdf/${id}.pdf`,
        categories: categories.length ? categories : undefined,
        publishedDate: published.slice(0, 10) || undefined,
        source: "arxiv" as const,
      },
    ];
  });
  return {
    papers,
    total,
    hasMore: total !== undefined ? offset + papers.length < total : papers.length >= limit,
  };
}

export function parseCrossrefDiscover(body: string, offset = 0, limit = 25): DiscoverResult {
  const message = record(record(JSON.parse(body)).message);
  const total = typeof message["total-results"] === "number" ? message["total-results"] : undefined;
  const items = Array.isArray(message.items) ? message.items : [];
  const papers: DiscoverPaper[] = items.flatMap((entry) => {
    const data = record(entry);
    const title = first(data.title);
    const doi = text(data.DOI);
    if (!title || !doi) return [];
    const authors = (Array.isArray(data.author) ? data.author : []).flatMap((author) => {
      const a = record(author);
      const family = text(a.family);
      const given = text(a.given);
      const full = family ? [family, given].filter(Boolean).join(", ") : text(a.name);
      return full ? [full] : [];
    });
    const dateParts = ["published", "published-print", "published-online", "issued"]
      .map((field) => record(data[field])["date-parts"] as unknown[][] | undefined)
      .find((parts) => parts?.[0]?.[0])?.[0];
    const year = dateParts?.[0] ? String(dateParts[0]) : "";
    const publishedDate =
      dateParts && dateParts.length >= 2
        ? dateParts
            .slice(0, 3)
            .map((part, idx) => (idx === 0 ? String(part) : String(part).padStart(2, "0")))
            .join("-")
        : year || undefined;
    const links = Array.isArray(data.link) ? data.link : [];
    const pdfLink = links.find((link) => {
      const item = record(link);
      return (
        text(item["content-type"]).toLowerCase().includes("pdf") && Boolean(httpsUrl(item.URL))
      );
    });
    const arxiv = ARXIV_DOI.exec(doi)?.[1] ?? "";
    const pdfUrl =
      (pdfLink ? httpsUrl(record(pdfLink).URL) : undefined) ??
      (arxiv ? `https://arxiv.org/pdf/${arxiv}.pdf` : undefined);
    const abstractRaw = text(data.abstract);
    const abstract = abstractRaw ? cleanCrossrefAbstract(abstractRaw) || undefined : undefined;
    const metadata: PaperMetadata = {
      ...EMPTY_METADATA,
      type: CROSSREF_TYPES[text(data.type)] ?? "misc",
      title,
      authors,
      year,
      venue: first(data["container-title"]),
      volume: text(data.volume),
      number: text(data.issue),
      pages: text(data.page),
      publisher: text(data.publisher),
      doi: arxiv ? "" : doi,
      arxiv,
      url: text(data.URL) || `https://doi.org/${doi}`,
    };
    return [
      {
        id: `cr:${doi}`,
        metadata,
        abstract,
        pdfUrl,
        citedBy:
          typeof data["is-referenced-by-count"] === "number"
            ? data["is-referenced-by-count"]
            : undefined,
        publishedDate,
        source: "crossref" as const,
      },
    ];
  });
  return {
    papers,
    total,
    hasMore: total !== undefined ? offset + papers.length < total : papers.length >= limit,
  };
}

export function parseOpenAlexDiscover(body: string, offset = 0, limit = 25): DiscoverResult {
  const parsed = record(JSON.parse(body));
  const meta = record(parsed.meta);
  const total = typeof meta.count === "number" ? meta.count : undefined;
  const works = Array.isArray(parsed.results) ? parsed.results : [];
  const papers: DiscoverPaper[] = works.flatMap((entry) => {
    const data = record(entry);
    const title = text(data.title) || text(data.display_name);
    const id = text(data.id).replace(/^https?:\/\/openalex\.org\//i, "");
    if (!title || !id) return [];
    const authors = (Array.isArray(data.authorships) ? data.authorships : []).flatMap((item) => {
      const name = text(record(record(item).author).display_name);
      return name ? [authorName(name)] : [];
    });
    const location = record(data.primary_location);
    const bestOa = record(data.best_oa_location);
    const openAccess = record(data.open_access);
    const source = record(location.source);
    const biblio = record(data.biblio);
    const ids = record(data.ids);
    const doi = text(data.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
    const arxiv = ARXIV_DOI.exec(doi)?.[1] ?? "";
    const pages = [text(biblio.first_page), text(biblio.last_page)].filter(Boolean).join("--");
    const year = typeof data.publication_year === "number" ? String(data.publication_year) : "";
    const venueType = text(source.type);
    const type =
      venueType === "conference" ? "inproceedings" : (OPENALEX_TYPES[text(data.type)] ?? "misc");
    const pdfUrl =
      httpsUrl(bestOa.pdf_url) ??
      httpsUrl(location.pdf_url) ??
      (arxiv ? `https://arxiv.org/pdf/${arxiv}.pdf` : undefined) ??
      (text(openAccess.oa_url).toLowerCase().endsWith(".pdf")
        ? httpsUrl(openAccess.oa_url)
        : undefined);
    const primaryTopic = text(record(data.primary_topic).display_name);
    const abstract = reconstructAbstract(data.abstract_inverted_index) || undefined;
    const metadata: PaperMetadata = {
      ...EMPTY_METADATA,
      type,
      title,
      authors,
      year,
      venue: text(source.display_name),
      volume: text(biblio.volume),
      number: text(biblio.issue),
      pages,
      publisher: text(source.host_organization_name),
      doi: arxiv ? "" : doi,
      arxiv,
      url:
        text(location.landing_page_url) ||
        text(ids.doi) ||
        (arxiv ? `https://arxiv.org/abs/${arxiv}` : text(data.id)),
    };
    return [
      {
        id: `oa:${id}`,
        metadata,
        abstract,
        pdfUrl,
        citedBy: typeof data.cited_by_count === "number" ? data.cited_by_count : undefined,
        retracted: data.is_retracted === true,
        categories: primaryTopic ? [primaryTopic] : undefined,
        publishedDate: text(data.publication_date) || undefined,
        source: "openalex" as const,
      },
    ];
  });
  return {
    papers,
    total,
    hasMore: total !== undefined ? offset + papers.length < total : papers.length >= limit,
  };
}

export function parseSemanticScholarDiscover(body: string, offset = 0, limit = 25): DiscoverResult {
  const parsed = record(JSON.parse(body));
  const total = typeof parsed.total === "number" ? parsed.total : undefined;
  const rows = Array.isArray(parsed.data) ? parsed.data : [];
  const papers: DiscoverPaper[] = rows.flatMap((entry) => {
    const data = record(entry);
    const title = text(data.title);
    const paperId = text(data.paperId);
    if (!title || !paperId) return [];
    const authors = (Array.isArray(data.authors) ? data.authors : []).flatMap((author) => {
      const name = text(record(author).name);
      return name ? [authorName(name)] : [];
    });
    const ids = record(data.externalIds);
    const journal = record(data.journal);
    const pubVenue = record(data.publicationVenue);
    const types = Array.isArray(data.publicationTypes)
      ? data.publicationTypes.map((value) => text(value))
      : [];
    const doi = text(ids.DOI);
    const arxiv = text(ids.ArXiv);
    const venue = text(pubVenue.name) || text(data.venue) || text(journal.name);
    const type =
      text(pubVenue.type) === "conference" || types.includes("Conference")
        ? "inproceedings"
        : types.includes("JournalArticle") || text(journal.name)
          ? "article"
          : "misc";
    const oaPdf = httpsUrl(record(data.openAccessPdf).url);
    const pdfUrl = oaPdf ?? (arxiv ? `https://arxiv.org/pdf/${arxiv}.pdf` : undefined);
    const fields = Array.isArray(data.fieldsOfStudy)
      ? data.fieldsOfStudy.map((value) => text(value)).filter(Boolean)
      : [];
    const metadata: PaperMetadata = {
      ...EMPTY_METADATA,
      type,
      title,
      authors,
      year: typeof data.year === "number" ? String(data.year) : "",
      venue,
      volume: text(journal.volume),
      pages: text(journal.pages),
      doi,
      arxiv,
      url: doi
        ? `https://doi.org/${doi}`
        : arxiv
          ? `https://arxiv.org/abs/${arxiv}`
          : `https://www.semanticscholar.org/paper/${paperId}`,
    };
    return [
      {
        id: `s2:${paperId}`,
        metadata,
        abstract: text(data.abstract) || undefined,
        pdfUrl,
        citedBy: typeof data.citationCount === "number" ? data.citationCount : undefined,
        categories: fields.length ? fields : undefined,
        publishedDate: text(data.publicationDate) || undefined,
        source: "semanticscholar" as const,
      },
    ];
  });
  return {
    papers,
    total,
    hasMore: total !== undefined ? offset + papers.length < total : papers.length >= limit,
  };
}

/** Session cache mapping venue search strings to OpenAlex Source IDs (`S...`). */
const sourceIdCache = new Map<string, string[]>();

async function resolveOpenAlexSourceIds(searchTerms: string[]): Promise<string[]> {
  const unique = [...new Set(searchTerms.map((term) => term.trim()).filter(Boolean))];
  const resolved = await Promise.all(
    unique.map(async (term) => {
      const cached = sourceIdCache.get(term);
      if (cached) return cached;
      try {
        const raw = await invoke<string>("library_lookup", {
          source: "openalex-sources",
          query: term,
        });
        const parsed = record(JSON.parse(raw));
        const results = Array.isArray(parsed.results) ? parsed.results : [];
        const ids = results
          .map((item) => text(record(item).id).replace(/^https?:\/\/openalex\.org\//i, ""))
          .filter((id) => /^S\d+$/.test(id))
          .slice(0, 2);
        sourceIdCache.set(term, ids);
        return ids;
      } catch {
        return [];
      }
    }),
  );
  return [...new Set(resolved.flat())];
}

async function runDiscover(payload: {
  source: "arxiv" | "crossref" | "openalex" | "semanticscholar";
  query: string;
  categories?: string[];
  excludeCategories?: string[];
  venues?: string[];
  yearFrom?: number;
  yearTo?: number;
  sort: DiscoverSort;
  openAccessOnly?: boolean;
  offset: number;
  limit: number;
}): Promise<string> {
  return invoke<string>("library_discover", { query: payload });
}

/**
 * Searches arXiv, top conferences by (venue, year), or all disciplines.
 * Uses arXiv + Crossref by default (no API key needed); only routes to OpenAlex or
 * Semantic Scholar when the user has explicitly saved their corresponding API key.
 */
export async function discoverPapers(params: DiscoverParams): Promise<DiscoverResult> {
  const limit = params.limit ?? 25;
  const offset = params.offset ?? 0;
  const trimmedQuery = params.query.trim();
  const hasOpenAlexKey = Boolean(params.keys?.openalex);
  const hasS2Key = Boolean(params.keys?.semanticscholar);

  if (params.tab === "arxiv") {
    const raw = await runDiscover({
      source: "arxiv",
      query: trimmedQuery,
      categories: params.categories,
      excludeCategories: params.excludeCategories ?? [],
      yearFrom: params.yearFrom,
      yearTo: params.yearTo,
      sort: params.sort,
      offset,
      limit,
    });
    return parseArxivDiscover(raw, offset, limit);
  }

  if (params.tab === "disciplines") {
    if (hasOpenAlexKey) {
      try {
        const raw = await runDiscover({
          source: "openalex",
          query: trimmedQuery,
          categories: params.categories,
          venues: params.venues ?? [],
          yearFrom: params.yearFrom,
          yearTo: params.yearTo,
          sort: params.sort,
          openAccessOnly: params.openAccessOnly ?? false,
          offset,
          limit,
        });
        return parseOpenAlexDiscover(raw, offset, limit);
      } catch {
        // Fall through to Crossref if OpenAlex fails.
      }
    }
    const selectedTerms = params.categories
      .map((id) => OPENALEX_FIELDS.find((field) => field.id === id)?.crossrefTerm)
      .filter((term): term is string => Boolean(term));
    const combinedQuery = [trimmedQuery, ...selectedTerms].filter(Boolean).join(" ");
    const raw = await runDiscover({
      source: "crossref",
      query: combinedQuery,
      venues: params.venues ?? [],
      yearFrom: params.yearFrom,
      yearTo: params.yearTo,
      sort: params.sort,
      offset,
      limit,
    });
    const parsed = parseCrossrefDiscover(raw, offset, limit);
    if (params.openAccessOnly) {
      return {
        ...parsed,
        papers: parsed.papers.filter((paper) => Boolean(resolvePaperPdfUrl(paper))),
      };
    }
    return parsed;
  }

  // Top Conferences tab:
  const selectedPresets = (params.venues ?? [])
    .map((id) => ALL_CONFERENCE_PRESETS.find((preset) => preset.id === id))
    .filter((preset): preset is ConferencePreset => Boolean(preset));
  const custom = params.customVenue?.trim() ?? "";

  // 1. If Semantic Scholar key is configured and the user typed a keyword query, use S2 first.
  if (hasS2Key && trimmedQuery && params.sort === "relevance") {
    try {
      const s2Venues = [
        ...selectedPresets.map((preset) => preset.arxivComment),
        ...(custom ? [custom] : []),
      ];
      const raw = await runDiscover({
        source: "semanticscholar",
        query: trimmedQuery,
        venues: s2Venues,
        yearFrom: params.yearFrom,
        yearTo: params.yearTo,
        sort: params.sort,
        openAccessOnly: params.openAccessOnly ?? false,
        offset,
        limit,
      });
      return parseSemanticScholarDiscover(raw, offset, limit);
    } catch {
      // Fall through to OpenAlex (if keyed) or arXiv/Crossref.
    }
  }

  // 2. If OpenAlex key is configured and sorting by citations or browsing custom venues, use OpenAlex.
  if (hasOpenAlexKey && (params.sort === "citations" || custom || params.openAccessOnly)) {
    try {
      const terms = [
        ...selectedPresets.map((preset) => preset.crossrefVenue),
        ...(custom ? [custom] : []),
      ];
      const sourceIds = terms.length ? await resolveOpenAlexSourceIds(terms) : [];
      const venues = sourceIds.length ? sourceIds : ["__conference__"];
      const query =
        !sourceIds.length && terms.length
          ? [trimmedQuery, ...terms].filter(Boolean).join(" ")
          : trimmedQuery;
      const raw = await runDiscover({
        source: "openalex",
        query,
        venues,
        yearFrom: params.yearFrom,
        yearTo: params.yearTo,
        sort: params.sort,
        openAccessOnly: params.openAccessOnly ?? false,
        offset,
        limit,
      });
      return parseOpenAlexDiscover(raw, offset, limit);
    } catch {
      // Fall through to arXiv / Crossref.
    }
  }

  // 3. Default keyless path: arXiv comment-indexed proceedings (`co:ICLR AND co:2025`) for presets,
  //    or Crossref for custom venues / citation-sorted queries.
  if (!custom && selectedPresets.length > 0 && params.sort !== "citations") {
    const venueHint =
      selectedPresets.length === 1
        ? [selectedPresets[0]?.label, params.yearFrom === params.yearTo ? params.yearFrom : ""]
            .filter(Boolean)
            .join(" ")
        : undefined;
    const raw = await runDiscover({
      source: "arxiv",
      query: trimmedQuery,
      venues: selectedPresets.map((preset) => preset.arxivComment),
      yearFrom: params.yearFrom,
      yearTo: params.yearTo,
      sort: params.sort,
      offset,
      limit,
    });
    return parseArxivDiscover(raw, offset, limit, venueHint);
  }

  const crossrefVenues = [
    ...(custom
      ? [custom]
      : ["__conference__", ...selectedPresets.map((preset) => preset.crossrefVenue)]),
  ];
  const raw = await runDiscover({
    source: "crossref",
    query: trimmedQuery,
    venues: crossrefVenues,
    yearFrom: params.yearFrom,
    yearTo: params.yearTo,
    sort: params.sort,
    offset,
    limit,
  });
  return parseCrossrefDiscover(raw, offset, limit);
}
