import { parseBibliographyRecords } from "@/features/editor/lib/bibliography";
import { EMPTY_METADATA, metadataFields, type PaperMetadata } from "./bibtex";
import { findArxivId } from "./metadata";

/**
 * A reference read from another reference manager's export, as BibTeX fields. `key` is the
 * exporter's citation key when it has a usable one; `attachments` are the PDF paths the
 * export points at, absolute or relative to the export file.
 */
export type ImportedReference = {
  type: string;
  key?: string;
  fields: Record<string, string>;
  attachments: string[];
};

export type ImportFormat = "bibtex" | "ris" | "csl-json" | "medline";

const KEY = /^[\p{L}\p{N}_:.+/-]{1,120}$/u;

/** Tells the formats apart by content; the file extension is only a fallback. */
export function detectImportFormat(text: string, path = ""): ImportFormat | null {
  const body = text.replace(/^\uFEFF/, "").trimStart();
  if (/^[[{]/.test(body)) return "csl-json";
  if (/^TY {2}- /m.test(body)) return "ris";
  if (/^PMID- /m.test(body)) return "medline";
  if (/^@[a-z]+\s*[{(]/im.test(body)) return "bibtex";
  if (/\.bib$/i.test(path)) return "bibtex";
  return null;
}

const BACKSLASH = "\uE000";

/** PDF paths in a BibTeX `file` field: plain, `;`-separated, or JabRef/Zotero `label:path:type`. */
export function attachmentPaths(field: string): string[] {
  return field
    .split(/(?<!\\);/)
    .map((part) => {
      // Zotero escapes `:` and `\` in Windows paths as `\:` and `\\`.
      // A path that already ends in `.pdf` carries no `label:` / `:type` around it. Escaped
      // backslashes are parked on a private-use character while colons are split.
      const pieces = part.replace(/\\\\/g, BACKSLASH).split(/(?<!\\):/);
      const labelled = pieces.length >= 3 && !/\.pdf$/i.test(part.trim());
      const path = labelled ? pieces.slice(1, -1).join(":") : part.replace(/\\\\/g, BACKSLASH);
      return path.replace(/\\:/g, ":").replace(/\\;/g, ";").replaceAll(BACKSLASH, "\\").trim();
    })
    .filter((path) => /\.pdf$/i.test(path))
    .map((path) => path.replace(/^file:\/\/(?=\/|[A-Za-z]:)/i, "").replace(/^\/([A-Za-z]:)/, "$1"));
}

function withExtras(
  metadata: PaperMetadata,
  extras: { keywords?: string[]; abstract?: string; key?: string; attachments?: string[] },
): ImportedReference {
  const fields = metadataFields(metadata);
  const keywords = [...new Set((extras.keywords ?? []).map((tag) => tag.trim()).filter(Boolean))];
  if (keywords.length) fields.keywords = keywords.join(", ");
  if (extras.abstract?.trim()) fields.abstract = extras.abstract.trim();
  return {
    type: metadata.type,
    key: extras.key && KEY.test(extras.key) ? extras.key : undefined,
    fields,
    attachments: extras.attachments ?? [],
  };
}

function bibtex(text: string): ImportedReference[] {
  return parseBibliographyRecords(text).map(({ type, key, fields }) => {
    const { file = "", ...rest } = fields;
    return { type, key, fields: rest, attachments: attachmentPaths(file) };
  });
}

/** Tagged-line records (`TAG  - value`), shared by RIS and MEDLINE. */
function taggedRecords(text: string, end: (tag: string) => boolean, start?: string) {
  const records: [string, string][][] = [];
  let current: [string, string][] = [];
  let last: [string, string] | undefined;
  const flush = () => {
    if (current.length) records.push(current);
    current = [];
    last = undefined;
  };
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const match = /^([A-Z][A-Z0-9]{0,3})\s*-(?: (.*))?$/.exec(line);
    if (match?.[1]) {
      const tag = match[1];
      if (tag === start) flush();
      if (end(tag)) {
        flush();
        continue;
      }
      last = [tag, (match[2] ?? "").trim()];
      current.push(last);
    } else if (last && /^\s+\S/.test(line)) {
      last[1] = `${last[1]} ${line.trim()}`;
    } else if (!line.trim() && start) {
      // MEDLINE separates records with blank lines.
      flush();
    }
  }
  flush();
  return records.map((record) => {
    const values = new Map<string, string[]>();
    for (const [tag, value] of record)
      if (value) values.set(tag, [...(values.get(tag) ?? []), value]);
    return values;
  });
}

const RIS_TYPES: Record<string, string> = {
  JOUR: "article",
  JFULL: "article",
  EJOUR: "article",
  MGZN: "article",
  CONF: "inproceedings",
  CPAPER: "inproceedings",
  BOOK: "book",
  EBOOK: "book",
  EDBOOK: "book",
  CHAP: "incollection",
  ECHAP: "incollection",
  THES: "phdthesis",
  RPRT: "techreport",
};

function ris(text: string): ImportedReference[] {
  return taggedRecords(text, (tag) => tag === "ER").flatMap((values) => {
    const first = (...tags: string[]) =>
      tags.map((tag) => values.get(tag)?.[0]).find(Boolean) ?? "";
    const all = (...tags: string[]) => tags.flatMap((tag) => values.get(tag) ?? []);
    const title = first("TI", "T1", "CT");
    if (!title) return [];
    const type = RIS_TYPES[first("TY")] ?? "misc";
    const start = first("SP");
    const end = first("EP");
    const url = first("UR");
    const doi = first("DO").replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
    const metadata: PaperMetadata = {
      ...EMPTY_METADATA,
      type,
      title,
      authors: all("AU", "A1"),
      year: /\d{4}/.exec(first("PY", "Y1", "DA"))?.[0] ?? "",
      venue:
        type === "incollection" || type === "inproceedings"
          ? first("T2", "BT", "J2")
          : first("JO", "JF", "T2", "JA", "J2"),
      volume: first("VL"),
      number: first("IS"),
      pages: start && end && start !== end ? `${start}--${end}` : start,
      publisher: first("PB"),
      doi,
      arxiv: findArxivId(url),
      url,
    };
    return withExtras(metadata, {
      key: first("ID"),
      keywords: all("KW"),
      abstract: first("AB", "N2"),
      attachments: all("L1", "L4").flatMap(attachmentPaths),
    });
  });
}

function medline(text: string): ImportedReference[] {
  return taggedRecords(text, () => false, "PMID").flatMap((values) => {
    const first = (tag: string) => values.get(tag)?.[0] ?? "";
    const title = first("TI").replace(/\.$/, "");
    if (!title) return [];
    const doi = [...(values.get("LID") ?? []), ...(values.get("AID") ?? [])]
      .find((id) => /\[doi\]$/.test(id))
      ?.replace(/\s*\[doi\]$/, "");
    const pmid = first("PMID");
    const metadata: PaperMetadata = {
      ...EMPTY_METADATA,
      type: "article",
      title,
      authors: values.get("FAU") ?? values.get("AU") ?? [],
      year: /\d{4}/.exec(first("DP"))?.[0] ?? "",
      venue: first("JT") || first("TA"),
      volume: first("VI"),
      number: first("IP"),
      pages: first("PG").replace(/-/g, "--"),
      doi: doi ?? "",
      url: pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : "",
    };
    return withExtras(metadata, { keywords: values.get("OT") ?? [], abstract: first("AB") });
  });
}

const CSL_TYPES: Record<string, string> = {
  "article-journal": "article",
  "article-magazine": "article",
  "paper-conference": "inproceedings",
  book: "book",
  chapter: "incollection",
  thesis: "phdthesis",
  report: "techreport",
};

function cslName(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const { family, given, literal } = value as Record<string, unknown>;
  if (typeof family === "string" && family.trim())
    return typeof given === "string" && given.trim()
      ? `${family.trim()}, ${given.trim()}`
      : family.trim();
  return typeof literal === "string" ? literal.trim() : "";
}

function cslText(value: unknown): string {
  if (Array.isArray(value)) return cslText(value[0]);
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function cslJson(text: string): ImportedReference[] {
  const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, ""));
  const items = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as { items?: unknown }).items)
      ? (parsed as { items: unknown[] }).items
      : [parsed];
  return items.flatMap((value) => cslItemToReference(value) ?? []);
}

