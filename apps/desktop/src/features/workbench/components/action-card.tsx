"use client";

import type { CSSProperties, ReactNode } from "react";

/** A large, labelled entry point on the welcome and start pages. */
export function ActionCard({
  icon,
  label,
  description,
  keys,
  onClick,
  primary = false,
  tour,
  index,
}: {
  icon: ReactNode;
  label: string;
  description?: string;
  keys?: string;
  onClick: () => void;
  /** The one action the page is for: a solid accent icon. */
  primary?: boolean;
  tour?: string;
  /** Position in a staggered entrance. */
  index?: number;
}) {
  return (
    <button
      type="button"
      data-tour={tour}
      onClick={onClick}
      style={index === undefined ? undefined : ({ "--i": index } as CSSProperties)}
      className={`group flex min-w-0 flex-col items-start gap-3 rounded-xl border border-border bg-surface p-4 text-left transition-colors duration-150 hover:border-border-dark hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        index === undefined ? "" : "motion-stagger"
      }`}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <span
          className={`flex size-8 flex-shrink-0 items-center justify-center rounded-lg ${
            primary ? "bg-accent text-accent-foreground" : "bg-accent/10 text-accent"
          }`}
        >
          {icon}
        </span>
        {keys && <kbd className="kbd-quiet flex-shrink-0">{keys}</kbd>}
      </span>
      <span className="block w-full min-w-0">
        <span className="block truncate text-[13px] font-medium text-foreground">{label}</span>
        {description && (
          <span className="mt-0.5 block truncate text-xs text-muted">{description}</span>
        )}
      </span>
    </button>
  );
}
