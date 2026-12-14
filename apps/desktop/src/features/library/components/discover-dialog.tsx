"use client";

import {
  ArrowSquareOutIcon,
  CaretDownIcon,
  CaretRightIcon,
  CheckIcon,
  CompassIcon,
  CopyIcon,
  FilePdfIcon,
  FunnelSimpleIcon,
  KeyIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  RssIcon,
  SparkleIcon,
  TranslateIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { type FormEvent, type MouseEvent, useCallback, useEffect, useRef, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/features/i18n";
import { readTranslationConfig, translateText, translationErrorKey } from "@/features/translation";
import { citationKey, metadataFields, type PaperMetadata, serializeBibEntry } from "../lib/bibtex";
import {
  ALL_CONFERENCE_PRESETS,
  ARXIV_CATEGORY_GROUPS,
  CONFERENCE_YEARS,
  type DiscoverPaper,
  type DiscoverParams,
  type DiscoverSort,
  type DiscoverTab,
  type DiscoveryKeysStatus,
  discoverPapers,
  isDiscoverGuideSeen,
  markDiscoverGuideSeen,
  OPENALEX_FIELDS,
  readDiscoveryKeysStatus,
  resolvePaperPdfUrl,
  TOP_CONFERENCE_GROUPS,
} from "../lib/discover";
import type { LibraryItem } from "../lib/library";
import { arxivSearchExpression, libraryMatch, storedFeeds, storeFeeds } from "../lib/tracking";
import { LibraryDialog } from "./library-dialog";

type Props = {
  projectPath?: string;
  items: readonly LibraryItem[];
  busy: boolean;
  onAdd: (metadata: PaperMetadata, pdfUrl?: string, tags?: string[]) => Promise<boolean>;
  onAddBatch?: (
    papers: readonly { metadata: PaperMetadata; pdfUrl?: string }[],
    tags?: string[],
  ) => Promise<boolean>;
  onAskAgent?: (paper: DiscoverPaper) => void;
  onOpenSettings?: () => void;
  onClose: () => void;
};

type SearchState =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "failed"; rateLimited?: boolean }
  | {
      state: "done";
      papers: DiscoverPaper[];
      total?: number;
      hasMore: boolean;
      loadingMore?: boolean;
      fallbackUsed?: boolean;
    };

const TABS: readonly DiscoverTab[] = ["conferences", "arxiv", "disciplines"];
const PAGE_SIZE = 25;

function parseYear(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!/^\d{4}$/.test(trimmed)) return undefined;
  const parsed = Number.parseInt(trimmed, 10);
  return parsed >= 1900 && parsed <= 2100 ? parsed : undefined;
}

/**
 * Interactive literature discovery dialog inspired by papers.cool:
 * - Top Conferences: one-click (Conference × Year) overview without needing keywords
 * - arXiv: category include (+) / exclude (−) browsing
 * - All Disciplines: cross-field search via Crossref
 */
