import { withProjectPdf } from "./actions";
import { normalize } from "./library";

/** Pages read per PDF; enough for papers and theses, bounded for books. */
const PAGE_LIMIT = 400;
const DATABASE = "glossa-fulltext";
/** Object stores of the on-device library cache: PDF texts and embedding vectors. */
export type CacheStore = "texts" | "vectors";
const STORES: CacheStore[] = ["texts", "vectors"];

/** Text as searches compare it: accents stripped, lower case, single spaces, no hyphen breaks. */
export function searchableText(text: string): string {
  return normalize(text)
    .replace(/(\p{L})-\s+(\p{Ll})/gu, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

/** Whether every term occurs in the indexed text. */
export function containsAll(text: string | undefined, terms: readonly string[]): boolean {
  return !!text && terms.length > 0 && terms.every((term) => text.includes(term));
}

/** A short excerpt around the first term, for showing why a paper matched. */
export function snippet(text: string | undefined, terms: readonly string[], radius = 60): string {
  const term = terms[0];
  const at = term && text ? text.indexOf(term) : -1;
  if (!text || !term || at < 0) return "";
  const start = Math.max(0, at - radius);
  const end = Math.min(text.length, at + term.length + radius);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

/** Extracts the searchable text of a project PDF. */
export function extractPdfText(projectPath: string, path: string): Promise<string> {
  return withProjectPdf(projectPath, path, async (pdf) => {
    const pages: string[] = [];
    for (let number = 1; number <= Math.min(PAGE_LIMIT, pdf.numPages); number += 1) {
      const content = await (await pdf.getPage(number)).getTextContent();
      pages.push(
        content.items
          .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""))
          .join(" "),
      );
    }
    return searchableText(pages.join("\n"));
  });
}

function database(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const request = indexedDB.open(DATABASE, 2);
    request.onupgradeneeded = () => {
      for (const store of STORES)
        if (!request.result.objectStoreNames.contains(store))
          request.result.createObjectStore(store);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

/** Runs one request on a cache store; resolves to `undefined` where IndexedDB is missing. */
export function transaction<Result>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<Result>,
  name: CacheStore = "texts",
): Promise<Result | undefined> {
  return database().then(
    (db) =>
      new Promise((resolve) => {
        if (!db) return resolve(undefined);
        const request = run(db.transaction(name, mode).objectStore(name));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(undefined);
      }),
  );
}

const cacheKey = (projectPath: string, path: string) => `${projectPath}\n${path}`;

/**
 * The text of a project PDF, from the on-device cache when it was indexed before. The cache
 * survives restarts; `clearFullTextCache` drops it when PDFs were replaced in place.
 */
export async function pdfFullText(projectPath: string, path: string): Promise<string> {
  const key = cacheKey(projectPath, path);
  const cached = await transaction<unknown>("readonly", (store) => store.get(key));
  if (typeof cached === "string") return cached;
  const text = await extractPdfText(projectPath, path);
  await transaction("readwrite", (store) => store.put(text, key));
  return text;
}

/** Forgets every cached text of one project. */
export async function clearFullTextCache(projectPath: string): Promise<void> {
  if (typeof IDBKeyRange === "undefined") return;
  const prefix = cacheKey(projectPath, "");
  const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
  await transaction("readwrite", (store) => store.delete(range));
}
