"use client";

import { CheckIcon } from "@phosphor-icons/react";
import { useI18n } from "@/features/i18n";
import { THEMES, type ThemeDefinition, type ThemeMode, themeLabel } from "../lib/theme";

const MODES: readonly ThemeMode[] = ["light", "dark"];

/** A miniature window in the theme's own colours: sidebar, two text lines and an accent button. */
function ThemePreview({ theme, selected }: { theme: ThemeDefinition; selected: boolean }) {
  const [background, surface, accent] = theme.swatch;
  return (
    <span
      aria-hidden="true"
      className={`relative block aspect-[16/10] w-full overflow-hidden rounded-lg border transition-[border-color,box-shadow] duration-150 group-focus-visible:ring-2 group-focus-visible:ring-accent ${
        selected
          ? "border-accent ring-2 ring-accent/30"
          : "border-border group-hover:border-border-dark"
      }`}
      style={{ backgroundColor: background }}
    >
      <span className="absolute inset-y-0 left-0 w-[24%]" style={{ backgroundColor: surface }} />
      <span
        className="absolute left-[6%] top-[16%] h-[7%] w-[12%] rounded-full"
        style={{ backgroundColor: accent }}
      />
      <span
        className="absolute left-[32%] right-[10%] top-[18%] h-[9%] rounded-sm"
        style={{ backgroundColor: surface }}
      />
      <span
        className="absolute left-[32%] right-[28%] top-[36%] h-[9%] rounded-sm"
        style={{ backgroundColor: surface }}
      />
      <span
        className="absolute bottom-[16%] left-[32%] h-[16%] w-[26%] rounded"
        style={{ backgroundColor: accent }}
      />
      {selected && (
        <span className="absolute right-1.5 top-1.5 flex size-4 items-center justify-center rounded-full bg-accent text-accent-foreground shadow-sm">
          <CheckIcon className="size-2.5" weight="bold" />
        </span>
      )}
    </span>
  );
}

export function ThemeGrid({
  theme,
  onSelect,
  label,
}: {
  theme: string | undefined;
  onSelect: (identifier: string) => void;
  label: string;
}) {
  const { t } = useI18n();
  return (
    <fieldset aria-label={label} className="min-w-0 space-y-4">
      {MODES.map((mode) => (
        <div key={mode} className="space-y-2.5">
          <p className="section-label">
            {t(mode === "light" ? "settings.general.themeLight" : "settings.general.themeDark")}
          </p>
          <div className="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-4 lg:grid-cols-6">
            {THEMES.filter((option) => option.mode === mode).map((option) => {
              const selected = theme === option.id;
              const name = themeLabel(option, t);
              return (
                <button
                  type="button"
                  key={option.id}
                  aria-label={name}
                  aria-pressed={selected}
                  onClick={() => onSelect(option.id)}
                  className="group flex min-w-0 flex-col gap-1.5 text-left focus-visible:outline-none"
                >
                  <ThemePreview theme={option} selected={selected} />
                  <span
                    title={name}
                    className={`block truncate text-xs ${
                      selected ? "font-medium text-foreground" : "text-foreground-secondary"
                    }`}
                  >
                    {name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </fieldset>
  );
}
