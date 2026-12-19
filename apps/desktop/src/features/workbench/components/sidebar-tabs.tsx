"use client";

import {
  BooksIcon,
  FilesIcon,
  GitBranchIcon,
  LightbulbIcon,
  ListBulletsIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import { motion } from "framer-motion";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/features/i18n";

export const SIDEBAR_VIEWS = ["files", "search", "outline", "library", "ideas", "git"] as const;
export type SidebarView = (typeof SIDEBAR_VIEWS)[number];

const VIEW_ICONS: Record<SidebarView, typeof FilesIcon> = {
  files: FilesIcon,
  search: MagnifyingGlassIcon,
  outline: ListBulletsIcon,
  library: BooksIcon,
  ideas: LightbulbIcon,
  git: GitBranchIcon,
};

/**
 * The sidebar's own view switcher: a segmented control at the top of the sidebar.
 * The current tab always shows its label; the others share the rest of the row as icons,
 * and are labelled too once the sidebar is wide (the parent must be an `@container`).
 */
export function SidebarTabs({
  view,
  onSelect,
  keys,
  gitChanges,
  reducedMotion,
}: {
  view: SidebarView;
  onSelect: (view: SidebarView) => void;
  /** Shortcut labels for the views that have one. */
  keys: Partial<Record<SidebarView, string>>;
  gitChanges: number;
  reducedMotion: boolean;
}) {
  const { t } = useI18n();
  return (
    <nav
      aria-label={t("workbench.rail")}
      className="flex items-center gap-0.5 rounded-lg bg-surface-secondary p-0.5"
    >
      {SIDEBAR_VIEWS.map((id) => {
        const Icon = VIEW_ICONS[id];
        const active = view === id;
        const label = t(`workbench.views.${id}`);
        const badge = id === "git" && gitChanges > 0 ? gitChanges : 0;
        return (
          <Tooltip
            key={id}
            label={label}
            keys={keys[id]}
            className={active ? "flex flex-none" : "flex min-w-0 flex-1"}
          >
            <button
              type="button"
              aria-label={label}
              aria-pressed={active}
              onClick={() => onSelect(id)}
              className={`relative flex h-7 items-center justify-center gap-1.5 rounded-md text-xs transition-colors duration-150 ${
                active
                  ? "flex-none px-2.5 font-medium text-foreground"
                  : "min-w-0 flex-1 px-1.5 text-muted hover:text-foreground"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="sidebar-tab-indicator"
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 520, damping: 42 }
                  }
                  className="absolute inset-0 rounded-md bg-background shadow-sm"
                />
              )}
              <Icon
                weight={active ? "fill" : "regular"}
                className={`relative size-3.5 shrink-0 ${active ? "text-accent" : ""}`}
                aria-hidden="true"
              />
              <span className={`relative truncate ${active ? "" : "hidden @[22rem]:inline"}`}>
                {label}
              </span>
              {badge > 0 && (
                <span className="relative min-w-4 rounded-full bg-accent px-1 text-center text-[10px] font-medium leading-4 text-accent-foreground">
                  {badge > 99 ? "99+" : badge}
                </span>
              )}
            </button>
          </Tooltip>
        );
      })}
    </nav>
  );
}
