"use client";

import { convertFileSrc } from "@tauri-apps/api/core";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Switch } from "@/components/ui/switch";
import { useModalDialog } from "@/components/ui/use-modal-dialog";
import { useI18n } from "@/features/i18n";
import { pathSync } from "@/lib/path";
import { checkManuscript } from "../lib/checks";
import {
  dailyProgress,
  MANUSCRIPT_EVENT,
  manuscriptSettings,
  updateManuscript,
} from "../lib/progress";

export type ManuscriptTab = "checks" | "progress";

type Props = {
  projectPath: string;
  path: string;
  text: string;
  language: "latex" | "markdown";
  /** Every project file, project-relative. */
  files: readonly string[];
  citationKeys: ReadonlySet<string>;
  /** Project-relative path of the compiled PDF, when there is one. */
  pdf?: string;
  initialTab?: ManuscriptTab;
  onGoToLine: (line: number) => void;
  onClose: () => void;
};

async function pageCount(projectPath: string, pdf: string): Promise<number | undefined> {
  const { pdfjs } = await import("react-pdf");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  const task = pdfjs.getDocument({ url: convertFileSrc(pathSync.join(projectPath, pdf), "asset") });
  try {
    return (await task.promise).numPages;
  } catch {
    return undefined;
  } finally {
    await task.destroy();
  }
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: number;
  onChange: (value?: number) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3">
      <label htmlFor={id} className="text-[13px]">
        {label}
      </label>
      <input
        id={id}
        type="number"
        min={0}
        inputMode="numeric"
        className="settings-control h-7 w-28 text-right tabular-nums"
        defaultValue={value ?? ""}
        onBlur={(event) => {
          const number = Number(event.target.value);
          onChange(Number.isFinite(number) && number > 0 ? Math.round(number) : undefined);
        }}
      />
    </div>
  );
}

