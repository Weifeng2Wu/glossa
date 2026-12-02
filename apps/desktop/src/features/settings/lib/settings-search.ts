import type { ReactNode } from "react";

/** One row of a settings card. `terms` is everything a search can find it by. */
export interface SettingsItem {
  id: string;
  terms: readonly string[];
  node: ReactNode;
}

/**
 * A settings card. Simple cards list `items` and are filtered row by row; self-contained
 * panels supply `render` and are matched by their title and `terms` as a whole.
 */
export interface SettingsSection<Tab extends string = string> {
  id: string;
  tab: Tab;
  title: string;
  description?: string;
  /** Extra words that find the whole section. */
  terms?: readonly string[];
  items?: readonly SettingsItem[];
  /** Receives the normalized search query, or "" outside search. */
  render?: (query: string) => ReactNode;
  /** The panel filters itself, so it is offered for every query. */
  filtersItself?: boolean;
  /** `data-settings-section` value the Quick Start tour scrolls to. */
  anchor?: string;
}

export function normalizeSettingsQuery(query: string) {
  return query.trim().toLocaleLowerCase();
}

/** Every whitespace-separated word must appear somewhere in `texts`. */
export function matchesSettingsQuery(query: string, texts: readonly (string | undefined)[]) {
  const normalized = normalizeSettingsQuery(query);
  if (!normalized) return true;
  const haystack = texts.filter(Boolean).join("\n").toLocaleLowerCase();
  return normalized.split(/\s+/).every((word) => haystack.includes(word));
}

/**
 * Sections matching `query`. A section whose title or terms match keeps all its rows;
 * otherwise only matching rows remain, so "终端 字号" finds the terminal font size alone.
 */
export function searchSettings<Tab extends string>(
  sections: readonly SettingsSection<Tab>[],
  query: string,
): SettingsSection<Tab>[] {
  if (!normalizeSettingsQuery(query)) return [];
  return sections.flatMap((section) => {
    if (section.filtersItself) return [section];
    const context = [section.title, ...(section.terms ?? [])];
    if (matchesSettingsQuery(query, context)) return [section];
    const items = section.items?.filter((item) =>
      matchesSettingsQuery(query, [...context, ...item.terms]),
    );
    return items?.length ? [{ ...section, items }] : [];
  });
}
