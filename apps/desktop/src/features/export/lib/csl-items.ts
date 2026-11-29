import { type BibliographyRecord, bibliographyText } from "@/features/editor/lib/bibliography";

/** A CSL JSON item: the input format of citeproc. */
export type CslItem = Record<string, unknown> & { id: string; type: string };
type CslName = { family?: string; given?: string; literal?: string };

const TYPES: Record<string, string> = {
  article: "article-journal",
  inproceedings: "paper-conference",
  conference: "paper-conference",
  book: "book",
  inbook: "chapter",
  incollection: "chapter",
  phdthesis: "thesis",
  mastersthesis: "thesis",
  thesis: "thesis",
  techreport: "report",
  report: "report",
  online: "webpage",
  dataset: "dataset",
  software: "software",
  unpublished: "manuscript",
};

/** Splits a BibTeX name list on `and` outside braces, so `{Smith and Sons}` stays one name. */
export function splitNames(field: string): string[] {
  const names: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < field.length; index += 1) {
    const character = field[index];
    if (character === "{") depth += 1;
    else if (character === "}") depth -= 1;
    else if (depth === 0 && /\s/.test(character ?? "")) {
      const match = /^\s+and\s+/i.exec(field.slice(index));
      if (match) {
        names.push(field.slice(start, index));
        index += match[0].length - 1;
        start = index + 1;
      }
    }
  }
  names.push(field.slice(start));
  return names.map((name) => name.trim()).filter(Boolean);
}

/** One BibTeX name as CSL: `Family, Given`, `Given Family`, or a braced institution. */
export function cslName(name: string): CslName {
  const trimmed = name.trim();
  if (/^\{.*\}$/.test(trimmed) && !trimmed.slice(1, -1).includes("{"))
    return { literal: bibliographyText(trimmed) };
  const text = bibliographyText(trimmed);
  if (text.includes(",")) {
    const [family = "", given = ""] = text.split(",").map((part) => part.trim());
    return given ? { family, given } : { family };
  }
  const parts = text.split(/\s+/);
  const family = parts.pop() ?? "";
  return parts.length ? { family, given: parts.join(" ") } : { literal: family };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function issued(fields: Record<string, string>) {
  const date = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(fields.date ?? "");
  const year = Number(date?.[1] ?? /\d{4}/.exec(fields.year ?? "")?.[0]);
  if (!Number.isFinite(year)) return undefined;
  const monthText = (fields.month ?? "").trim().toLowerCase();
  const month =
    Number(date?.[2]) ||
    Number(monthText) ||
    MONTHS.findIndex((name) => monthText.startsWith(name)) + 1;
  const day = Number(date?.[3]);
  const parts = [year, ...(month ? [month, ...(day ? [day] : [])] : [])];
  return { "date-parts": [parts] };
}

/** Converts a BibTeX entry to the CSL JSON citeproc formats. */
export function bibtexToCsl(record: Pick<BibliographyRecord, "type" | "key" | "fields">): CslItem {
  const { fields } = record;
  const text = (name: string) => bibliographyText(fields[name] ?? "").trim();
  const arxiv = /arxiv/i.test(fields.archiveprefix ?? fields.eprinttype ?? "")
    ? (fields.eprint ?? "").trim()
    : "";
  const type = TYPES[record.type.toLowerCase()] ?? (arxiv ? "article" : "document");
  const item: CslItem = {
    id: record.key,
    type,
    title: text("title"),
    author: splitNames(fields.author ?? "").map(cslName),
    editor: splitNames(fields.editor ?? "").map(cslName),
    issued: issued(fields),
    "container-title": text("journal") || text("journaltitle") || text("booktitle"),
    "collection-title": text("series"),
    volume: text("volume"),
    issue: text("number") || text("issue"),
    page: text("pages").replace(/-+/g, "-"),
    publisher: text("publisher") || text("school") || text("institution") || text("organization"),
    "publisher-place": text("address") || text("location"),
    edition: text("edition"),
    DOI: (fields.doi ?? "").trim(),
    URL: (fields.url ?? "").trim(),
    ISBN: text("isbn"),
    note: text("note"),
    genre:
      record.type === "phdthesis"
        ? "PhD thesis"
        : record.type === "mastersthesis"
          ? "Master's thesis"
          : "",
  };
  if (arxiv) {
    item.publisher ||= "arXiv";
    item.number = `arXiv:${arxiv}`;
    item.URL ||= `https://arxiv.org/abs/${arxiv}`;
  }
  // citeproc treats empty strings and lists as present; drop them.
  return Object.fromEntries(
    Object.entries(item).filter(
      ([, value]) =>
        value !== undefined && value !== "" && !(Array.isArray(value) && !value.length),
    ),
  ) as CslItem;
}
