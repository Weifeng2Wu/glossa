import { WarningCircleIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useI18n } from "../i18n";
import { errorText } from "../lib/errors";
import { Button } from "./button";

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon" aria-hidden="true">
        {icon}
      </span>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="empty" role="alert">
      <span className="empty-icon danger" aria-hidden="true">
        <WarningCircleIcon size={22} />
      </span>
      <h3>{t("errorLoadTitle")}</h3>
      <p>{errorText(t, error)}</p>
      {onRetry && <Button onClick={onRetry}>{t("retry")}</Button>}
    </div>
  );
}

export function Skeleton({ width, height = 14 }: { width?: number | string; height?: number }) {
  return <span className="skeleton" style={{ width, height }} aria-hidden="true" />;
}

export function Meter({ value, max, label }: { value: number; max: number | null; label: string }) {
  const ratio = max && max > 0 ? Math.min(1, value / max) : 0;
  const tone = ratio >= 0.9 ? "danger" : ratio >= 0.75 ? "warn" : "ok";
  return (
    // biome-ignore lint/a11y/useSemanticElements: a native <meter> cannot be themed consistently across browsers.
    <div
      className={`meter meter-${tone}`}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max ?? value}
      aria-valuenow={value}
    >
      <span style={{ width: max ? `${Math.max(ratio * 100, value > 0 ? 1.5 : 0)}%` : "0%" }} />
    </div>
  );
}

export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "ok" | "accent" | "danger";
  children: ReactNode;
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}