/** Pre-submission checks, the figure and table inventory, and writing progress for one manuscript. */
export function ManuscriptDialog(props: Props) {
  const { projectPath, path, text, language, files, citationKeys, pdf, onGoToLine, onClose } =
    props;
  const { t, locale } = useI18n();
  const titleId = useId();
  const [tab, setTab] = useState<ManuscriptTab>(props.initialTab ?? "checks");
  const [settings, setSettings] = useState(() => manuscriptSettings(projectPath, path));
  const [pages, setPages] = useState<number>();
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useModalDialog<HTMLDivElement>({
    onCancel: onClose,
    initialFocus: closeRef,
  });
  const number = new Intl.NumberFormat(locale);

  useEffect(() => {
    const update = () => setSettings(manuscriptSettings(projectPath, path));
    window.addEventListener(MANUSCRIPT_EVENT, update);
    return () => window.removeEventListener(MANUSCRIPT_EVENT, update);
  }, [projectPath, path]);

  useEffect(() => {
    let current = true;
    if (pdf) void pageCount(projectPath, pdf).then((count) => current && setPages(count));
    return () => {
      current = false;
    };
  }, [projectPath, pdf]);

  const report = useMemo(
    () =>
      checkManuscript({
        path,
        text,
        language,
        files,
        citationKeys,
        wordLimit: settings.wordLimit,
        pageLimit: settings.pageLimit,
        anonymous: settings.anonymous,
        pages,
      }),
    [path, text, language, files, citationKeys, settings, pages],
  );
  const update = (change: Parameters<typeof updateManuscript>[2]) =>
    updateManuscript(projectPath, path, change);
  const days = dailyProgress(settings.history);
  const largest = Math.max(1, ...days.map((day) => Math.abs(day.written)));
  const goToLine = (line?: number) => {
    if (!line) return;
    onClose();
    onGoToLine(line);
  };

  const section = (title: string, children: ReactNode) => (
    <section className="space-y-2">
      <h4 className="section-label">{title}</h4>
      {children}
    </section>
  );

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("common.cancel")}
        className="absolute inset-0 cursor-default bg-black/45"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="motion-pop relative z-10 mx-4 flex max-h-[85vh] w-full max-w-2xl flex-col rounded-lg border border-border bg-background text-foreground shadow-2xl"
      >
        <div className="space-y-3 border-b border-border px-5 py-4">
          <h3 id={titleId} className="truncate text-sm font-medium">
            {t("manuscript.title", { file: pathSync.basename(path) })}
          </h3>
          <div className="flex items-center gap-1">
            {(["checks", "progress"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={tab === value}
                className={`rounded-md px-2 py-1 text-xs transition-colors duration-150 ${
                  tab === value
                    ? "bg-accent-hover text-accent"
                    : "text-muted hover:bg-surface-secondary hover:text-foreground"
                }`}
                onClick={() => setTab(value)}
              >
                {t(`manuscript.tabs.${value}`)}
              </button>
            ))}
            <span className="ml-auto text-[11px] tabular-nums text-muted-foreground">
              {t("manuscript.words", { count: number.format(report.words) })}
              {pages ? ` · ${t("manuscript.pages", { count: pages })}` : ""}
            </span>
          </div>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {tab === "checks" ? (
            <>
              {section(
                t("manuscript.limits"),
                <div className="space-y-2 rounded-md border border-border p-3">
                  <NumberField
                    key="wordLimit"
                    label={t("manuscript.wordLimit")}
                    value={settings.wordLimit}
                    onChange={(wordLimit) => update({ wordLimit })}
                  />
                  {language === "latex" && (
                    <NumberField
                      key="pageLimit"
                      label={t("manuscript.pageLimit")}
                      value={settings.pageLimit}
                      onChange={(pageLimit) => update({ pageLimit })}
                    />
                  )}
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[13px]">
                      {t("manuscript.anonymous")}
                      <span className="block text-[11px] text-muted">
                        {t("manuscript.anonymousDesc")}
                      </span>
                    </span>
                    <Switch
                      aria-label={t("manuscript.anonymous")}
                      checked={!!settings.anonymous}
                      onCheckedChange={(anonymous) => update({ anonymous })}
                    />
                  </div>
                </div>,
              )}
              {section(
                t("manuscript.issuesTitle", { count: report.issues.length }),
                report.issues.length === 0 ? (
                  <p className="text-xs text-muted">{t("manuscript.noIssues")}</p>
                ) : (
                  <ul className="-mx-2">
                    {report.issues.map((issue) => (
                      <li key={`${issue.kind}-${issue.line}-${issue.detail}`}>
                        <button
                          type="button"
                          disabled={!issue.line}
                          className="list-row flex w-full items-baseline gap-2 rounded-md px-2 py-1 text-left text-[13px] disabled:cursor-default"
                          onClick={() => goToLine(issue.line)}
                        >
                          <span className="min-w-0 flex-1">
                            {t(`manuscript.issues.${issue.kind}`, { detail: issue.detail })}
                          </span>
                          {issue.line && (
                            <span className="flex-shrink-0 text-[11px] tabular-nums text-muted-foreground">
                              {t("manuscript.line", { line: issue.line })}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                ),
              )}
              {section(
                t("manuscript.objects"),
                report.objects.length === 0 ? (
                  <p className="text-xs text-muted">{t("manuscript.noObjects")}</p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="text-muted">
                      <tr>
                        <th className="py-1 font-medium">{t("manuscript.object")}</th>
                        <th className="py-1 font-medium">{t("manuscript.label")}</th>
                        <th className="py-1 font-medium">{t("manuscript.caption")}</th>
                        <th className="py-1 text-right font-medium">
                          {t("manuscript.references")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.objects.map((object) => (
                        <tr
                          key={`${object.kind}-${object.number}`}
                          className="border-t border-border"
                        >
                          <td className="py-1 pr-2 whitespace-nowrap">
                            <button
                              type="button"
                              className="hover:text-accent"
                              onClick={() => goToLine(object.line)}
                            >
                              {t(`manuscript.kinds.${object.kind}`, { number: object.number })}
                            </button>
                          </td>
                          <td className="py-1 pr-2 font-mono text-[11px]">{object.label || "—"}</td>
                          <td
                            className="max-w-64 truncate py-1 pr-2"
                            title={[object.caption, ...object.files].filter(Boolean).join("\n")}
                          >
                            {object.caption || object.files.join(", ") || "—"}
                          </td>
                          <td
                            className={`py-1 text-right tabular-nums ${object.label && !object.references ? "text-warning" : ""}`}
                          >
                            {object.references}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ),
              )}
            </>
          ) : (
            <>
              {section(
                t("manuscript.goal"),
                <div className="space-y-2 rounded-md border border-border p-3">
                  <NumberField
                    key="goal"
                    label={t("manuscript.goalWords")}
                    value={settings.goal}
                    onChange={(goal) => update({ goal })}
                  />
                  {settings.goal && (
                    <div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-surface-tertiary">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{
                            width: `${Math.min(100, (report.words / settings.goal) * 100)}%`,
                          }}
                        />
                      </div>
                      <p className="mt-1 text-[11px] tabular-nums text-muted">
                        {t("manuscript.goalProgress", {
                          words: number.format(report.words),
                          goal: number.format(settings.goal),
                          percent: Math.round((report.words / settings.goal) * 100),
                        })}
                      </p>
                    </div>
                  )}
                </div>,
              )}
              {section(
                t("manuscript.history"),
                days.length === 0 ? (
                  <p className="text-xs text-muted">{t("manuscript.noHistory")}</p>
                ) : (
                  <ul className="space-y-1 text-xs tabular-nums">
                    {days.map((day) => (
                      <li
                        key={day.day}
                        className="grid grid-cols-[6.5rem_1fr_4.5rem_4rem] items-center gap-2"
                      >
                        <span className="text-muted">{day.day}</span>
                        <span className="h-1.5 rounded-full bg-surface-tertiary">
                          <span
                            className={`block h-full rounded-full ${day.written < 0 ? "bg-warning" : "bg-accent"}`}
                            style={{ width: `${(Math.abs(day.written) / largest) * 100}%` }}
                          />
                        </span>
                        <span className={`text-right ${day.written < 0 ? "text-warning" : ""}`}>
                          {day.written > 0 ? "+" : ""}
                          {number.format(day.written)}
                        </span>
                        <span className="text-right text-muted">{number.format(day.words)}</span>
                      </li>
                    ))}
                  </ul>
                ),
              )}
            </>
          )}
        </div>
        <div className="flex justify-end border-t border-border px-5 py-3">
          <button
            ref={closeRef}
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={onClose}
          >
            {t("common.close")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
