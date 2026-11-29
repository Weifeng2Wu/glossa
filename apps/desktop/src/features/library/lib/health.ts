import type { BibliographyRecord } from "@/features/editor/lib/bibliography";
import { identities } from "./actions";
import type { LibraryItem } from "./library";

/** Fields each entry type needs; alternatives are separated by `|` (BibTeX or biblatex). */
const REQUIRED: Record<string, string[]> = {
  article: ["author", "title", "journal|journaltitle", "year|date"],
  inproceedings: ["author", "title", "booktitle", "year|date"],
  conference: ["author", "title", "booktitle", "year|date"],
  book: ["author|editor", "title", "publisher", "year|date"],
  incollection: ["author", "title", "booktitle", "publisher", "year|date"],
  inbook: ["author|editor", "title", "publisher", "year|date"],
  phdthesis: ["author", "title", "school|institution", "year|date"],
  mastersthesis: ["author", "title", "school|institution", "year|date"],
  techreport: ["author", "title", "institution", "year|date"],
  misc: ["title", "year|date"],
};

export function missingFields(record: Pick<BibliographyRecord, "type" | "fields">): string[] {
  const required = REQUIRED[record.type.toLowerCase()] ?? ["title"];
  return required.filter(
    (alternatives) => !alternatives.split("|").some((field) => record.fields[field]?.trim()),
  );
}

export type HealthReport = {
  /** Entries no manuscript cites; `null` when the project has no manuscript to judge by. */
  unused: LibraryItem[] | null;
  incomplete: { item: LibraryItem; fields: string[] }[];
  /** Groups of entries that are the same work, by DOI, arXiv id or title and year. */
  duplicates: LibraryItem[][];
};

/**
 * Checks the library against itself and the manuscripts: uncited entries, missing required
 * fields and duplicates. `cited` is every key the project's documents cite, or `"all"` when
 * one of them includes the whole bibliography (`\nocite{*}`).
 */
export function libraryHealth(
  items: readonly LibraryItem[],
  records: ReadonlyMap<string, Pick<BibliographyRecord, "type" | "fields">>,
  cited: ReadonlySet<string> | "all" | null,
): HealthReport {
  const unused =
    cited === null ? null : cited === "all" ? [] : items.filter((item) => !cited.has(item.key));
  const incomplete = items.flatMap((item) => {
    const record = records.get(item.key);
    const fields = record ? missingFields(record) : [];
    return fields.length ? [{ item, fields }] : [];
  });
  const groups = new Map<string, Set<LibraryItem>>();
  for (const item of items)
    for (const id of identities(item)) {
      const group = groups.get(id) ?? new Set();
      group.add(item);
      groups.set(id, group);
    }
  const seen = new Set<string>();
  const duplicates: LibraryItem[][] = [];
  for (const group of groups.values()) {
    if (group.size < 2) continue;
    const members = [...group];
    const signature = members
      .map((item) => item.key)
      .sort()
      .join("\n");
    if (seen.has(signature)) continue;
    seen.add(signature);
    duplicates.push(members);
  }
  return { unused, incomplete, duplicates };
}
