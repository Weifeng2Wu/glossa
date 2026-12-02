"use client";

import { MinusIcon, PlusIcon } from "@phosphor-icons/react";
import { type KeyboardEvent, type ReactNode, useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SettingsSection } from "@/components/ui/settings-section";
import { useI18n } from "@/features/i18n";
import type { SettingsItem } from "../lib/settings-search";

export function CategoryHeading({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  /** Controls aligned with the title, e.g. "Restore defaults". */
  actions?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

/** A titled group of rows. The title sits above one rounded list, like system settings. */
export function SectionCard({
  title,
  description,
  anchor,
  children,
}: {
  title: string;
  description?: string;
  anchor?: string;
  children: ReactNode;
}) {
  return (
    <SettingsSection title={title} description={description} anchor={anchor} variant="list">
      {children}
    </SettingsSection>
  );
}

interface RowText {
  label: string;
  description?: string;
  /** Indents a row that only applies while its parent switch is on. */
  nested?: boolean;
}

export function SettingRow({
  label,
  description,
  nested,
  htmlFor,
  descriptionId,
  children,
}: RowText & {
  /** Renders the label as a `<label>` for a native control. */
  htmlFor?: string;
  descriptionId?: string;
  children: ReactNode;
}) {
  const Label = htmlFor ? "label" : "span";
  return (
    <div
      className={`flex min-h-14 flex-col justify-between gap-3 py-3 pr-4 sm:flex-row sm:items-center sm:gap-6 ${nested ? "pl-10" : "pl-4"}`}
    >
      <div className="min-w-0">
        <Label htmlFor={htmlFor} className="block text-sm font-medium text-foreground">
          {label}
        </Label>
        {description && (
          <p id={descriptionId} className="mt-0.5 max-w-prose text-xs leading-relaxed text-muted">
            {description}
          </p>
        )}
      </div>
      <div className="max-w-full shrink-0 self-start sm:self-auto">{children}</div>
    </div>
  );
}

/** A searchable block that is not a label/control row, such as the theme picker. */
export function blockItem(id: string, terms: readonly string[], node: ReactNode): SettingsItem {
  return { id, terms, node: <div className="p-4">{node}</div> };
}

type Option = { value: string | number; label: string };

function SettingSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  options: readonly Option[];
}) {
  return (
    <Select value={String(value)} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="settings-control settings-select">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="settings-select-content">
        {options.map((option) => (
          <SelectItem key={option.value} value={String(option.value)}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A searchable row: its label and description are what the settings search matches. */
export function rowItem(id: string, text: RowText, control: ReactNode): SettingsItem {
  return {
    id,
    terms: [text.label, text.description ?? ""],
    node: <SettingRow {...text}>{control}</SettingRow>,
  };
}

/** A searchable dropdown row; option labels are searchable too. */
export function selectItem(
  id: string,
  text: RowText & {
    value: string | number;
    onChange: (value: string) => void;
    options: readonly Option[];
  },
): SettingsItem {
  const { value, onChange, options, ...row } = text;
  return {
    id,
    terms: [row.label, row.description ?? "", ...options.map((option) => option.label)],
    node: (
      <SettingRow {...row}>
        <SettingSelect label={row.label} value={value} onChange={onChange} options={options} />
      </SettingRow>
    ),
  };
}

function decimals(step: number) {
  return String(step).split(".")[1]?.length ?? 0;
}

/**
 * Typing only edits a draft; the value is clamped and saved on Enter or blur, so
 * entering "16" in a field with a minimum of 8 does not jump to 8 after the "1".
 */
export function NumberStepper({
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
  ariaLabel,
}: {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  ariaLabel: string;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (next: number) =>
    Number(Math.min(max, Math.max(min, Math.round(next / step) * step)).toFixed(decimals(step)));
  const set = (next: number) => {
    setDraft(null);
    const clamped = clamp(next);
    if (clamped !== value) onChange(clamped);
  };
  const commit = () => {
    if (draft === null) return;
    const parsed = Number.parseFloat(draft);
    if (Number.isNaN(parsed)) setDraft(null);
    else set(parsed);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") commit();
    else if (event.key === "Escape" && draft !== null) {
      // Discard the edit without closing the settings page.
      event.preventDefault();
      setDraft(null);
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      set(value + (event.key === "ArrowUp" ? step : -step));
    }
  };
  const button =
    "size-8 flex items-center justify-center text-muted hover:text-foreground hover:bg-accent-hover transition-colors disabled:pointer-events-none disabled:opacity-40";

  return (
    <div className="settings-number-stepper">
      <button
        type="button"
        disabled={value <= min}
        onClick={() => set(value - step)}
        className={`${button} border-r border-border`}
        aria-label={t("settings.decrease", { setting: ariaLabel })}
      >
        <MinusIcon className="size-3" aria-hidden="true" />
      </button>
      <input
        type="number"
        inputMode="decimal"
        aria-label={ariaLabel}
        min={min}
        max={max}
        step={step}
        value={draft ?? String(value)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
        className="w-12 h-8 text-sm tabular-nums text-center border-0 focus:outline-none focus:ring-0 bg-transparent text-foreground"
      />
      <button
        type="button"
        disabled={value >= max}
        onClick={() => set(value + step)}
        className={`${button} border-l border-border`}
        aria-label={t("settings.increase", { setting: ariaLabel })}
      >
        <PlusIcon className="size-3" aria-hidden="true" />
      </button>
      {unit && (
        <span className="text-xs text-muted-foreground px-2 border-l border-border bg-surface-secondary h-8 flex items-center">
          {unit}
        </span>
      )}
    </div>
  );
}