export function DiscoverDialog({
  projectPath,
  items,
  busy,
  onAdd,
  onAddBatch,
  onAskAgent,
  onOpenSettings,
  onClose,
}: Props) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const [tab, setTab] = useState<DiscoverTab>("conferences");
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [translations, setTranslations] = useState<
    Record<string, { title?: string; abstract?: string; visible: boolean }>
  >({});
  const [translatingIds, setTranslatingIds] = useState<ReadonlySet<string>>(new Set());
  const [translatingAll, setTranslatingAll] = useState(false);
  const [keys, setKeys] = useState<DiscoveryKeysStatus>({
    openalex: false,
    semanticscholar: false,
  });
  const [keysLoaded, setKeysLoaded] = useState(false);
  const [guideDismissed, setGuideDismissed] = useState(() => isDiscoverGuideSeen());
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<DiscoverSort>("newest");
  const [yearFrom, setYearFrom] = useState("");
  const [yearTo, setYearTo] = useState("");
  const [openAccessOnly, setOpenAccessOnly] = useState(false);
  const [conferencesOnly, setConferencesOnly] = useState(false);

  // Top Conferences: single-click venue + year picker (papers.cool style)
  const [selectedVenue, setSelectedVenue] = useState<string>("neurips");
  const [conferenceYear, setConferenceYear] = useState<number | null>(2025);
  const [customVenue, setCustomVenue] = useState("");

  // arXiv & Disciplines selections
  const [arxivInclude, setArxivInclude] = useState<string[]>(["cs.AI", "cs.CL"]);
  const [arxivExclude, setArxivExclude] = useState<string[]>([]);
  const [selectedFields, setSelectedFields] = useState<string[]>(["fields/17"]);

  const [filtersOpen, setFiltersOpen] = useState(true);
  const [search, setSearch] = useState<SearchState>({ state: "idle" });
  const [expandedAbstracts, setExpandedAbstracts] = useState<ReadonlySet<string>>(new Set());
  const [expandedAuthors, setExpandedAuthors] = useState<ReadonlySet<string>>(new Set());
  const [addingId, setAddingId] = useState<string | null>(null);
  const requestId = useRef(0);

  const buildParams = useCallback(
    (overrides?: Partial<DiscoverParams>): DiscoverParams => {
      const targetTab = overrides?.tab ?? tab;
      const targetSort = overrides?.sort ?? sort;
      const effectiveSort: DiscoverSort =
        targetTab === "arxiv" && targetSort === "citations" ? "newest" : targetSort;
      const confYearFrom =
        overrides?.yearFrom !== undefined
          ? overrides.yearFrom
          : targetTab === "conferences"
            ? (conferenceYear ?? undefined)
            : parseYear(yearFrom);
      const confYearTo =
        overrides?.yearTo !== undefined
          ? overrides.yearTo
          : targetTab === "conferences"
            ? (conferenceYear ?? undefined)
            : parseYear(yearTo);
      return {
        tab: targetTab,
        query: overrides?.query ?? query,
        categories:
          overrides?.categories ?? (targetTab === "arxiv" ? arxivInclude : selectedFields),
        excludeCategories:
          overrides?.excludeCategories ?? (targetTab === "arxiv" ? arxivExclude : []),
        venues:
          overrides?.venues ??
          (targetTab === "conferences"
            ? selectedVenue
              ? [selectedVenue]
              : []
            : targetTab === "disciplines" && conferencesOnly
              ? ["__conference__"]
              : []),
        customVenue: overrides?.customVenue ?? (targetTab === "conferences" ? customVenue : ""),
        yearFrom: confYearFrom,
        yearTo: confYearTo,
        sort: effectiveSort,
        openAccessOnly:
          overrides?.openAccessOnly ?? (targetTab === "disciplines" ? openAccessOnly : false),
        offset: overrides?.offset ?? 0,
        limit: overrides?.limit ?? PAGE_SIZE,
        keys: overrides?.keys ?? keys,
      };
    },
    [
      tab,
      sort,
      query,
      conferenceYear,
      yearFrom,
      yearTo,
      arxivInclude,
      arxivExclude,
      selectedFields,
      selectedVenue,
      conferencesOnly,
      customVenue,
      openAccessOnly,
      keys,
    ],
  );

  const canSearch = useCallback((params: DiscoverParams) => {
    if (params.query.trim()) return true;
    if (params.tab === "arxiv") return params.categories.length > 0;
    if (params.tab === "conferences") {
      return Boolean(params.venues?.length || params.customVenue?.trim());
    }
    return (
      params.categories.length > 0 ||
      Boolean(params.venues?.length) ||
      Boolean(params.yearFrom || params.yearTo)
    );
  }, []);

  const executeSearch = useCallback(
    async (params: DiscoverParams, append = false) => {
      if (!canSearch(params)) return;
      const current = ++requestId.current;
      if (append) {
        setSearch((prev) => (prev.state === "done" ? { ...prev, loadingMore: true } : prev));
      } else {
        setSearch({ state: "loading" });
      }
      try {
        const result = await discoverPapers(params);
        if (current !== requestId.current) return;
        setSearch((prev) => {
          if (append && prev.state === "done") {
            const seen = new Set(prev.papers.map((paper) => paper.id));
            const merged = [
              ...prev.papers,
              ...result.papers.filter((paper) => !seen.has(paper.id)),
            ];
            return {
              state: "done",
              papers: merged,
              total: result.total ?? prev.total,
              hasMore: result.hasMore && result.papers.length > 0,
              fallbackUsed: prev.fallbackUsed || result.fallbackUsed,
            };
          }
          return {
            state: "done",
            papers: result.papers,
            total: result.total,
            hasMore: result.hasMore && result.papers.length > 0,
            fallbackUsed: result.fallbackUsed,
          };
        });
      } catch (error) {
        if (current !== requestId.current) return;
        const rateLimited = String(error).includes("LIBRARY_RATE_LIMITED");
        if (append) {
          setSearch((prev) => (prev.state === "done" ? { ...prev, loadingMore: false } : prev));
        } else {
          setSearch({ state: "failed", rateLimited });
        }
      }
    },
    [canSearch],
  );

  // Read optional API key status first, then load the default conference-year overview (e.g. NeurIPS 2025).
  const didInit = useRef(false);
  useEffect(() => {
    if (didInit.current) return;
    didInit.current = true;
    void readDiscoveryKeysStatus().then((status) => {
      setKeys(status);
      setKeysLoaded(true);
      void executeSearch(buildParams({ offset: 0, keys: status }), false);
    });
  }, [buildParams, executeSearch]);

  const dismissGuide = () => {
    markDiscoverGuideSeen();
    setGuideDismissed(true);
  };

  const openKeySettings = () => {
    dismissGuide();
    onOpenSettings?.();
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void executeSearch(buildParams({ offset: 0 }), false);
  };

  const switchTab = (next: DiscoverTab) => {
    setTab(next);
    const nextSort: DiscoverSort =
      next === "arxiv" && sort === "citations"
        ? "newest"
        : next === "disciplines"
          ? "citations"
          : "newest";
    setSort(nextSort);
    setFiltersOpen(true);
    void executeSearch(buildParams({ tab: next, sort: nextSort, offset: 0 }), false);
  };

  const selectConference = (venueId: string) => {
    setSelectedVenue(venueId);
    setCustomVenue("");
    void executeSearch(
      buildParams({ tab: "conferences", venues: [venueId], customVenue: "", offset: 0 }),
      false,
    );
  };

  const selectConferenceYear = (year: number | null) => {
    setConferenceYear(year);
    void executeSearch(
      buildParams({
        tab: "conferences",
        yearFrom: year ?? undefined,
        yearTo: year ?? undefined,
        offset: 0,
      }),
      false,
    );
  };

  const toggleArxivCategory = (code: string, excludeIntent: boolean) => {
    if (excludeIntent) {
      setArxivInclude((prev) => prev.filter((item) => item !== code));
      setArxivExclude((prev) =>
        prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code],
      );
      return;
    }
    if (arxivExclude.includes(code)) {
      setArxivExclude((prev) => prev.filter((item) => item !== code));
      return;
    }
    setArxivInclude((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code],
    );
  };

  const toggleItem = (setter: React.Dispatch<React.SetStateAction<string[]>>, value: string) => {
    setter((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    );
  };

  const toggleSet = (
    setter: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>,
    id: string,
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const activeVenueLabel =
    customVenue.trim() ||
    ALL_CONFERENCE_PRESETS.find((preset) => preset.id === selectedVenue)?.label ||
    "";

  const contextTags = (() => {
    if (tab === "conferences" && activeVenueLabel) {
      const slug = activeVenueLabel.replace(/\s+/g, "-");
      return [conferenceYear ? `${slug}-${conferenceYear}` : slug];
    }
    if (tab === "arxiv" && arxivInclude.length === 1 && arxivInclude[0]) {
      return [arxivInclude[0]];
    }
    return undefined;
  })();

  const handleAdd = async (paper: DiscoverPaper) => {
    setAddingId(paper.id);
    try {
      await onAdd(paper.metadata, resolvePaperPdfUrl(paper), contextTags);
    } finally {
      setAddingId((current) => (current === paper.id ? null : current));
    }
  };

  const handleBatchAdd = async () => {
    if (!onAddBatch || search.state !== "done") return;
    const chosen = search.papers.filter(
      (paper) => selectedIds.has(paper.id) && !libraryMatch(items, paper.metadata),
    );
    if (!chosen.length) return;
    await onAddBatch(
      chosen.map((paper) => ({
        metadata: paper.metadata,
        pdfUrl: resolvePaperPdfUrl(paper),
      })),
      contextTags,
    );
    setSelectedIds(new Set());
  };

  const copyBibtex = (paper: DiscoverPaper) => {
    const bib = serializeBibEntry({
      type: paper.metadata.type,
      key: citationKey(paper.metadata, new Set()),
      fields: metadataFields(paper.metadata),
    });
    void navigator.clipboard.writeText(bib).then(() => {
      setCopiedId(paper.id);
      setTimeout(() => setCopiedId((current) => (current === paper.id ? null : current)), 1600);
    });
  };

  const saveArxivFeed = () => {
    if (!projectPath) return;
    const parts: string[] = [];
    if (arxivInclude.length) {
      const joined = arxivInclude.map((cat) => `cat:${cat}`).join(" OR ");
      parts.push(arxivInclude.length > 1 ? `(${joined})` : joined);
    }
    if (query.trim()) parts.push(arxivSearchExpression(query));
    if (!parts.length) return;
    let expr = parts.join(" AND ");
    if (arxivExclude.length) {
      expr += ` ANDNOT (${arxivExclude.map((cat) => `cat:${cat}`).join(" OR ")})`;
    }
    const label = [arxivInclude.join("+"), query.trim()].filter(Boolean).join(" · ") || expr;
    const current = storedFeeds(projectPath);
    storeFeeds(projectPath, [
      ...current,
      {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        name: label,
        source: "arxiv",
        query: expr,
        seen: [],
      },
    ]);
    toast(t("library.discover.feedSaved", { name: label }), "success");
  };

  const openExternal = (url: string) => {
    if (!url) return;
    void import("@tauri-apps/plugin-shell").then(({ open }) => open(url));
  };

  const translatePaper = async (paper: DiscoverPaper) => {
    const existing = translations[paper.id];
    if (existing?.title && (!paper.abstract || existing.abstract)) {
      setTranslations((prev) => ({
        ...prev,
        [paper.id]: { ...existing, visible: !existing.visible },
      }));
      return;
    }
    const config = readTranslationConfig();
    setTranslatingIds((prev) => new Set(prev).add(paper.id));
    try {
      const titleText = existing?.title ?? (await translateText(paper.metadata.title, config));
      const abstractText = paper.abstract
        ? (existing?.abstract ?? (await translateText(paper.abstract, config)))
        : undefined;
      setTranslations((prev) => ({
        ...prev,
        [paper.id]: { title: titleText, abstract: abstractText, visible: true },
      }));
      if (paper.abstract) {
        setExpandedAbstracts((prev) => new Set(prev).add(paper.id));
      }
    } catch (error) {
      toast(t(translationErrorKey(error, config.provider)), "error");
    } finally {
      setTranslatingIds((prev) => {
        const next = new Set(prev);
        next.delete(paper.id);
        return next;
      });
    }
  };

  const translateVisibleTitles = async () => {
    if (search.state !== "done" || translatingAll) return;
    const pending = search.papers.filter((paper) => !translations[paper.id]?.title);
    if (!pending.length) {
      // Toggle visibility of all already-translated titles.
      const anyHidden = search.papers.some((paper) => translations[paper.id]?.visible === false);
      setTranslations((prev) => {
        const next = { ...prev };
        for (const paper of search.papers) {
          const entry = next[paper.id];
          if (entry) next[paper.id] = { ...entry, visible: anyHidden };
        }
        return next;
      });
      return;
    }
    const config = readTranslationConfig();
    setTranslatingAll(true);
    try {
      const BATCH = 4;
      for (let start = 0; start < pending.length; start += BATCH) {
        const slice = pending.slice(start, start + BATCH);
        const results = await Promise.all(
          slice.map(async (paper) => ({
            id: paper.id,
            title: await translateText(paper.metadata.title, config),
          })),
        );
        setTranslations((prev) => {
          const next = { ...prev };
          for (const item of results) {
            next[item.id] = { ...next[item.id], title: item.title, visible: true };
          }
          return next;
        });
      }
    } catch (error) {
      toast(t(translationErrorKey(error, config.provider)), "error");
    } finally {
      setTranslatingAll(false);
    }
  };

  const activeFilterCount =
    (tab === "arxiv"
      ? arxivInclude.length + arxivExclude.length
      : tab === "conferences"
        ? (activeVenueLabel ? 1 : 0) + (conferenceYear ? 1 : 0)
        : selectedFields.length + (conferencesOnly ? 1 : 0)) +
    (tab !== "conferences" && yearFrom.trim() ? 1 : 0) +
    (tab !== "conferences" && yearTo.trim() ? 1 : 0) +
    (tab === "disciplines" && openAccessOnly ? 1 : 0);

  const numberFormat = new Intl.NumberFormat(locale);
  const sortOptions: readonly DiscoverSort[] =
    tab === "arxiv" ? ["newest", "relevance"] : ["newest", "citations", "relevance"];

  return (
    <LibraryDialog
      title={t("library.discover.title")}
      size="wide"
      onClose={onClose}
      toolbar={
        <div className="space-y-2.5">
          {/* Source tabs + search bar */}
          <div className="flex flex-wrap items-center gap-2">
            <fieldset
              aria-label={t("library.discover.source")}
              className="flex rounded-md bg-surface-secondary p-0.5"
            >
              {TABS.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={tab === value}
                  className={`rounded px-2.5 py-1 text-xs transition-colors duration-150 ${
                    tab === value
                      ? "bg-background font-medium text-foreground shadow-sm"
                      : "text-muted hover:text-foreground"
                  }`}
                  onClick={() => switchTab(value)}
                >
                  {t(`library.discover.tabs.${value}`)}
                </button>
              ))}
            </fieldset>
            <form className="flex min-w-[220px] flex-1 items-center gap-2" onSubmit={onSubmit}>
              <div className="relative min-w-0 flex-1">
                <MagnifyingGlassIcon
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted"
                />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  aria-label={t("library.discover.query")}
                  placeholder={t(`library.discover.placeholder.${tab}`)}
                  className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-2.5 text-[13px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus:border-accent focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={search.state === "loading" || !canSearch(buildParams())}
                className="btn btn-sm btn-primary flex items-center gap-1.5 disabled:opacity-50"
              >
                {search.state === "loading" ? (
                  <Spinner className="size-3.5" />
                ) : (
                  <MagnifyingGlassIcon aria-hidden="true" className="size-3.5" />
                )}
                {t("library.discover.search")}
              </button>
            </form>
          </div>

          {/* Secondary controls: sort, year selector, filter drawer toggle */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
            <fieldset aria-label={t("library.discover.sort")} className="flex items-center gap-1">
              <span className="text-[11px] text-muted-foreground">
                {t("library.discover.sort")}
              </span>
              <div className="flex rounded-md bg-surface-secondary p-0.5">
                {sortOptions.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={sort === option}
                    className={`rounded px-2 py-0.5 text-[11px] transition-colors duration-150 ${
                      sort === option
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted hover:text-foreground"
                    }`}
                    onClick={() => {
                      setSort(option);
                      void executeSearch(buildParams({ sort: option, offset: 0 }), false);
                    }}
                  >
                    {t(`library.discover.sorts.${option}`)}
                  </button>
                ))}
              </div>
            </fieldset>

            {tab === "conferences" ? (
              <fieldset aria-label={t("library.discover.year")} className="flex items-center gap-1">
                <span className="text-[11px] text-muted-foreground">
                  {t("library.discover.year")}
                </span>
                <div className="flex rounded-md bg-surface-secondary p-0.5">
                  {CONFERENCE_YEARS.map((year) => (
                    <button
                      key={year}
                      type="button"
                      aria-pressed={conferenceYear === year}
                      className={`rounded px-2 py-0.5 text-[11px] transition-colors duration-150 ${
                        conferenceYear === year
                          ? "bg-background font-medium text-foreground shadow-sm"
                          : "text-muted hover:text-foreground"
                      }`}
                      onClick={() => selectConferenceYear(year)}
                    >
                      {year}
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-pressed={conferenceYear === null}
                    className={`rounded px-2 py-0.5 text-[11px] transition-colors duration-150 ${
                      conferenceYear === null
                        ? "bg-background font-medium text-foreground shadow-sm"
                        : "text-muted hover:text-foreground"
                    }`}
                    onClick={() => selectConferenceYear(null)}
                  >
                    {t("library.discover.allYears")}
                  </button>
                </div>
              </fieldset>
            ) : (
              <div className="flex items-center gap-1">
                <span className="text-[11px] text-muted-foreground">
                  {t("library.discover.year")}
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={yearFrom}
                  onChange={(event) => setYearFrom(event.target.value.replace(/\D/g, ""))}
                  aria-label={t("library.discover.yearFrom")}
                  placeholder="2023"
                  className="settings-control h-6 w-14 px-1.5 text-center text-[11px]"
                />
                <span className="text-muted-foreground">–</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={yearTo}
                  onChange={(event) => setYearTo(event.target.value.replace(/\D/g, ""))}
                  aria-label={t("library.discover.yearTo")}
                  placeholder="2026"
                  className="settings-control h-6 w-14 px-1.5 text-center text-[11px]"
                />
              </div>
            )}

            {tab === "disciplines" && (
              <>
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted hover:text-foreground">
                  <input
                    type="checkbox"
                    checked={conferencesOnly}
                    onChange={(event) => setConferencesOnly(event.target.checked)}
                    className="accent-accent"
                  />
                  {t("library.discover.conferencesOnly")}
                </label>
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted hover:text-foreground">
                  <input
                    type="checkbox"
                    checked={openAccessOnly}
                    onChange={(event) => setOpenAccessOnly(event.target.checked)}
                    className="accent-accent"
                  />
                  {t("library.discover.openAccessOnly")}
                </label>
              </>
            )}

            {search.state === "done" && search.papers.length > 0 && (
              <button
                type="button"
                disabled={translatingAll}
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-muted transition-colors duration-150 hover:bg-surface-secondary hover:text-foreground disabled:opacity-50"
                onClick={() => void translateVisibleTitles()}
              >
                {translatingAll ? (
                  <Spinner className="size-3.5" />
                ) : (
                  <TranslateIcon aria-hidden="true" className="size-3.5" />
                )}
                {t("library.discover.translateTitles")}
              </button>
            )}

            {tab === "arxiv" && projectPath && (arxivInclude.length > 0 || query.trim()) && (
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-muted transition-colors duration-150 hover:bg-surface-secondary hover:text-foreground"
                onClick={saveArxivFeed}
              >
                <RssIcon aria-hidden="true" className="size-3.5" />
                {t("library.discover.saveAsFeed")}
              </button>
            )}

            <button
              type="button"
              aria-expanded={filtersOpen}
              className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-muted transition-colors duration-150 hover:bg-surface-secondary hover:text-foreground"
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <FunnelSimpleIcon aria-hidden="true" className="size-3.5" />
              {t("library.discover.filters")}
              {activeFilterCount > 0 && (
                <span className="rounded bg-accent-hover px-1 text-[10px] font-medium text-accent">
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>

          {/* Collapsible conference / category / discipline selector */}
          {filtersOpen && (
            <div className="motion-fade space-y-2 rounded-md border border-border bg-surface-secondary/50 p-2.5">
              {tab === "conferences" && (
                <div className="space-y-1.5">
                  {TOP_CONFERENCE_GROUPS.map((group) => (
                    <div key={group.id} className="flex flex-wrap items-center gap-1">
                      <span className="mr-1 w-24 flex-shrink-0 text-[11px] text-muted-foreground">
                        {t(`library.discover.venueGroups.${group.id}`)}
                      </span>
                      {group.venues.map((venue) => {
                        const selected = !customVenue.trim() && selectedVenue === venue.id;
                        return (
                          <button
                            key={venue.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => selectConference(venue.id)}
                            className={`rounded-md px-2 py-0.5 text-[11px] transition-colors duration-150 ${
                              selected
                                ? "bg-accent-hover font-medium text-accent"
                                : "bg-background text-muted hover:text-foreground"
                            }`}
                          >
                            {venue.label}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                  <div className="flex items-center gap-2 pt-1">
                    <span className="w-24 flex-shrink-0 text-[11px] text-muted-foreground">
                      {t("library.discover.customVenue")}
                    </span>
                    <input
                      value={customVenue}
                      onChange={(event) => setCustomVenue(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void executeSearch(buildParams({ offset: 0 }), false);
                        }
                      }}
                      aria-label={t("library.discover.customVenue")}
                      placeholder={t("library.discover.customVenuePlaceholder")}
                      className="settings-control h-6 min-w-0 flex-1 text-[11px]"
                    />
                  </div>
                </div>
              )}

              {tab === "arxiv" && (
                <>
                  <div className="space-y-1.5">
                    {ARXIV_CATEGORY_GROUPS.map((group) => (
                      <div key={group.id} className="flex flex-wrap items-center gap-1">
                        <span className="mr-1 w-24 flex-shrink-0 text-[11px] text-muted-foreground">
                          {t(`library.discover.arxivGroups.${group.id}`)}
                        </span>
                        {group.categories.map((cat) => {
                          const included = arxivInclude.includes(cat.code);
                          const excluded = arxivExclude.includes(cat.code);
                          const onContext = (event: MouseEvent<HTMLButtonElement>) => {
                            event.preventDefault();
                            toggleArxivCategory(cat.code, true);
                          };
                          return (
                            <button
                              key={cat.code}
                              type="button"
                              aria-pressed={included}
                              onClick={(event) =>
                                toggleArxivCategory(cat.code, event.shiftKey || event.altKey)
                              }
                              onContextMenu={onContext}
                              className={`rounded-md px-2 py-0.5 font-mono text-[11px] transition-colors duration-150 ${
                                included
                                  ? "bg-accent-hover font-medium text-accent"
                                  : excluded
                                    ? "bg-error/10 text-error line-through"
                                    : "bg-background text-muted hover:text-foreground"
                              }`}
                            >
                              {included ? `+${cat.label}` : excluded ? `-${cat.label}` : cat.label}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {t("library.discover.arxivHint")}
                  </p>
                </>
              )}

              {tab === "disciplines" && (
                <div className="flex flex-wrap gap-1">
                  {OPENALEX_FIELDS.map((field) => {
                    const selected = selectedFields.includes(field.id);
                    return (
                      <button
                        key={field.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleItem(setSelectedFields, field.id)}
                        className={`rounded-md px-2 py-0.5 text-[11px] transition-colors duration-150 ${
                          selected
                            ? "bg-accent-hover font-medium text-accent"
                            : "bg-background text-muted hover:text-foreground"
                        }`}
                      >
                        {t(`library.discover.fields.${field.key}`)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      }
      footer={
        <div className="mr-auto flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          {tab === "conferences" && activeVenueLabel && (
            <span className="font-medium text-foreground">
              {conferenceYear ? `${activeVenueLabel} ${conferenceYear}` : activeVenueLabel}
            </span>
          )}
          {search.state === "done" && (
            <span>
              {tab === "conferences" && activeVenueLabel ? "· " : ""}
              {search.total !== undefined
                ? t("library.discover.resultCount", {
                    shown: numberFormat.format(search.papers.length),
                    total: numberFormat.format(search.total),
                  })
                : t("library.discover.shownCount", {
                    shown: numberFormat.format(search.papers.length),
                  })}
            </span>
          )}
          {onOpenSettings && (
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted transition-colors duration-150 hover:bg-surface-secondary hover:text-foreground"
              onClick={openKeySettings}
            >
              <KeyIcon aria-hidden="true" className="size-3" />
              {keys.openalex || keys.semanticscholar
                ? t("library.discover.apiKeys.configured")
                : t("library.discover.apiKeys.configureAction")}
            </button>
          )}
          {onAddBatch && selectedIds.size > 0 && (
            <button
              type="button"
              disabled={busy}
              className="btn btn-sm btn-primary ml-1 flex items-center gap-1 disabled:opacity-50"
              onClick={() => void handleBatchAdd()}
            >
              <PlusIcon aria-hidden="true" className="size-3.5" />
              {t("library.discover.addSelected", { count: selectedIds.size })}
            </button>
          )}
        </div>
      }
    >
      {keysLoaded && !guideDismissed && !keys.openalex && !keys.semanticscholar && (
        <div className="motion-fade mb-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface-secondary/70 px-3.5 py-2.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <KeyIcon aria-hidden="true" className="mt-0.5 size-4 flex-shrink-0 text-accent" />
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-medium text-foreground">
                {t("library.discover.guide.title")}
              </p>
              <p className="text-[11px] leading-relaxed text-muted">
                {t("library.discover.guide.description")}
              </p>
            </div>
          </div>
          <div className="flex flex-shrink-0 items-center gap-1.5">
            {onOpenSettings && (
              <button type="button" className="btn btn-sm btn-primary" onClick={openKeySettings}>
                {t("library.discover.guide.openSettings")}
              </button>
            )}
            <button type="button" className="btn btn-sm btn-secondary" onClick={dismissGuide}>
              {t("library.discover.guide.dismiss")}
            </button>
          </div>
        </div>
      )}
      {search.state === "idle" && (
        <div className="flex flex-col items-center justify-center gap-2.5 py-10 text-center">
          <CompassIcon aria-hidden="true" className="size-7 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">{t("library.discover.emptyTitle")}</p>
          <p className="max-w-md text-xs leading-relaxed text-muted">
            {t(`library.discover.emptyDescription.${tab}`)}
          </p>
          <button
            type="button"
            disabled={!canSearch(buildParams())}
            className="btn btn-sm btn-primary mt-1 flex items-center gap-1.5 disabled:opacity-50"
            onClick={() => void executeSearch(buildParams({ offset: 0 }), false)}
          >
            <MagnifyingGlassIcon aria-hidden="true" className="size-3.5" />
            {t("library.discover.browseNow")}
          </button>
        </div>
      )}

      {search.state === "loading" && (
        <p className="flex items-center justify-center gap-2 py-12 text-xs text-muted">
          <Spinner className="size-4" />
          {t("library.lookingUp")}
        </p>
      )}

      {search.state === "failed" && (
        <p className="rounded-md bg-error/10 px-3 py-2 text-xs text-error">
          {search.rateLimited ? t("library.discover.rateLimited") : t("library.lookupFailed")}
        </p>
      )}

      {search.state === "done" && (
        <div className="space-y-3">
          {search.papers.length === 0 ? (
            <p className="py-10 text-center text-xs text-muted">{t("library.noMatches")}</p>
          ) : (
            <ul className="-mx-2 divide-y divide-border">
              {search.papers.map((paper) => {
                const existing = libraryMatch(items, paper.metadata);
                const pdfUrl = resolvePaperPdfUrl(paper);
                const abstractOpen = expandedAbstracts.has(paper.id);
                const authorsOpen = expandedAuthors.has(paper.id);
                const visibleAuthors = authorsOpen
                  ? paper.metadata.authors
                  : paper.metadata.authors.slice(0, 4);
                const hiddenAuthors = paper.metadata.authors.length - visibleAuthors.length;
                const isAdding = addingId === paper.id;
                const translated = translations[paper.id];
                const isTranslating = translatingIds.has(paper.id);

                return (
                  <li key={paper.id} className="px-2 py-2.5">
                    <div className="flex items-start gap-2.5">
                      {onAddBatch && (
                        <input
                          type="checkbox"
                          disabled={Boolean(existing) || busy}
                          checked={!existing && selectedIds.has(paper.id)}
                          aria-label={t("library.discover.selectPaper", {
                            title: paper.metadata.title,
                          })}
                          onChange={() => toggleSet(setSelectedIds, paper.id)}
                          className="mt-1 size-3.5 flex-shrink-0 cursor-pointer accent-accent disabled:opacity-30"
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        {/* Title (clicking toggles abstract when available) */}
                        <div className="flex items-start gap-1.5">
                          {paper.abstract ? (
                            <button
                              type="button"
                              aria-expanded={abstractOpen}
                              className="group flex min-w-0 flex-1 items-start gap-1 text-left"
                              onClick={() => toggleSet(setExpandedAbstracts, paper.id)}
                            >
                              {abstractOpen ? (
                                <CaretDownIcon
                                  aria-hidden="true"
                                  className="mt-1 size-3 flex-shrink-0 text-muted"
                                />
                              ) : (
                                <CaretRightIcon
                                  aria-hidden="true"
                                  className="mt-1 size-3 flex-shrink-0 text-muted"
                                />
                              )}
                              <span className="font-reading text-sm leading-snug text-foreground group-hover:text-accent">
                                {paper.metadata.title}
                              </span>
                            </button>
                          ) : (
                            <p className="font-reading text-sm leading-snug text-foreground">
                              {paper.metadata.title}
                            </p>
                          )}
                        </div>

                        {/* Translated title */}
                        {translated?.visible && translated.title && (
                          <p className="motion-fade text-xs font-medium leading-snug text-accent">
                            {translated.title}
                          </p>
                        )}

                        {/* Metadata & badges */}
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                          {paper.retracted && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-error/10 px-1.5 py-px font-medium text-error">
                              <WarningIcon aria-hidden="true" className="size-3" />
                              {t("library.retracted")}
                            </span>
                          )}
                          {paper.metadata.venue && (
                            <span className="rounded bg-surface-secondary px-1.5 py-px text-foreground">
                              {paper.metadata.venue}
                            </span>
                          )}
                          {paper.categories?.[0] && (
                            <span className="rounded bg-surface-secondary px-1.5 py-px font-mono text-[10px] text-muted">
                              {paper.categories[0]}
                            </span>
                          )}
                          {(paper.publishedDate || paper.metadata.year) && (
                            <span>{paper.publishedDate || paper.metadata.year}</span>
                          )}
                          {paper.citedBy !== undefined && paper.citedBy > 0 && (
                            <span>
                              ·{" "}
                              {t("library.citedByCount", {
                                count: numberFormat.format(paper.citedBy),
                              })}
                            </span>
                          )}
                          {pdfUrl && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-accent-hover px-1.5 py-px font-medium text-accent">
                              <FilePdfIcon aria-hidden="true" className="size-3" />
                              PDF
                            </span>
                          )}
                        </div>

                        {/* Acceptance / author comment (e.g. "Accepted at ICLR 2025 Oral") */}
                        {paper.comment && (
                          <p className="truncate text-[11px] text-muted-foreground">
                            {paper.comment}
                          </p>
                        )}

                        {/* Authors */}
                        {visibleAuthors.length > 0 && (
                          <p className="text-xs text-muted">
                            {visibleAuthors.join("; ")}
                            {hiddenAuthors > 0 && (
                              <button
                                type="button"
                                className="ml-1 text-accent hover:underline"
                                onClick={() => toggleSet(setExpandedAuthors, paper.id)}
                              >
                                {t("library.discover.moreAuthors", { count: hiddenAuthors })}
                              </button>
                            )}
                          </p>
                        )}

                        {/* Collapsible abstract */}
                        {abstractOpen && paper.abstract && (
                          <div className="motion-fade space-y-1.5 rounded-md bg-surface-secondary/60 px-3 py-2 text-xs leading-relaxed text-muted">
                            <p>{paper.abstract}</p>
                            {translated?.visible && translated.abstract && (
                              <p className="border-t border-border pt-1.5 text-foreground">
                                {translated.abstract}
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Right action column */}
                      <div className="flex flex-shrink-0 items-center gap-1">
                        <Tooltip label={t("library.discover.translatePaper")}>
                          <button
                            type="button"
                            disabled={isTranslating}
                            aria-label={t("library.discover.translatePaper")}
                            className={`rounded-md p-1.5 transition-colors duration-150 hover:bg-surface-secondary disabled:opacity-50 ${
                              translated?.visible
                                ? "text-accent"
                                : "text-muted hover:text-foreground"
                            }`}
                            onClick={() => void translatePaper(paper)}
                          >
                            {isTranslating ? (
                              <Spinner className="size-3.5" />
                            ) : (
                              <TranslateIcon aria-hidden="true" className="size-3.5" />
                            )}
                          </button>
                        </Tooltip>
                        {onAskAgent && (
                          <Tooltip label={t("library.discover.aiQuickRead")}>
                            <button
                              type="button"
                              aria-label={t("library.discover.aiQuickRead")}
                              className="rounded-md p-1.5 text-muted transition-colors duration-150 hover:bg-surface-secondary hover:text-accent"
                              onClick={() => onAskAgent(paper)}
                            >
                              <SparkleIcon aria-hidden="true" className="size-3.5" />
                            </button>
                          </Tooltip>
                        )}
                        <Tooltip label={t("library.discover.copyBibtex")}>
                          <button
                            type="button"
                            aria-label={t("library.discover.copyBibtex")}
                            className="rounded-md p-1.5 text-muted transition-colors duration-150 hover:bg-surface-secondary hover:text-foreground"
                            onClick={() => copyBibtex(paper)}
                          >
                            {copiedId === paper.id ? (
                              <CheckIcon aria-hidden="true" className="size-3.5 text-success" />
                            ) : (
                              <CopyIcon aria-hidden="true" className="size-3.5" />
                            )}
                          </button>
                        </Tooltip>
                        {paper.metadata.url && (
                          <Tooltip label={t("library.openLink")}>
                            <button
                              type="button"
                              aria-label={t("library.openLink")}
                              className="rounded-md p-1.5 text-muted transition-colors duration-150 hover:bg-surface-secondary hover:text-foreground"
                              onClick={() => openExternal(paper.metadata.url)}
                            >
                              <ArrowSquareOutIcon aria-hidden="true" className="size-3.5" />
                            </button>
                          </Tooltip>
                        )}
                        {existing ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 text-xs text-muted">
                            <CheckIcon aria-hidden="true" className="size-3.5" />
                            {t("library.inLibrary")}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busy || isAdding}
                            className="btn btn-sm btn-secondary flex items-center gap-1 disabled:opacity-50"
                            aria-label={t("library.addPaper", { title: paper.metadata.title })}
                            onClick={() => void handleAdd(paper)}
                          >
                            {isAdding ? (
                              <Spinner className="size-3.5" />
                            ) : (
                              <PlusIcon aria-hidden="true" className="size-3.5" />
                            )}
                            {t("library.add")}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {search.hasMore && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={search.loadingMore}
                className="btn btn-sm btn-secondary flex items-center gap-1.5 disabled:opacity-50"
                onClick={() =>
                  void executeSearch(buildParams({ offset: search.papers.length }), true)
                }
              >
                {search.loadingMore && <Spinner className="size-3.5" />}
                {t("library.discover.loadMore")}
              </button>
            </div>
          )}
        </div>
      )}
    </LibraryDialog>
  );
}
