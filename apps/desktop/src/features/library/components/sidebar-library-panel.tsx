"use client";

import {
  ArrowClockwiseIcon,
  ArrowsClockwiseIcon,
  BooksIcon,
  CompassIcon,
  DotsThreeIcon,
  FileArrowDownIcon,
  FirstAidKitIcon,
  FolderOpenIcon,
  FolderSimpleIcon,
  GearSixIcon,
  MagnifyingGlassIcon,
  NotePencilIcon,
  PlusIcon,
  RssIcon,
  ShieldWarningIcon,
  SparkleIcon,
  TrayArrowDownIcon,
  XIcon,
} from "@phosphor-icons/react";
import { type KeyboardEvent, type MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { ContextMenuItem } from "@/components/ui/context-menu";
import { ContextMenu } from "@/components/ui/context-menu";
import { InputDialog } from "@/components/ui/input-dialog";
import { PanelEmpty } from "@/components/ui/panel-empty";
import { PanelAction, PanelHeader } from "@/components/ui/panel-header";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import { useI18n } from "@/features/i18n";
import { shortcutLabel } from "@/features/settings";
import { eventRow, isMenuKey, listRows, moveRowFocus, typedCharacter } from "@/lib/list-navigation";
import { pathSync } from "@/lib/path";
import { appStorage, onStorageRefreshed } from "@/lib/storage/app-storage";
import {
  EMPTY_FILTER,
  LIBRARY_SORT_STORAGE_KEY,
  type LibraryFilter,
  type LibraryItem,
  type LibrarySortOrder,
  libraryCollections,
  normalize,
  parseQuery,
  parseSortOrder,
  READING_STATUSES,
  type ReadingStatus,
  searchLibrary,
  sortLibrary,
} from "../lib/library";
import { type SavedSearch, saveSearch, storedSearches } from "../lib/saved-searches";
import type { LibraryController } from "../lib/use-library";
import { storedZotero } from "../lib/zotero";
import { AddReferenceDialog } from "./add-reference-dialog";
import { CitationNetworkDialog } from "./citation-network-dialog";
import { DiscoverDialog } from "./discover-dialog";
import { FeedsDialog } from "./feeds-dialog";
import { HealthDialog } from "./health-dialog";
import { LibraryDetails } from "./library-details";
import { chooseBibliographyExport, choosePdfs, libraryMenuItems } from "./library-menu";
import { LibraryRow } from "./library-row";
import { LibrarySortMenu } from "./library-sort-menu";
import { type SearchMode, SearchModeSwitch } from "./search-mode-switch";
import { ZoteroDialog } from "./zotero-dialog";

type Props = {
  projectPath: string | null;
  library: LibraryController;
  selectedFile?: string;
  onOpenFile: (path: string) => void;
  /** Opens a file next to the current document instead of replacing it. */
  onOpenBeside: (path: string) => void;
  /** Opens the entry's BibTeX source at its definition. */
  onEditEntry: (item: LibraryItem) => void;
  /** Inserts a citation at the cursor of the document being written. */
  onCite: (item: LibraryItem) => void;
  /** Shows a PDF in the file tree. */
  onRevealFile?: (path: string) => void;
  /** Starts a new document, offered when the library has no manuscript to check against. */
  onNewDocument?: () => void;
  /** Opens Settings on the Library tab (e.g. to configure OpenAlex / Semantic Scholar API keys). */
  onOpenSettings?: () => void;
  /** Sends a discovered paper prompt to Glossa Agent for structured quick reading. */
  onAskAgent?: (prompt: string) => void;
  /** A dialog asked for from elsewhere, e.g. the command palette; `nonce` repeats a request. */
  openRequest?: {
    dialog?: "discover" | "health" | "feeds" | "zotero";
    focus?: string;
    /** Show only the papers in this literature folder. */
    folder?: string;
    nonce: number;
  } | null;
};

const CITE_KEYS = "Mod+Enter";

function storedSortOrder(): LibrarySortOrder {
  try {
    return parseSortOrder(appStorage.getItem(LIBRARY_SORT_STORAGE_KEY));
  } catch {
    return "added";
  }
}

export function LibrarySidebarPanel({
  projectPath,
  library: controller,
  selectedFile,
  onOpenFile,
  onOpenBeside,
  onEditEntry,
  onCite,
  onRevealFile,
  onNewDocument,
  onOpenSettings,
  onAskAgent,
  openRequest,
}: Props) {
  const { t } = useI18n();
  const { library, busy, manualAdd, tracking } = controller;
  const [filter, setFilter] = useState<LibraryFilter>(EMPTY_FILTER);
  const { query, status, tag = null, collection = null, folder = null } = filter;
  const [searchMode, setSearchMode] = useState<SearchMode>("keywords");
  const fullText = searchMode === "fulltext";
  const semantic = searchMode === "semantic";
  /** Semantic results for the query they were asked for, best first. */
  const [ranked, setRanked] = useState<{ query: string; keys: string[] } | null>(null);
  const [order, setOrder] = useState(storedSortOrder);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; item: LibraryItem } | null>(null);
  const [panelMenu, setPanelMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);
  const [removing, setRemoving] = useState<LibraryItem | null>(null);
  const [tagging, setTagging] = useState<LibraryItem | null>(null);
  const [filing, setFiling] = useState<LibraryItem | null>(null);
  const [network, setNetwork] = useState<LibraryItem | null>(null);
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [feedsOpen, setFeedsOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const [zoteroOpen, setZoteroOpen] = useState(false);
  const [naming, setNaming] = useState(false);
  const [searches, setSearches] = useState<SavedSearch[]>(() =>
    projectPath ? storedSearches(projectPath) : [],
  );
  useEffect(() => {
    setSearches(projectPath ? storedSearches(projectPath) : []);
    setFilter(EMPTY_FILTER);
  }, [projectPath]);
  useEffect(
    () => onStorageRefreshed(LIBRARY_SORT_STORAGE_KEY, () => setOrder(storedSortOrder())),
    [],
  );
  useEffect(
    () =>
      onStorageRefreshed("glossa-library-searches-v1:", () =>
        setSearches(projectPath ? storedSearches(projectPath) : []),
      ),
    [projectPath],
  );
  useEffect(() => {
    if (openRequest?.dialog === "discover") setDiscoverOpen(true);
    if (openRequest?.dialog === "health") setHealthOpen(true);
    if (openRequest?.dialog === "feeds") setFeedsOpen(true);
    if (openRequest?.dialog === "zotero") setZoteroOpen(true);
    if (openRequest?.folder) setFilter({ ...EMPTY_FILTER, folder: openRequest.folder });
    const key = openRequest?.focus;
    if (!key) return;
    // Show the paper whatever the list was filtered to, and move to its row.
    setFilter(EMPTY_FILTER);
    setActiveKey(key);
    requestAnimationFrame(() => {
      if (!list.current) return;
      listRows(list.current)
        .find((row) => row.dataset.key === key)
        ?.focus();
    });
  }, [openRequest]);
  const searchInput = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const useFullText = fullText && controller.fullTextIndexed;
  const visible = useMemo(() => {
    if (semantic && ranked && ranked.query === filter.query) {
      // Ranked by meaning; the status, tag and collection filters still apply.
      const allowed = new Set(
        searchLibrary(library.items, { ...filter, query: "" }).map((item) => item.key),
      );
      const byKey = new Map(library.items.map((item) => [item.key, item]));
      return ranked.keys.flatMap((key) => (allowed.has(key) ? (byKey.get(key) ?? []) : []));
    }
    return searchLibrary(
      sortLibrary(library.items, order),
      semantic ? { ...filter, query: "" } : filter,
      useFullText ? controller.fullTextMatch : undefined,
    );
  }, [library.items, order, filter, semantic, ranked, useFullText, controller.fullTextMatch]);
  const freeTerms = useMemo(() => parseQuery(query).free, [query]);
  const collections = useMemo(() => libraryCollections(library.items), [library.items]);
  const active = visible.find((item) => item.key === activeKey);
  const citeKeys = shortcutLabel(CITE_KEYS);

  if (!projectPath) {
    return (
      <>
        <PanelHeader title={t("workbench.views.library")} />
        <PanelEmpty icon={<BooksIcon className="size-7" />} title={t("library.noProject")} />
      </>
    );
  }

  const importPdfs = () =>
    void choosePdfs(true).then((sources) => {
      if (sources.length) void controller.importSources(sources);
    });
  const attach = (item: LibraryItem) =>
    void choosePdfs(false).then(([source]) => {
      if (source) void controller.attach(item, source);
    });
  const writeNote = (item: LibraryItem) =>
    void controller.writeLiteratureNote(item).then((path) => path && onOpenBeside(path));
  const fullTextSnippetFor = (item: LibraryItem) => {
    const searchable = normalize(
      [item.key, item.title, item.authors.join(" "), item.year, item.venue, ...item.tags].join(" "),
    );
    // Explain only the matches that the metadata does not.
    if (freeTerms.every((term) => searchable.includes(term))) return undefined;
    return controller.fullTextSnippet(item, freeTerms) || undefined;
  };
  const setReadingStatus = (item: LibraryItem, value: ReadingStatus) =>
    void controller.update(item, { readstatus: value === "unread" ? "" : value });
  const setQuery = (value: string | ((current: string) => string)) =>
    setFilter((current) => ({
      ...current,
      query: typeof value === "function" ? value(current.query) : value,
    }));
  const setStatus = (value: ReadingStatus | "all") =>
    setFilter((current) => ({ ...current, status: value }));
  const setTag = (value: string | null) => setFilter((current) => ({ ...current, tag: value }));
  const setCollection = (value: string | null) =>
    setFilter((current) => ({ ...current, collection: value }));
  const toggleTag = (value: string) =>
    setTag(tag?.toLowerCase() === value.toLowerCase() ? null : value);
  const toggleCollectionFilter = (value: string) =>
    setCollection(collection?.toLowerCase() === value.toLowerCase() ? null : value);
  const changeSearchMode = (mode: SearchMode) => {
    if (mode === "fulltext" && !controller.fullTextIndexed) void controller.indexFullText();
    setRanked(null);
    setSearchMode(mode);
  };
  const sameFilter = (other: LibraryFilter) =>
    other.query === query &&
    other.status === status &&
    (other.tag ?? null) === tag &&
    (other.collection ?? null) === collection &&
    (other.folder ?? null) === folder;
  const activeSearch = searches.find((search) => sameFilter(search.filter));
  const placeMenu = (event: MouseEvent<HTMLButtonElement>, items: ContextMenuItem[]) => {
    const box = event.currentTarget.getBoundingClientRect();
    setPanelMenu({ x: box.left, y: box.bottom + 4, items });
  };
  const importBibliography = () =>
    void chooseBibliographyExport().then((path) => {
      if (path) void controller.importBibliography(path);
    });
  const openMoreMenu = (event: MouseEvent<HTMLButtonElement>) =>
    placeMenu(event, [
      {
        label: t("library.digest"),
        icon: <NotePencilIcon size={16} />,
        disabled: !!busy || library.items.length === 0,
        onClick: () => void controller.writeDigest().then((path) => path && onOpenFile(path)),
      },
      {
        label: t("library.importBibliography"),
        icon: <TrayArrowDownIcon size={16} />,
        separator: true,
        disabled: !!busy,
        onClick: importBibliography,
      },
      {
        label: t("library.zotero.sync"),
        icon: <ArrowsClockwiseIcon size={16} />,
        disabled: !!busy,
        onClick: () => {
          const config = projectPath ? storedZotero(projectPath) : null;
          if (config) void controller.syncZotero(config);
          else setZoteroOpen(true);
        },
      },
      {
        label: t("library.zotero.settings"),
        icon: <GearSixIcon size={16} />,
        onClick: () => setZoteroOpen(true),
      },
      {
        label: t("library.discover.title"),
        separator: true,
        icon: <CompassIcon size={16} />,
        onClick: () => setDiscoverOpen(true),
      },
      {
        label: t("library.feeds.title"),
        icon: <RssIcon size={16} />,
        onClick: () => setFeedsOpen(true),
      },
      {
        label: t("library.health.title"),
        icon: <FirstAidKitIcon size={16} />,
        disabled: !!busy || library.items.length === 0,
        onClick: () => setHealthOpen(true),
      },
      {
        label: t("library.checkTracking"),
        icon: <ShieldWarningIcon size={16} />,
        disabled: !!busy || library.items.length === 0,
        onClick: () => void controller.checkTracking(),
      },
      {
        label: t("library.rebuildIndex"),
        icon: <ArrowClockwiseIcon size={16} />,
        separator: true,
        disabled: !!busy || library.items.length === 0,
        onClick: () => {
          setSearchMode("fulltext");
          void controller.indexFullText(true);
        },
      },
    ]);
  const changeOrder = (value: LibrarySortOrder) => {
    setOrder(value);
    try {
      appStorage.setItem(LIBRARY_SORT_STORAGE_KEY, value);
    } catch {
      // The order still applies for this session.
    }
  };
  const openItem = (item: LibraryItem) => (item.file ? onOpenFile(item.file) : onEditEntry(item));
  const openMenu = (item: LibraryItem, x: number, y: number) => setMenu({ x, y, item });
  const clearFilters = () => setFilter(EMPTY_FILTER);
  const focusSearch = (typed = "") => {
    if (typed) setQuery((current) => current + typed);
    searchInput.current?.focus();
  };

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (semantic && event.key === "Enter" && query.trim()) {
      event.preventDefault();
      const asked = query;
      void controller.semanticSearch(asked).then((results) => {
        if (results) setRanked({ query: asked, keys: results.map((result) => result.key) });
      });
      return;
    }
    if (event.key === "Escape" && query) {
      event.preventDefault();
      setQuery("");
    }
    if (event.key !== "ArrowDown" || !list.current) return;
    const rows = listRows(list.current);
    const current = rows.find((row) => row.dataset.key === activeKey) ?? rows[0];
    if (!current) return;
    event.preventDefault();
    current.focus();
  };

  const onListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    const row = eventRow(event.target);
    if (!row) return;
    // ↑ on the first row returns to the search field.
    if (event.key === "ArrowUp" && listRows(event.currentTarget)[0] === row) {
      event.preventDefault();
      return focusSearch();
    }
    if (moveRowFocus(event)) return;
    const item = visible.find((candidate) => candidate.key === row.dataset.key);
    if (item && event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      return onCite(item);
    }
    if (item && isMenuKey(event)) {
      event.preventDefault();
      const box = row.getBoundingClientRect();
      return openMenu(item, box.left + 24, box.top + 24);
    }
    const typed = typedCharacter(event);
    if (typed === null) return;
    event.preventDefault();
    focusSearch(typed === "/" ? "" : typed);
  };

  const empty = library.items.length === 0 && library.unlinked.length === 0;
  const filtered = visible.length !== library.items.length;
  const count = filtered
    ? t("library.countFiltered", { shown: visible.length, total: library.items.length })
    : t("library.count", { count: library.items.length, s: library.items.length === 1 ? "" : "s" });

  return (
    <>
      <PanelHeader title={t("workbench.views.library")}>
        <LibrarySortMenu
          order={order}
          onChange={changeOrder}
          collections={collections}
          collection={collection}
          onCollection={setCollection}
          searches={searches.map((search) => search.name)}
          activeSearch={activeSearch?.name}
          onSearch={(name) => {
            const search = searches.find((candidate) => candidate.name === name);
            if (search) setFilter(search.filter);
          }}
          onSaveSearch={sameFilter(EMPTY_FILTER) ? undefined : () => setNaming(true)}
          onDeleteSearch={
            activeSearch && projectPath
              ? () =>
                  setSearches(saveSearch(projectPath, { name: activeSearch.name, filter: null }))
              : undefined
          }
        />
        <PanelAction label={t("library.discover.title")} onClick={() => setDiscoverOpen(true)}>
          <CompassIcon className="size-4" aria-hidden="true" />
        </PanelAction>
        <PanelAction label={t("library.importPdf")} disabled={!!busy} onClick={importPdfs}>
          <FileArrowDownIcon className="size-4" aria-hidden="true" />
        </PanelAction>
        <PanelAction
          label={t("library.addReference")}
          disabled={!!busy}
          onClick={() => controller.setManualAdd({})}
        >
          <PlusIcon className="size-4" aria-hidden="true" />
        </PanelAction>
        <PanelAction label={t("library.moreActions")} onClick={openMoreMenu}>
          <DotsThreeIcon className="size-4" aria-hidden="true" weight="bold" />
        </PanelAction>
      </PanelHeader>
      {busy && (
        <p
          role="status"
          className="motion-fade flex items-center gap-2 border-b border-border bg-surface-secondary px-3 py-1.5 text-xs text-muted"
        >
          <Spinner className="size-3.5 flex-shrink-0" />
          <span className="truncate">{busy}</span>
        </p>
      )}
      {empty ? (
        <PanelEmpty
          icon={<BooksIcon className="size-7" />}
          title={t("library.emptyTitle")}
          description={t("library.emptyDescription")}
        >
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              className="btn btn-sm btn-primary whitespace-nowrap"
              onClick={() => setDiscoverOpen(true)}
            >
              {t("library.discover.title")}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-secondary whitespace-nowrap"
              disabled={!!busy}
              onClick={importPdfs}
            >
              {t("library.importPdf")}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-secondary whitespace-nowrap"
              disabled={!!busy}
              onClick={() => controller.setManualAdd({})}
            >
              {t("library.addReference")}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-secondary whitespace-nowrap"
              disabled={!!busy}
              onClick={importBibliography}
            >
              {t("library.importBibliography")}
            </button>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">{t("library.emptyDrop")}</p>
        </PanelEmpty>
      ) : (
        <>
          <div className="space-y-1.5 border-b border-border px-3 py-2">
            <div className="relative">
              <MagnifyingGlassIcon
                aria-hidden="true"
                className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted"
              />
              <input
                ref={searchInput}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onSearchKeyDown}
                aria-label={t("library.search")}
                placeholder={t(
                  semantic
                    ? "library.semantic.placeholder"
                    : fullText
                      ? "library.searchFullText"
                      : "library.search",
                )}
                className="h-7 w-full rounded-md border border-border bg-background pl-7 pr-[76px] text-[13px] transition-colors duration-150 placeholder:text-muted-foreground focus:border-accent focus:outline-none"
              />
              <span className="absolute right-0.5 top-1/2 -translate-y-1/2">
                <SearchModeSwitch mode={searchMode} onChange={changeSearchMode} />
              </span>
            </div>
            <div className="flex items-center gap-0.5">
              {(["all", ...READING_STATUSES] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={status === value}
                  className={`whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs transition-colors duration-150 ${
                    status === value
                      ? "bg-accent-hover text-accent"
                      : "text-muted hover:bg-surface-secondary hover:text-foreground"
                  }`}
                  onClick={() => setStatus(value)}
                >
                  {t(`library.status.${value}`)}
                </button>
              ))}
              <span
                title={count}
                className="ml-auto flex-shrink-0 pl-1 text-[11px] tabular-nums text-muted-foreground"
              >
                <span className="sr-only">{count}</span>
                <span aria-hidden="true">
                  {filtered ? `${visible.length}/${library.items.length}` : library.items.length}
                </span>
              </span>
            </div>
            {(tag || collection || folder) && (
              <div className="motion-fade flex flex-wrap gap-1">
                {folder && (
                  <button
                    type="button"
                    aria-label={t("library.clearFolder", { folder })}
                    className="inline-flex max-w-full items-center gap-1 rounded-md bg-accent-hover px-1.5 py-0.5 text-[11px] text-accent transition-colors duration-150 hover:bg-accent/20"
                    onClick={() => setFilter((current) => ({ ...current, folder: null }))}
                  >
                    <FolderOpenIcon aria-hidden="true" className="size-3 flex-shrink-0" />
                    <span className="truncate">{folder}</span>
                    <XIcon aria-hidden="true" weight="bold" className="size-3 flex-shrink-0" />
                  </button>
                )}
                {collection && (
                  <button
                    type="button"
                    aria-label={t("library.clearCollection", { collection })}
                    className="inline-flex max-w-full items-center gap-1 rounded-md bg-accent-hover px-1.5 py-0.5 text-[11px] text-accent transition-colors duration-150 hover:bg-accent/20"
                    onClick={() => setCollection(null)}
                  >
                    <FolderSimpleIcon aria-hidden="true" className="size-3 flex-shrink-0" />
                    <span className="truncate">{collection}</span>
                    <XIcon aria-hidden="true" weight="bold" className="size-3 flex-shrink-0" />
                  </button>
                )}
                {tag && (
                  <button
                    type="button"
                    aria-label={t("library.clearTag", { tag })}
                    className="inline-flex max-w-full items-center gap-1 rounded-full bg-accent-hover py-0.5 pl-2 pr-1.5 text-[11px] text-accent transition-colors duration-150 hover:bg-accent/20"
                    onClick={() => setTag(null)}
                  >
                    <span className="truncate">#{tag}</span>
                    <XIcon aria-hidden="true" weight="bold" className="size-3 flex-shrink-0" />
                  </button>
                )}
              </div>
            )}
          </div>
          <ScrollArea className="min-h-0 flex-1" autoHide="leave">
            {/* biome-ignore lint/a11y/noStaticElementInteractions: keys bubble up from the rows, which are buttons. */}
            <div ref={list} onKeyDown={onListKeyDown}>
              {visible.length === 0 && library.items.length > 0 && (
                <div className="motion-fade px-4 py-6 text-center text-xs text-muted">
                  <p>{t("library.noMatch")}</p>
                  <button
                    type="button"
                    className="mt-2 text-accent hover:underline"
                    onClick={clearFilters}
                  >
                    {t("library.clearFilters")}
                  </button>
                </div>
              )}
              <ul aria-label={t("library.listLabel")}>
                {visible.map((item, index) => (
                  <LibraryRow
                    key={item.key}
                    item={item}
                    index={index}
                    active={item.key === active?.key}
                    tabbable={active ? item.key === active.key : index === 0}
                    open={!!item.file && item.file === selectedFile}
                    tag={tag}
                    busy={!!busy}
                    citeKeys={citeKeys}
                    retracted={tracking?.works[item.key]?.retracted}
                    snippet={useFullText && freeTerms.length ? fullTextSnippetFor(item) : undefined}
                    onSelect={(selected) => setActiveKey(selected.key)}
                    onOpen={openItem}
                    onOpenBeside={onOpenBeside}
                    onCite={onCite}
                    onStatus={setReadingStatus}
                    onTag={toggleTag}
                    onMenu={openMenu}
                  />
                ))}
              </ul>
              {library.unlinked.length > 0 && (
                <section>
                  <h3 className="section-label px-3 pb-1 pt-3">{t("library.unlinked")}</h3>
                  <ul>
                    {library.unlinked.map((path) => (
                      <li key={path} className="list-row flex h-7 items-center gap-1 pl-3 pr-1.5">
                        <button
                          type="button"
                          data-list-row
                          tabIndex={-1}
                          className="min-w-0 flex-1 truncate text-left text-[13px] outline-none focus-visible:text-accent"
                          title={path}
                          onClick={() => onOpenFile(path)}
                        >
                          {pathSync.basename(path)}
                        </button>
                        <PanelAction
                          label={t("library.identify")}
                          disabled={!!busy}
                          onClick={() => void controller.identify([path])}
                        >
                          <SparkleIcon className="size-4" aria-hidden="true" />
                        </PanelAction>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </ScrollArea>
          {active && (
            <LibraryDetails
              key={active.key}
              item={active}
              tag={tag}
              collection={collection}
              citeKeys={citeKeys}
              tracked={tracking?.works[active.key]}
              onOpenFile={onOpenFile}
              onCite={onCite}
              onAttach={attach}
              onTag={toggleTag}
              onCollection={toggleCollectionFilter}
              onMenu={openMenu}
            />
          )}
        </>
      )}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={libraryMenuItems(menu.item, {
            t,
            onCite,
            onOpenBeside,
            onAttach: attach,
            onStatus: setReadingStatus,
            onEditTags: setTagging,
            onEditCollections: setFiling,
            onLiteratureNote: writeNote,
            onCitationNetwork: setNetwork,
            onRevealFile,
            onEditEntry,
            onRemove: setRemoving,
          })}
          onClose={() => setMenu(null)}
        />
      )}
      {manualAdd && (
        <AddReferenceDialog
          initialQuery={manualAdd.query}
          onAdd={(reference) => void controller.add(reference, manualAdd.file)}
          onClose={() => controller.setManualAdd(null)}
        />
      )}
      {tagging && (
        <InputDialog
          title={t("library.editTags")}
          placeholder={t("library.tagsPlaceholder")}
          defaultValue={tagging.tags.join(", ")}
          onCancel={() => setTagging(null)}
          onConfirm={(value) => {
            setTagging(null);
            const tags = value
              .split(/[,;，；]/)
              .map((entry) => entry.trim())
              .filter(Boolean);
            void controller.update(tagging, { keywords: [...new Set(tags)].join(", ") });
          }}
        />
      )}
      {panelMenu && (
        <ContextMenu
          x={panelMenu.x}
          y={panelMenu.y}
          items={panelMenu.items}
          onClose={() => setPanelMenu(null)}
        />
      )}
      {filing && (
        <InputDialog
          title={t("library.editCollections")}
          placeholder={t("library.collectionsPlaceholder")}
          defaultValue={filing.collections.join(", ")}
          onCancel={() => setFiling(null)}
          onConfirm={(value) => {
            setFiling(null);
            const names = value
              .split(/[,;，；]/)
              .map((entry) => entry.trim())
              .filter(Boolean);
            void controller.update(filing, { groups: [...new Set(names)].join(", ") });
          }}
        />
      )}
      {naming && projectPath && (
        <InputDialog
          title={t("library.saveSearch")}
          placeholder={t("library.searchNamePlaceholder")}
          defaultValue={query || collection || tag || ""}
          onCancel={() => setNaming(false)}
          validator={(value) => (value.trim() ? null : t("library.searchNameRequired"))}
          onConfirm={(name) => {
            setNaming(false);
            setSearches(saveSearch(projectPath, { name, filter }));
          }}
        />
      )}
      {network && (
        <CitationNetworkDialog
          item={network}
          items={library.items}
          busy={!!busy}
          onAdd={(metadata) => void controller.add({ metadata })}
          onClose={() => setNetwork(null)}
        />
      )}
      {zoteroOpen && projectPath && (
        <ZoteroDialog
          projectPath={projectPath}
          onSync={(config) => void controller.syncZotero(config)}
          onClose={() => setZoteroOpen(false)}
        />
      )}
      {healthOpen && (
        <HealthDialog
          items={library.items}
          check={controller.checkHealth}
          onEditEntry={onEditEntry}
          onRemove={setRemoving}
          onReplace={controller.replaceWith}
          onNewDocument={onNewDocument}
          onClose={() => setHealthOpen(false)}
        />
      )}
      {discoverOpen && (
        <DiscoverDialog
          projectPath={projectPath ?? undefined}
          items={library.items}
          busy={!!busy}
          onAdd={(metadata, pdfUrl, tags) => controller.addOnline(metadata, pdfUrl, tags)}
          onAddBatch={(papers, tags) => controller.addOnlineBatch(papers, tags)}
          onAskAgent={
            onAskAgent
              ? (paper) => {
                  setDiscoverOpen(false);
                  const details = [
                    `Title: ${paper.metadata.title}`,
                    paper.metadata.authors.length
                      ? `Authors: ${paper.metadata.authors.slice(0, 8).join("; ")}`
                      : "",
                    paper.metadata.venue || paper.metadata.year
                      ? `Venue: ${[paper.metadata.venue, paper.metadata.year].filter(Boolean).join(" · ")}`
                      : "",
                    paper.metadata.url ? `URL: ${paper.metadata.url}` : "",
                    paper.abstract ? `Abstract:\n${paper.abstract}` : "",
                  ]
                    .filter(Boolean)
                    .join("\n");
                  onAskAgent(`${t("library.discover.aiQuickReadPrompt")}\n\n${details}`);
                }
              : undefined
          }
          onOpenSettings={
            onOpenSettings
              ? () => {
                  setDiscoverOpen(false);
                  onOpenSettings();
                }
              : undefined
          }
          onClose={() => setDiscoverOpen(false)}
        />
      )}
      {feedsOpen && projectPath && (
        <FeedsDialog
          projectPath={projectPath}
          items={library.items}
          busy={!!busy}
          onAdd={(metadata) => void controller.add({ metadata })}
          onClose={() => setFeedsOpen(false)}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={t("library.removeTitle")}
          message={t("library.removeMessage", { key: removing.key })}
          confirmLabel={t("common.remove")}
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            setRemoving(null);
            void controller.remove(removing);
          }}
        />
      )}
    </>
  );
}
