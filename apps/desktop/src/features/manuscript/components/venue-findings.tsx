"use client";

import { useI18n } from "@/features/i18n";
import {
  STATUS_ORDER,
  type VenueFinding,
  type VenueMessage,
  type VenueStatus,
} from "../lib/venue-checks";

const STATUS_CLASS: Record<VenueStatus, string> = {
  fail: "text-error",
  warn: "text-warning",
  manual: "text-info",
  pass: "text-success",
  skip: "text-muted",
};

type Props = {
  findings: readonly VenueFinding[];
  /** The open file; locations in it can be jumped to. */
  path: string;
  onGoToLine: (line: number) => void;
};

/** A venue check's findings: must-fix, warnings and manual checks open; passes and skips folded. */
export function VenueFindings({ findings, path, onGoToLine }: Props) {
  const { t } = useI18n();
  const message = (value: VenueMessage) =>
    "text" in value ? value.text : t(value.key, value.params);

  const row = (finding: VenueFinding) => (
    <li key={finding.id} className="space-y-0.5 rounded-md px-2 py-1.5 text-[13px]">
      <div className="flex items-baseline gap-2">
        <span
          className={`w-14 flex-shrink-0 text-[11px] font-medium ${STATUS_CLASS[finding.status]}`}
        >
          {t(`manuscript.venue.status.${finding.status}`)}
        </span>
        <span className="min-w-0 flex-1">{message(finding.title)}</span>
        {finding.location &&
          (finding.location.path === path ? (
            <button
              type="button"
              className="flex-shrink-0 text-[11px] tabular-nums text-muted-foreground hover:text-accent"
              onClick={() => finding.location && onGoToLine(finding.location.line)}
            >
              {t("manuscript.line", { line: finding.location.line })}
            </button>
          ) : (
            <span className="flex-shrink-0 text-[11px] tabular-nums text-muted-foreground">
              {`${finding.location.path}:${finding.location.line}`}
            </span>
          ))}
      </div>
      <div className="space-y-0.5 pl-16 text-[11px] leading-relaxed text-muted">
        {finding.detail.map((detail) => (
          <p key={message(detail)} className="break-words">
            {message(detail)}
          </p>
        ))}
        {finding.fix && finding.status !== "pass" && finding.status !== "skip" && (
          <p className="break-words text-foreground">
            {t("manuscript.venue.fixLabel", { fix: message(finding.fix) })}
          </p>
        )}
        {finding.source && finding.status !== "pass" && (
          <p className="break-words text-muted-foreground">
            {t("manuscript.venue.sourceLabel", { source: finding.source })}
          </p>
        )}
      </div>
    </li>
  );

  const by = (status: VenueStatus) => findings.filter((finding) => finding.status === status);
  const open = STATUS_ORDER.filter((status) => status !== "pass" && status !== "skip").flatMap(by);
  const folded = [...by("pass"), ...by("skip")];
  return (
    <div className="space-y-2">
      <p className="text-[11px] tabular-nums text-muted">
        {t("manuscript.venue.summary", {
          fail: by("fail").length,
          warn: by("warn").length,
          manual: by("manual").length,
          pass: by("pass").length,
          skip: by("skip").length,
        })}
      </p>
      {open.length > 0 && <ul className="-mx-2">{open.map(row)}</ul>}
      {folded.length > 0 && (
        <details>
          <summary className="cursor-pointer text-[11px] text-muted hover:text-foreground">
            {t("manuscript.venue.passedAndSkipped", { count: folded.length })}
          </summary>
          <ul className="-mx-2 mt-1">{folded.map(row)}</ul>
        </details>
      )}
    </div>
  );
}
