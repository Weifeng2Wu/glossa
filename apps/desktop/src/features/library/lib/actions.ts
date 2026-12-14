import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { parseBibliographyRecords } from "@/features/editor/lib/bibliography";
import { PDF_DOCUMENT_OPTIONS } from "@/features/editor/lib/pdf-options";
import { join } from "@/lib/path";
import {
  type BibEntry,
  citationKey,
  EMPTY_METADATA,
  metadataFields,
  type PaperMetadata,
  removeBibEntry,
  serializeBibEntry,
  setBibFields,
  upsertBibEntry,
} from "./bibtex";
import type { ImportedReference } from "./import-formats";
import { bibliographyTarget, type LibraryItem } from "./library";
import {
  findArxivId,
  findDoi,
  guessTitle,
  type Identifier,
  type LookupSource,
  parseLookupResponse,
  pdfFilenameHints,
  titleSimilarity,
} from "./metadata";

/** File access for the open project; paths are project-relative. */
export type ProjectFiles = {
  projectPath: string;
  readFile: (path: string) => Promise<string | null>;
  writeFile: (path: string, content: string) => Promise<void>;
};

/** What duplicate detection needs to know about a reference already in the library. */
export type KnownReference = Pick<LibraryItem, "key" | "doi" | "arxiv"> &
  Partial<Pick<LibraryItem, "file" | "source" | "title" | "year">>;

const TITLE_MATCH = 0.8;

async function lookup(source: LookupSource, query: string): Promise<PaperMetadata[]> {
  try {
    return parseLookupResponse(source, await invoke<string>("library_lookup", { source, query }));
  } catch (error) {
    if (String(error).includes("LIBRARY_NOT_FOUND")) return [];
    throw error;
  }
}

/** Title searches ask every service at once; one being down or rate limited is fine. */
const TITLE_SOURCES: LookupSource[] = [
  "crossref-title",
  "arxiv-title",
  "openalex-title",
  "semanticscholar-title",
];

