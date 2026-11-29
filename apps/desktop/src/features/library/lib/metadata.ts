import { EMPTY_METADATA, type PaperMetadata } from "./bibtex";

export type LookupSource =
  | "crossref-doi"
  | "crossref-title"
  | "arxiv-id"
  | "arxiv-title"
  | "arxiv-recent"
  | "openalex-doi"
  | "openalex-dois"
  | "openalex-title"
  | "openalex-recent"
  | "openalex-references"
  | "openalex-citations"
  | "semanticscholar-title"
  | "semanticscholar-paper"
  | "semanticscholar-citations"
  | "pubmed-id";

const DOI = /\b10\.\d{4,9}\/[^\s"<>{}|\\^`]+/i;
const ARXIV_NEW = /\d{4}\.\d{4,5}/;
const ARXIV_OLD = /[a-z-]+(?:\.[A-Z]{2})?\/\d{7}/;
const ARXIV_LABELLED = new RegExp(
  `(?:arxiv\\s*:\\s*|arxiv\\.org/(?:abs|pdf)/)(${ARXIV_NEW.source}|${ARXIV_OLD.source})`,
  "i",
);
const ARXIV_DOI = /^10\.48550\/arxiv\.(.+)$/i;
const PMID = /(?:\bpmid\s*:?\s*|pubmed\.ncbi\.nlm\.nih\.gov\/)(\d{1,10})\b/i;

export function findDoi(text: string): string {
  const match = DOI.exec(text)?.[0] ?? "";
  return match.replace(/[.,;:)\]'"]+$/, "");
}

export function findArxivId(text: string): string {
  return ARXIV_LABELLED.exec(text)?.[1] ?? "";
}

export type Identifier =
  | { kind: "doi" | "arxiv" | "pmid" | "title"; value: string }
  | { kind: "bibtex"; value: string };

/** Classifies what a user pasted: a BibTeX entry, a DOI, an arXiv id, or a title. */
export function parseIdentifier(input: string): Identifier | null {
  const text = input.trim();
  if (!text) return null;
  if (/^@[a-z]+\s*[{(]/i.test(text)) return { kind: "bibtex", value: text };
  const doi = findDoi(text);
  const arxivDoi = ARXIV_DOI.exec(doi)?.[1];
  if (arxivDoi) return { kind: "arxiv", value: arxivDoi };
  const bare = new RegExp(`^(${ARXIV_NEW.source}|${ARXIV_OLD.source})(?:v\\d+)?$`, "i").exec(text);
  const arxiv = findArxivId(text) || bare?.[1];
  if (arxiv) return { kind: "arxiv", value: arxiv };
  if (doi) return { kind: "doi", value: doi };
  const pmid = PMID.exec(text)?.[1];
  if (pmid) return { kind: "pmid", value: pmid };
  return { kind: "title", value: text.replace(/\s+/g, " ") };
}

export function pdfFilenameHints(path: string) {
  const name = (path.replace(/\\/g, "/").split("/").at(-1) ?? "").replace(/\.pdf$/i, "");
  const identifier = parseIdentifier(name.replace(/_/g, " "));
  return {
    title: identifier?.kind === "title" ? identifier.value : "",
    doi: identifier?.kind === "doi" ? identifier.value : "",
    arxiv: identifier?.kind === "arxiv" ? identifier.value : "",
  };
}

function text(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function first(value: unknown): string {
  return Array.isArray(value) ? text(value[0]) : text(value);
}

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

function crossrefWork(work: unknown): PaperMetadata | null {
  if (!work || typeof work !== "object") return null;
  const data = work as Record<string, unknown>;
  const title = first(data.title);
  if (!title) return null;
  const authors = (Array.isArray(data.author) ? data.author : []).flatMap((author) => {
    const { family, given, name } = (author ?? {}) as Record<string, unknown>;
    const full = text(family) ? [text(family), text(given)].filter(Boolean).join(", ") : text(name);
    return full ? [full] : [];
  });
  const date = ["published", "published-print", "published-online", "issued"]
    .map((field) => (data[field] as { "date-parts"?: unknown[][] } | undefined)?.["date-parts"])
    .find((parts) => parts?.[0]?.[0]);
  return {
    ...EMPTY_METADATA,
    type: CROSSREF_TYPES[text(data.type)] ?? "misc",
    title,
    authors,
    year: String(date?.[0]?.[0] ?? ""),
    venue: first(data["container-title"]),
    volume: text(data.volume),
    number: text(data.issue),
    pages: text(data.page),
    publisher: text(data.publisher),
    doi: text(data.DOI),
    url: text(data.URL),
  };
}

function parseCrossref(body: string): PaperMetadata[] {
  const message = (JSON.parse(body) as { message?: unknown }).message as
    | Record<string, unknown>
    | undefined;
  const works = Array.isArray(message?.items) ? message.items : [message];
  return works.flatMap((work) => crossrefWork(work) ?? []);
}

function authorName(name: string): string {
  const parts = name.trim().split(/\s+/);
  const family = parts.pop() ?? "";
  return parts.length ? `${family}, ${parts.join(" ")}` : family;
}

function parseArxiv(body: string): PaperMetadata[] {
  const feed = new DOMParser().parseFromString(body, "application/xml");
  const child = (parent: Element, name: string) =>
    text(parent.getElementsByTagName(name)[0]?.textContent);
  return [...feed.getElementsByTagName("entry")].flatMap((entry) => {
    const title = child(entry, "title");
    const id = /arxiv\.org\/abs\/(.+?)(?:v\d+)?$/i.exec(child(entry, "id"))?.[1] ?? "";
    if (!title || !id) return [];
    return {
      ...EMPTY_METADATA,
      type: "misc",
      title,
      authors: [...entry.getElementsByTagName("author")].map((author) =>
        authorName(child(author, "name")),
      ),
      year: child(entry, "published").slice(0, 4),
      venue: child(entry, "arxiv:journal_ref"),
      doi: child(entry, "arxiv:doi"),
      arxiv: id,
      url: `https://arxiv.org/abs/${id}`,
    };
  });
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

/** The arXiv id inside an arXiv DOI (`10.48550/arXiv.1706.03762`), if it is one. */
function arxivFromDoi(doi: string) {
  return ARXIV_DOI.exec(doi)?.[1] ?? "";
}

const OPENALEX_TYPES: Record<string, string> = {
  article: "article",
  book: "book",
  "book-chapter": "incollection",
  dissertation: "phdthesis",
  report: "techreport",
};

/** A work as OpenAlex describes it: its metadata plus the fields tracking needs. */
export type OpenAlexWork = {
  /** OpenAlex id such as `W2741809807`. */
  id: string;
  metadata: PaperMetadata;
  citedBy: number;
  retracted: boolean;
};

function openAlexWork(value: unknown): OpenAlexWork | null {
  const data = record(value);
  const title = text(data.title) || text(data.display_name);
  const id = /W\d+$/.exec(text(data.id))?.[0];
  if (!title || !id) return null;
  const doi = text(data.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
  const biblio = record(data.biblio);
  const source = record(record(data.primary_location).source);
  const pages = [text(biblio.first_page), text(biblio.last_page)].filter(Boolean);
  const arxiv = arxivFromDoi(doi);
  const kind = text(data.type);
  return {
    id,
    citedBy: typeof data.cited_by_count === "number" ? data.cited_by_count : 0,
    retracted: data.is_retracted === true,
    metadata: {
      ...EMPTY_METADATA,
      type:
        OPENALEX_TYPES[kind] ??
        (/conference|proceedings/i.test(text(source.type)) ? "inproceedings" : "misc"),
      title,
      authors: (Array.isArray(data.authorships) ? data.authorships : []).flatMap((authorship) => {
        const name = text(record(record(authorship).author).display_name);
        return name ? [authorName(name)] : [];
      }),
      year: typeof data.publication_year === "number" ? String(data.publication_year) : "",
      venue: arxiv ? "" : text(source.display_name),
      volume: text(biblio.volume),
      number: text(biblio.issue),
      pages: pages[0] === pages[1] ? (pages[0] ?? "") : pages.join("--"),
      doi: arxiv ? "" : doi,
      arxiv,
      url: arxiv ? `https://arxiv.org/abs/${arxiv}` : doi ? `https://doi.org/${doi}` : "",
    },
  };
}

/** Parses an OpenAlex `works` response (a list or a single work). */
export function parseOpenAlexWorks(body: string): OpenAlexWork[] {
  try {
    const data = record(JSON.parse(body));
    const works = Array.isArray(data.results) ? data.results : [data];
    return works.flatMap((work) => openAlexWork(work) ?? []);
  } catch {
    return [];
  }
}

function semanticScholarPaper(paper: unknown): PaperMetadata | null {
  const item = record(paper);
  const title = text(item.title);
  if (!title) return null;
  const ids = record(item.externalIds);
  const journal = record(item.journal);
  const types = Array.isArray(item.publicationTypes) ? item.publicationTypes.map(text) : [];
  const arxiv = text(ids.ArXiv);
  const doi = text(ids.DOI);
  return {
    ...EMPTY_METADATA,
    type: types.includes("JournalArticle")
      ? "article"
      : types.includes("Conference")
        ? "inproceedings"
        : "misc",
    title,
    authors: (Array.isArray(item.authors) ? item.authors : []).flatMap((author) => {
      const name = text(record(author).name);
      return name ? [authorName(name)] : [];
    }),
    year: typeof item.year === "number" ? String(item.year) : "",
    venue: text(journal.name) || text(item.venue),
    volume: text(journal.volume),
    pages: text(journal.pages),
    doi: arxivFromDoi(doi) ? "" : doi,
    arxiv,
    url: doi ? `https://doi.org/${doi}` : arxiv ? `https://arxiv.org/abs/${arxiv}` : "",
  };
}

function parseSemanticScholar(body: string): PaperMetadata[] {
  const data = record(JSON.parse(body));
  const papers = Array.isArray(data.data) ? data.data : [data];
  return papers.flatMap((paper) => semanticScholarPaper(paper) ?? []);
}

/**
 * The published version of a preprint, when Semantic Scholar links one: a DOI that is not
 * arXiv's and a venue that is not a preprint server.
 */
export function publishedVersionOf(body: string): PaperMetadata | null {
  try {
    const paper = semanticScholarPaper(JSON.parse(body));
    if (!paper?.doi || !paper.venue || /arxiv|biorxiv|medrxiv|ssrn|preprint/i.test(paper.venue))
      return null;
    return paper;
  } catch {
    return null;
  }
}

/** A paper citing another, with the sentences in which it does. */
export type CitationContext = { metadata: PaperMetadata; contexts: string[]; intents: string[] };

export function parseCitationContexts(body: string): CitationContext[] {
  try {
    const data = record(JSON.parse(body));
    return (Array.isArray(data.data) ? data.data : []).flatMap((value) => {
      const entry = record(value);
      const metadata = semanticScholarPaper(entry.citingPaper);
      if (!metadata) return [];
      const list = (field: unknown) =>
        Array.isArray(field) ? field.map(text).filter(Boolean) : [];
      return { metadata, contexts: list(entry.contexts), intents: list(entry.intents) };
    });
  } catch {
    return [];
  }
}

function parsePubmed(body: string): PaperMetadata[] {
  const result = record(record(JSON.parse(body)).result);
  const uids = Array.isArray(result.uids) ? result.uids.map(text) : [];
  return uids.flatMap((uid) => {
    const item = record(result[uid]);
    const title = text(item.title).replace(/\.$/, "");
    if (!title) return [];
    const doi =
      (Array.isArray(item.articleids) ? item.articleids : [])
        .map(record)
        .find((id) => text(id.idtype) === "doi")?.value ?? "";
    return {
      ...EMPTY_METADATA,
      type: "article",
      title,
      // MEDLINE names are "Family Initials".
      authors: (Array.isArray(item.authors) ? item.authors : []).flatMap((author) => {
        const name = text(record(author).name);
        const [, family, initials] = /^(.+?)\s+([A-Z]{1,4})$/.exec(name) ?? [];
        return family && initials
          ? [`${family}, ${initials.split("").join(". ")}.`]
          : name
            ? [name]
            : [];
      }),
      year: /\d{4}/.exec(text(item.pubdate))?.[0] ?? "",
      venue: text(item.fulljournalname) || text(item.source),
      volume: text(item.volume),
      number: text(item.issue),
      pages: text(item.pages),
      doi: text(doi),
      url: `https://pubmed.ncbi.nlm.nih.gov/${uid}/`,
    };
  });
}

/** Parses a raw metadata response; malformed bodies yield no candidates. */
export function parseLookupResponse(source: LookupSource, body: string): PaperMetadata[] {
  try {
    if (source.startsWith("crossref")) return parseCrossref(body);
    if (source.startsWith("openalex")) return parseOpenAlexWorks(body).map((work) => work.metadata);
    if (source.startsWith("semanticscholar")) return parseSemanticScholar(body);
    if (source.startsWith("pubmed")) return parsePubmed(body);
    return parseArxiv(body);
  } catch {
    return [];
  }
}

function words(title: string) {
  return new Set(
    title
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean),
  );
}

/** Word-level Jaccard similarity of two titles, from 0 to 1. */
export function titleSimilarity(first: string, second: string): number {
  const left = words(first);
  const right = words(second);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / (left.size + right.size - shared);
}

export type PdfTextItem = { text: string; height: number };

/** Guesses the title as the largest-type run of text on the first page. */
export function guessTitle(items: readonly PdfTextItem[]): string {
  const runs: { height: number; text: string }[] = [];
  for (const item of items) {
    const value = item.text.replace(/\s+/g, " ").trim();
    if (!value) continue;
    const last = runs.at(-1);
    if (last && Math.abs(last.height - item.height) < 0.5) last.text += ` ${value}`;
    else runs.push({ height: item.height, text: value });
  }
  const candidates = runs.filter(
    (run) =>
      run.text.length >= 12 &&
      run.text.length <= 300 &&
      /\p{L}{3}/u.test(run.text) &&
      // The arXiv margin stamp is often the largest type on the page.
      !/^arxiv:/i.test(run.text),
  );
  const largest = Math.max(0, ...candidates.map((run) => run.height));
  return candidates.find((run) => run.height === largest)?.text ?? "";
}
