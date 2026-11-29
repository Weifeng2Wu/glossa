"use client";

import { BrainIcon, FileTextIcon, TextAaIcon } from "@phosphor-icons/react";
import { motion, useReducedMotion } from "framer-motion";
import { useId } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/features/i18n";

export const SEARCH_MODES = ["keywords", "fulltext", "semantic"] as const;
export type SearchMode = (typeof SEARCH_MODES)[number];

const ICONS = { keywords: TextAaIcon, fulltext: FileTextIcon, semantic: BrainIcon } as const;

/** What the library search matches: metadata words, PDF text, or meaning. One at a time. */
export function SearchModeSwitch({
  mode,
  onChange,
}: {
  mode: SearchMode;
  onChange: (mode: SearchMode) => void;
}) {
  const { t } = useI18n();
  const indicator = `library-search-mode-${useId()}`;
  const reducedMotion = useReducedMotion();
  return (
    <fieldset
      aria-label={t("library.searchMode.label")}
      className="flex rounded-md bg-surface-secondary p-0.5"
    >
      {SEARCH_MODES.map((value) => {
        const Icon = ICONS[value];
        const label = t(`library.searchMode.${value}`);
        return (
          <Tooltip key={value} label={label}>
            <button
              type="button"
              aria-label={label}
              aria-pressed={mode === value}
              className={`relative flex size-5 items-center justify-center rounded transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-accent ${
                mode === value ? "text-accent" : "text-muted hover:text-foreground"
              }`}
              onClick={() => onChange(value)}
            >
              {mode === value && (
                <motion.span
                  layoutId={indicator}
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 520, damping: 42 }
                  }
                  className="absolute inset-0 rounded border border-border bg-background shadow-sm"
                />
              )}
              <Icon className="relative size-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
        );
      })}
    </fieldset>
  );
}