/** One CSL JSON item as a reference; items without a title are skipped. */
export function cslItemToReference(value: unknown): ImportedReference | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  const title = cslText(item.title);
  if (!title) return null;
  const issued = (item.issued as { "date-parts"?: unknown[][]; raw?: unknown } | undefined) ?? {};
  const year =
    cslText(issued["date-parts"]?.[0]?.[0]) || (/\d{4}/.exec(cslText(issued.raw))?.[0] ?? "");
  const url = cslText(item.URL);
  const metadata: PaperMetadata = {
    ...EMPTY_METADATA,
    type: CSL_TYPES[cslText(item.type)] ?? "misc",
    title,
    authors: (Array.isArray(item.author) ? item.author : []).map(cslName).filter(Boolean),
    year,
    venue: cslText(item["container-title"]),
    volume: cslText(item.volume),
    number: cslText(item.issue),
    pages: cslText(item.page).replace(/\s*[-–—]+\s*/g, "--"),
    publisher: cslText(item.publisher),
    doi: cslText(item.DOI),
    arxiv: findArxivId(url),
    url,
  };
  return withExtras(metadata, {
    key: cslText(item["citation-key"]) || cslText(item.id),
    keywords: cslText(item.keyword).split(/[,;]/),
    abstract: cslText(item.abstract),
  });
}

/** Reads a reference manager export; unknown or malformed files yield an error code. */
export function parseImport(text: string, path = ""): ImportedReference[] {
  const format = detectImportFormat(text, path);
  if (!format) throw new Error("LIBRARY_INVALID_IMPORT");
  try {
    if (format === "bibtex") return bibtex(text);
    if (format === "ris") return ris(text);
    if (format === "medline") return medline(text);
    return cslJson(text);
  } catch {
    throw new Error("LIBRARY_INVALID_IMPORT");
  }
}
