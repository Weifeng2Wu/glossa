import { appStorage } from "@/lib/storage/app-storage";
import type { CitationStyle } from "./render";

/** The citation styles that ship with the app; files are in `public/csl/`. */
export const CITATION_STYLES = [
  { id: "apa", label: "APA (7th edition)" },
  { id: "ieee", label: "IEEE" },
  { id: "nature", label: "Nature" },
  { id: "chicago-author-date", label: "Chicago (author-date)" },
  { id: "china-national-standard-gb-t-7714-2015-numeric", label: "GB/T 7714—2015 (numeric)" },
] as const;
export type CitationStyleId = (typeof CITATION_STYLES)[number]["id"];

export const DEFAULT_STYLE: CitationStyleId = "apa";
const LOCALES = ["en-US", "zh-CN", "ko-KR"] as const;

export function isBuiltInStyle(value: string): value is CitationStyleId {
  return CITATION_STYLES.some((style) => style.id === value);
}

/** Fetches app assets by path, e.g. `/csl/apa.csl`; tests read them from disk instead. */
export type AssetReader = (path: string) => Promise<string>;

export const fetchAsset: AssetReader = async (path) => {
  const response = await fetch(path);
  if (!response.ok) throw new Error("EXPORT_STYLE_UNAVAILABLE");
  return response.text();
};

/**
 * A style with every bundled locale. citeproc asks for locales synchronously, so they are
 * read up front; an unknown language falls back to its region-less match, then English.
 */
export async function loadCitationStyle(xml: string, read: AssetReader): Promise<CitationStyle> {
  const locales = new Map(
    await Promise.all(
      LOCALES.map(async (locale) => [locale, await read(`/csl/locales-${locale}.xml`)] as const),
    ),
  );
  const english = locales.get("en-US") ?? "";
  return {
    xml,
    locale: (language) =>
      locales.get(language as (typeof LOCALES)[number]) ??
      [...locales].find(([locale]) => locale.startsWith(`${language.split("-")[0]}-`))?.[1] ??
      english,
  };
}

/** Reads a bundled style by id. */
export function builtInStyleXml(id: CitationStyleId, read: AssetReader = fetchAsset) {
  return read(`/csl/${id}.csl`);
}

const STYLE_KEY = "glossa-export-style-v1";

/** The style last chosen for export, which the preview also follows. */
export function storedStyle(): CitationStyleId {
  try {
    const value = appStorage.getItem(STYLE_KEY) ?? "";
    return isBuiltInStyle(value) ? value : DEFAULT_STYLE;
  } catch {
    return DEFAULT_STYLE;
  }
}

export function storeStyle(style: CitationStyleId) {
  try {
    appStorage.setItem(STYLE_KEY, style);
  } catch {}
}
