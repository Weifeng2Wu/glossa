"use client";

import { ArrowsDownUpIcon, CheckIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/features/i18n";
import { moveRowFocus } from "@/lib/list-navigation";
import { LIBRARY_SORT_ORDERS, type LibrarySortOrder } from "../lib/library";

type Props = {
  order: LibrarySortOrder;
  onChange: (order: LibrarySortOrder) => void;
  /** Collections in use; the list can be narrowed to one. */
  collections?: readonly string[];
  collection?: string | null;
  onCollection?: (collection: string | null) => void;
  /** Saved searches by name, the active one, and what to do with them. */
  searches?: readonly string[];
  activeSearch?: string;
  onSearch?: (name: string) => void;
  onSaveSearch?: () => void;
  onDeleteSearch?: () => void;
};

const ROW =
  "list-row flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] outline-none focus-visible:bg-accent-hover disabled:opacity-40";

/** How the reference list is shown: its order, collection and saved searches, in one menu. */
export function LibrarySortMenu({
  order,
  onChange,
  collections = [],
  collection = null,
  onCollection,
  searches = [],
  activeSearch,
  onSearch,
  onSaveSearch,
  onDeleteSearch,
}: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const label = t("library.sort.current", { order: t(`library.sort.${order}`) });
  const filtered = order !== "added" || !!collection || !!activeSearch;

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const dismiss = (event: PointerEvent) => {
      const inside = (element: HTMLElement | null) =>
        event.target instanceof Node && element?.contains(event.target);
      if (!inside(menu.current) && !inside(trigger.current)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const choose = (action: () => void) => () => {
    action();
    close();
  };
  const radio = (key: string, checked: boolean, text: ReactNode, onClick: () => void) => (
    <button
      key={key}
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      tabIndex={-1}
      data-list-row
      className={ROW}
      onClick={choose(onClick)}
    >
      <CheckIcon
        aria-hidden="true"
        weight="bold"
        className={`size-3.5 flex-shrink-0 text-accent ${checked ? "" : "invisible"}`}
      />
      <span className="truncate">{text}</span>
    </button>
  );
  const heading = (text: string) => (
    <div className="section-label border-t border-border px-3 pb-1 pt-2 first:border-t-0 first:pt-1.5">
      {text}
    </div>
  );

  return (
    <div className="relative flex-shrink-0">
      <Tooltip label={collection ? t("library.collectionCurrent", { collection }) : label}>
        <button
          ref={trigger}
          type="button"
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={() => setOpen((shown) => !shown)}
          className={`flex size-6 items-center justify-center rounded-md transition-colors duration-150 ${
            open || filtered
              ? "bg-accent-hover text-accent"
              : "text-muted hover:bg-surface-secondary hover:text-foreground"
          }`}
        >
          <ArrowsDownUpIcon className="size-4" aria-hidden="true" />
        </button>
      </Tooltip>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label={t("library.collections")}
          className="motion-pop absolute right-0 top-full z-30 mt-1 max-h-[70vh] min-w-52 overflow-y-auto rounded-lg border border-border bg-background py-1 text-foreground shadow-2xl"
          onKeyDown={(event) => {
            if (moveRowFocus(event)) return;
            if (event.key !== "Escape" && event.key !== "Tab") return;
            event.preventDefault();
            event.stopPropagation();
            close();
          }}
        >
          {heading(t("library.sort.label"))}
          {LIBRARY_SORT_ORDERS.map((value) =>
            radio(value, value === order, t(`library.sort.${value}`), () => onChange(value)),
          )}
          {onCollection && collections.length > 0 && (
            <>
              {heading(t("library.collectionsHeading"))}
              {radio("all", !collection, t("library.allReferences"), () => onCollection(null))}
              {collections.map((name) =>
                radio(`c:${name}`, collection?.toLowerCase() === name.toLowerCase(), name, () =>
                  onCollection(name),
                ),
              )}
            </>
          )}
          {onSearch && (searches.length > 0 || onSaveSearch) && (
            <>
              {heading(t("library.savedSearches"))}
              {searches.map((name) =>
                radio(`s:${name}`, name === activeSearch, name, () => onSearch(name)),
              )}
              {onSaveSearch && (
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  data-list-row
                  className={ROW}
                  disabled={!!activeSearch}
                  onClick={choose(onSaveSearch)}
                >
                  <PlusIcon aria-hidden="true" className="size-3.5 flex-shrink-0" />
                  {t("library.saveSearch")}
                </button>
              )}
              {activeSearch && onDeleteSearch && (
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  data-list-row
                  className={`${ROW} text-error`}
                  onClick={choose(onDeleteSearch)}
                >
                  <TrashIcon aria-hidden="true" className="size-3.5 flex-shrink-0" />
                  {t("library.deleteSearch", { name: activeSearch })}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
