import { invoke } from "@tauri-apps/api/core";
import { parseBibliographyRecords } from "@/features/editor/lib/bibliography";
import { appStorage } from "@/lib/storage/app-storage";
import { identities, LOCAL_FIELDS } from "./actions";
import { citationKey, EMPTY_METADATA, serializeBibEntry, upsertBibEntry } from "./bibtex";
import { cslItemToReference, type ImportedReference } from "./import-formats";

/** Where to pull from; the API key itself lives in the credential store. */
export type ZoteroConfig = {
  userId: string;
  /** An 8-character collection key, or empty for the whole library. */
  collection: string;
  /** Library version of the last successful pull; 0 pulls everything. */
  version: number;
};

const KEY = "glossa-zotero-v1:";
export const ZOTERO_KEY_SCOPE = JSON.stringify(["", "zotero", ""]);

export function storedZotero(projectPath: string): ZoteroConfig | null {
  try {
    const value = JSON.parse(
      appStorage.getItem(KEY + encodeURIComponent(projectPath)) ?? "null",
    ) as Partial<ZoteroConfig> | null;
    if (!value || typeof value.userId !== "string" || !value.userId) return null;
    return {
      userId: value.userId,
      collection: typeof value.collection === "string" ? value.collection : "",
      version: typeof value.version === "number" ? value.version : 0,
    };
  } catch {
    return null;
  }
}

export function storeZotero(projectPath: string, config: ZoteroConfig) {
  try {
    appStorage.setItem(KEY + encodeURIComponent(projectPath), JSON.stringify(config));
  } catch {}
}

export function saveZoteroKey(apiKey: string) {
  return invoke<void>("agent_api_key_write", { scope: ZOTERO_KEY_SCOPE, apiKey });
}

export async function hasZoteroKey(): Promise<boolean> {
  return !!(await invoke<string | null>("agent_api_key_read", { scope: ZOTERO_KEY_SCOPE }).catch(
    () => null,
  ));
}

/** A Zotero item as a reference, carrying its Zotero key and tags. */
export function zoteroReference(value: unknown): ImportedReference | null {
  if (!value || typeof value !== "object") return null;
  const item = value as {
    key?: unknown;
    csljson?: unknown;
    data?: { itemType?: unknown; tags?: unknown };
  };
  if (typeof item.key !== "string" || item.data?.itemType === "note") return null;
  const reference = cslItemToReference(item.csljson);
  if (!reference) return null;
  const tags = (Array.isArray(item.data?.tags) ? item.data.tags : [])
    .map((tag) => (tag as { tag?: unknown })?.tag)
    .filter((tag): tag is string => typeof tag === "string" && !!tag.trim());
  const keywords = [
    ...new Set([...(reference.fields.keywords ?? "").split(/,\s*/), ...tags].filter(Boolean)),
  ];
  return {
    ...reference,
    // Zotero's citation keys are its internal ids; the library makes readable ones.
    key: undefined,
    fields: {
      ...reference.fields,
      ...(keywords.length ? { keywords: keywords.join(", ") } : {}),
      zoterokey: item.key,
    },
  };
}

/** Every item changed since `config.version`, page by page. */
export async function fetchZotero(
  config: ZoteroConfig,
  onProgress?: (done: number, total: number) => void,
): Promise<{ references: ImportedReference[]; version: number }> {
  const references: ImportedReference[] = [];
  let version = config.version;
  for (let start = 0; ; start += 100) {
    const page = await invoke<{ body: string; version: number | null; total: number | null }>(
      "zotero_items",
      {
        userId: config.userId,
        collection: config.collection || null,
        since: config.version,
        start,
      },
    );
    version = Math.max(version, page.version ?? 0);
    const items: unknown = JSON.parse(page.body);
    for (const item of Array.isArray(items) ? items : []) {
      const reference = zoteroReference(item);
      if (reference) references.push(reference);
    }
    const total = page.total ?? 0;
    onProgress?.(Math.min(start + 100, total), total);
    if (!Array.isArray(items) || items.length < 100 || start + 100 >= total) break;
  }
  return { references, version };
}

export type ZoteroMerge = { texts: Map<string, string>; added: number; updated: number };

/**
 * Applies pulled Zotero items to the project bibliographies. An entry is matched by its
 * `zoterokey`, else by DOI, arXiv id or title and year; its bibliographic fields follow
 * Zotero while the reader's own fields stay (status, collections, PDF) and tags merge.
 * Unmatched items are appended to `target`. Only changed files are returned.
 */
export function mergeZotero(
  sources: ReadonlyMap<string, string>,
  target: string,
  references: readonly ImportedReference[],
): ZoteroMerge {
  const texts = new Map(sources);
  const byZotero = new Map<string, { path: string; key: string }>();
  const byIdentity = new Map<string, { path: string; key: string }>();
  const keys = new Set<string>();
  for (const [path, text] of sources)
    for (const { key, fields } of parseBibliographyRecords(text)) {
      keys.add(key);
      if (fields.zoterokey) byZotero.set(fields.zoterokey, { path, key });
      for (const id of identities({
        doi: fields.doi,
        arxiv: fields.eprint,
        title: fields.title,
        year: fields.year,
      }))
        if (!byIdentity.has(id)) byIdentity.set(id, { path, key });
    }
  const changed = new Set<string>();
  const fresh: string[] = [];
  let updated = 0;
  for (const reference of references) {
    const { fields } = reference;
    const match =
      byZotero.get(fields.zoterokey ?? "") ??
      identities({ doi: fields.doi, arxiv: fields.eprint, title: fields.title, year: fields.year })
        .map((id) => byIdentity.get(id))
        .find(Boolean);
    if (match) {
      const text = texts.get(match.path) ?? "";
      const existing = parseBibliographyRecords(text).find((record) => record.key === match.key);
      if (!existing) continue;
      const local = Object.fromEntries(
        LOCAL_FIELDS.flatMap((field) =>
          existing.fields[field] && field !== "keywords" ? [[field, existing.fields[field]]] : [],
        ),
      );
      const tags = [
        ...new Set(
          [existing.fields.keywords, fields.keywords]
            .flatMap((value) => (value ?? "").split(/[,;]\s*/))
            .map((tag) => tag.trim())
            .filter(Boolean),
        ),
      ];
      const merged = { ...fields, ...local, ...(tags.length ? { keywords: tags.join(", ") } : {}) };
      const next = upsertBibEntry(text, { type: reference.type, key: match.key, fields: merged });
      if (next !== text) {
        texts.set(match.path, next);
        changed.add(match.path);
        updated += 1;
      }
      continue;
    }
    const key = citationKey(
      {
        ...EMPTY_METADATA,
        title: fields.title ?? "",
        year: fields.year ?? "",
        authors: (fields.author ?? "").split(/\s+and\s+/i),
      },
      keys,
    );
    keys.add(key);
    fresh.push(serializeBibEntry({ type: reference.type, key, fields }));
    if (fields.zoterokey) byZotero.set(fields.zoterokey, { path: target, key });
  }
  if (fresh.length) {
    const body = (texts.get(target) ?? "").trimEnd();
    texts.set(target, `${body}${body ? "\n\n" : ""}${fresh.join("\n\n")}\n`);
    changed.add(target);
  }
  return {
    texts: new Map([...texts].filter(([path]) => changed.has(path))),
    added: fresh.length,
    updated,
  };
}
