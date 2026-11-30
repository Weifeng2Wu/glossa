import { appStorage } from "@/lib/storage/app-storage";
import { type LibraryFilter, READING_STATUSES } from "./library";

/** A named filter the user can return to; kept per project on this device. */
export type SavedSearch = { name: string; filter: LibraryFilter };

const KEY = "glossa-library-searches-v1:";

const text = (value: unknown) => (typeof value === "string" ? value : null);

function isSavedSearch(value: unknown): value is SavedSearch {
  if (!value || typeof value !== "object") return false;
  const { name, filter } = value as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim() || !filter || typeof filter !== "object")
    return false;
  const { query, status } = filter as Record<string, unknown>;
  return (
    typeof query === "string" &&
    (status === "all" || READING_STATUSES.some((candidate) => candidate === status))
  );
}

export function storedSearches(projectPath: string): SavedSearch[] {
  try {
    const value: unknown = JSON.parse(
      appStorage.getItem(KEY + encodeURIComponent(projectPath)) ?? "[]",
    );
    return Array.isArray(value)
      ? value.filter(isSavedSearch).map(({ name, filter }) => ({
          name,
          filter: {
            query: filter.query,
            status: filter.status,
            tag: text(filter.tag),
            collection: text(filter.collection),
            folder: text(filter.folder),
          },
        }))
      : [];
  } catch {
    return [];
  }
}

/** Adds or replaces (by name) a saved search; an empty filter list removes it. */
export function saveSearch(
  projectPath: string,
  search: SavedSearch | { name: string; filter: null },
) {
  const others = storedSearches(projectPath).filter(
    (saved) => saved.name.toLowerCase() !== search.name.trim().toLowerCase(),
  );
  const next = search.filter
    ? [...others, { name: search.name.trim(), filter: search.filter }]
    : others;
  try {
    appStorage.setItem(KEY + encodeURIComponent(projectPath), JSON.stringify(next));
  } catch {}
  return next;
}