function dedupe(candidates: PaperMetadata[]): PaperMetadata[] {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const id = (
      candidate.doi ||
      candidate.arxiv ||
      `${candidate.title}|${candidate.year}`
    ).toLowerCase();
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** Looks an identifier up online; title searches return candidates, best match first. */
export async function lookupIdentifier(identifier: Identifier): Promise<PaperMetadata[]> {
  if (identifier.kind === "doi") {
    const found = await lookup("crossref-doi", identifier.value);
    // DOIs registered outside Crossref (DataCite, mEDRA, …) are still in OpenAlex.
    return found.length ? found : lookup("openalex-doi", identifier.value);
  }
  if (identifier.kind === "arxiv") return lookup("arxiv-id", identifier.value);
  if (identifier.kind === "pmid") return lookup("pubmed-id", identifier.value);
  if (identifier.kind === "bibtex") return [];
  const found = await Promise.allSettled(
    TITLE_SOURCES.map((source) => lookup(source, identifier.value)),
  );
  const candidates = found.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
  const failure = found.find((result) => result.status === "rejected");
  if (!candidates.length && failure?.status === "rejected") throw failure.reason;
  const score = (candidate: PaperMetadata) => titleSimilarity(candidate.title, identifier.value);
  // Crossref lists first, so ties keep its richer record.
  return dedupe(candidates).sort((first, second) => score(second) - score(first));
}

export type PdfHints = { title: string; doi: string; arxiv: string };

/** Opens a project PDF with pdf.js, runs `read` on it, and always releases it. */
export async function withProjectPdf<Result>(
  projectPath: string,
  path: string,
  read: (pdf: PDFDocumentProxy) => Promise<Result>,
): Promise<Result> {
  const { pdfjs } = await import("react-pdf");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  const task = pdfjs.getDocument({
    ...PDF_DOCUMENT_OPTIONS,
    url: convertFileSrc(await join(projectPath, path), "asset"),
    isEvalSupported: false,
  });
  try {
    return await read(await task.promise);
  } finally {
    await task.destroy();
  }
}

/** Reads identifiers and a likely title from the first pages of a project PDF. */
export async function readPdfHints(projectPath: string, path: string): Promise<PdfHints> {
  const filename = pdfFilenameHints(path);
  return withProjectPdf(projectPath, path, async (pdf) => {
    const pages = [];
    for (let number = 1; number <= Math.min(2, pdf.numPages); number += 1) {
      const content = await (await pdf.getPage(number)).getTextContent();
      pages.push(
        content.items.flatMap((item) =>
          "str" in item ? [{ text: item.str, height: item.height }] : [],
        ),
      );
    }
    const text = pages
      .flat()
      .map((item) => item.text)
      .join(" ");
    const info = (await pdf.getMetadata().catch(() => ({ info: {} }))).info as { Title?: unknown };
    const embedded = typeof info.Title === "string" ? info.Title.trim() : "";
    return {
      title: guessTitle(pages[0] ?? []) || embedded || filename.title,
      doi: findDoi(text) || filename.doi,
      arxiv: findArxivId(text) || filename.arxiv,
    };
  });
}

/**
 * Resolves a PDF's metadata online. Identifiers printed in the PDF are trusted; a title
 * search is accepted only when the best candidate closely matches the PDF's title.
 */
export async function identifyPdf(hints: PdfHints): Promise<PaperMetadata | null> {
  if (hints.doi) {
    const [match] = await lookupIdentifier({ kind: "doi", value: hints.doi });
    if (match) return match;
  }
  if (hints.arxiv) {
    const [match] = await lookupIdentifier({ kind: "arxiv", value: hints.arxiv });
    if (match) return match;
  }
  if (!hints.title) return null;
  const [best] = await lookupIdentifier({ kind: "title", value: hints.title });
  return best && titleSimilarity(best.title, hints.title) >= TITLE_MATCH ? best : null;
}

/** Reads a reference manager export the user picked anywhere on disk. */
export function readImportFile(sourcePath: string): Promise<string> {
  return invoke<string>("library_read_import", { sourcePath });
}

/** Copies a PDF from anywhere on disk into the project's `papers/` folder. */
export async function importPdf(projectPath: string, sourcePath: string): Promise<string> {
  const imported = await invoke<{ relativePath: string }>("library_import_pdf", {
    sourcePath,
    expectedProject: projectPath,
  });
  return imported.relativePath;
}

/** Downloads an open-access PDF over HTTPS directly into the project's `papers/` folder. */
export async function downloadPdf(
  projectPath: string,
  url: string,
  filenameHint: string,
): Promise<string> {
  const imported = await invoke<{ relativePath: string }>("library_download_pdf", {
    url,
    filenameHint,
    expectedProject: projectPath,
  });
  return imported.relativePath;
}

/** A project file's content, or `undefined` when it does not exist; other errors propagate. */
export async function readIfExists(files: ProjectFiles, path: string): Promise<string | undefined> {
  try {
    return (await files.readFile(path)) ?? undefined;
  } catch (error) {
    if (error instanceof Error && error.message === `FILE_NOT_FOUND:${path}`) return undefined;
    throw error;
  }
}

async function readBibliography(files: ProjectFiles, path: string) {
  return (await readIfExists(files, path)) ?? "";
}

/**
 * Adds a reference to the project bibliography and returns its citation key. A paper whose
 * DOI or arXiv id is already in the library is not duplicated; a new PDF is linked to it.
 */
export async function addReference(
  files: ProjectFiles,
  items: readonly KnownReference[],
  bibliographies: Iterable<string>,
  entry:
    | { metadata: PaperMetadata; file?: string; tags?: string[] }
    | { bibtex: string; file?: string; tags?: string[] },
): Promise<string> {
  const parsed = "bibtex" in entry ? parseBibliographyRecords(entry.bibtex)[0] : undefined;
  if ("bibtex" in entry && !parsed) throw new Error("LIBRARY_INVALID_BIBTEX");
  const metadata = "metadata" in entry ? entry.metadata : EMPTY_METADATA;
  const doi = (parsed?.fields.doi ?? metadata.doi).toLowerCase();
  const arxiv = (parsed?.fields.eprint ?? metadata.arxiv).toLowerCase();
  const existing = items.find(
    (item) =>
      (doi && item.doi.toLowerCase() === doi) || (arxiv && item.arxiv.toLowerCase() === arxiv),
  );
  if (existing) {
    if (entry.file && !existing.file && existing.source)
      await updateReference(
        files,
        { key: existing.key, source: existing.source },
        { file: entry.file },
      );
    return existing.key;
  }
  const keys = new Set(items.map((item) => item.key));
  const record: BibEntry = parsed
    ? {
        type: parsed.type,
        key: keys.has(parsed.key)
          ? citationKey({ ...metadata, title: parsed.key }, keys)
          : parsed.key,
        fields: parsed.fields,
      }
    : { type: metadata.type, key: citationKey(metadata, keys), fields: metadataFields(metadata) };
  if (entry.file) record.fields = { ...record.fields, file: entry.file };
  if (entry.tags?.length) {
    const existingTags = (record.fields.keywords ?? "")
      .split(/[,;]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    const merged = [
      ...new Set([...existingTags, ...entry.tags.map((tag) => tag.trim()).filter(Boolean)]),
    ];
    if (merged.length) record.fields = { ...record.fields, keywords: merged.join(", ") };
  }
  const target = bibliographyTarget(bibliographies);
  await files.writeFile(target, upsertBibEntry(await readBibliography(files, target), record));
  return record.key;
}

/** Rewrites fields of an existing entry in its own `.bib` file; empty values remove fields. */
export async function updateReference(
  files: ProjectFiles,
  item: Pick<LibraryItem, "key" | "source">,
  fields: Record<string, string>,
): Promise<void> {
  const content = await readBibliography(files, item.source);
  await files.writeFile(item.source, setBibFields(content, item.key, fields));
}

/** Removes the entry from its `.bib` file. The linked PDF and its notes are kept. */
export async function removeReference(
  files: ProjectFiles,
  item: Pick<LibraryItem, "key" | "source">,
): Promise<void> {
  const content = await readBibliography(files, item.source);
  await files.writeFile(item.source, removeBibEntry(content, item.key));
}

const plainTitle = (title: string) =>
  title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[{}\\]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The identities a reference is known by, for duplicate detection. */
export function identities(reference: {
  doi?: string;
  arxiv?: string;
  title?: string;
  year?: string;
}) {
  const ids = [];
  if (reference.doi?.trim()) ids.push(`doi:${reference.doi.trim().toLowerCase()}`);
  if (reference.arxiv?.trim()) ids.push(`arxiv:${reference.arxiv.trim().toLowerCase()}`);
  const title = plainTitle(reference.title ?? "");
  if (title.length >= 12) ids.push(`title:${title}|${reference.year?.trim() ?? ""}`);
  return ids;
}

/**
 * Splits an import into references the library lacks and the number already present, by
 * DOI, arXiv id or title and year. Duplicates inside the import itself are dropped too.
 */
export function planImport(
  items: readonly KnownReference[],
  references: readonly ImportedReference[],
): { fresh: ImportedReference[]; duplicates: number } {
  const known = new Set(items.flatMap(identities));
  const fresh: ImportedReference[] = [];
  for (const reference of references) {
    const { doi, eprint, title, year } = reference.fields;
    const ids = identities({ doi, arxiv: eprint, title, year });
    if (ids.some((id) => known.has(id))) continue;
    for (const id of ids) known.add(id);
    fresh.push(reference);
  }
  return { fresh, duplicates: references.length - fresh.length };
}

/**
 * Appends imported references to the project bibliography in one write and returns their
 * citation keys. Keys that clash with the library are regenerated.
 */
export async function appendReferences(
  files: ProjectFiles,
  items: readonly KnownReference[],
  bibliographies: Iterable<string>,
  references: readonly (ImportedReference & { file?: string })[],
): Promise<string[]> {
  if (!references.length) return [];
  const keys = new Set(items.map((item) => item.key));
  const added: string[] = [];
  const entries = references.map((reference) => {
    const { fields } = reference;
    const key =
      reference.key && !keys.has(reference.key)
        ? reference.key
        : citationKey(
            {
              ...EMPTY_METADATA,
              title: fields.title ?? "",
              year: fields.year ?? "",
              authors: (fields.author ?? fields.editor ?? "").split(/\s+and\s+/i),
            },
            keys,
          );
    keys.add(key);
    added.push(key);
    const record: BibEntry = {
      type: reference.type,
      key,
      fields: reference.file ? { ...fields, file: reference.file } : fields,
    };
    return serializeBibEntry(record);
  });
  const target = bibliographyTarget(bibliographies);
  const body = (await readBibliography(files, target)).trimEnd();
  await files.writeFile(target, `${body}${body ? "\n\n" : ""}${entries.join("\n\n")}\n`);
  return added;
}

/** The absolute path of an export's attachment; relative paths are beside the export. */
export function attachmentPath(exportPath: string, attachment: string): string {
  if (/^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(attachment)) return attachment;
  const separator = exportPath.includes("\\") ? "\\" : "/";
  const directory = exportPath.replace(/[\\/][^\\/]*$/, "");
  return `${directory}${separator}${attachment.replace(/[\\/]/g, separator)}`;
}

/** Fields the reader owns; replacing bibliographic data never touches them. */
export const LOCAL_FIELDS = ["readstatus", "keywords", "groups", "file", "abstract", "zoterokey"];

/**
 * Replaces an entry's bibliographic data (type and fields) with `metadata`, keeping its key,
 * its arXiv id and the reader's own fields: status, tags, collections, PDF and abstract.
 */
export async function replaceMetadata(
  files: ProjectFiles,
  item: Pick<LibraryItem, "key" | "source" | "arxiv">,
  metadata: PaperMetadata,
): Promise<void> {
  const content = await readBibliography(files, item.source);
  const existing = parseBibliographyRecords(content).find((entry) => entry.key === item.key);
  if (!existing) throw new Error("LIBRARY_ENTRY_MISSING");
  const kept = Object.fromEntries(
    LOCAL_FIELDS.flatMap((field) =>
      existing.fields[field] ? [[field, existing.fields[field]]] : [],
    ),
  );
  const fields = {
    ...metadataFields({ ...metadata, arxiv: metadata.arxiv || item.arxiv }),
    ...kept,
  };
  await files.writeFile(
    item.source,
    upsertBibEntry(content, { type: metadata.type, key: item.key, fields }),
  );
}
