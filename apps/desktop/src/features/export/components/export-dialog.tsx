"use client";

import {
  ArrowsLeftRightIcon,
  FileCodeIcon,
  FileHtmlIcon,
  FilePdfIcon,
  FolderPlusIcon,
} from "@phosphor-icons/react";
import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { useModalDialog } from "@/components/ui/use-modal-dialog";
import { useI18n } from "@/features/i18n";
import { pathSync } from "@/lib/path";
import {
  convertedPath,
  convertLatexManuscript,
  type ExportFormat,
  type ExportRequest,
  type ExportResult,
  exportManuscript,
  outputPath,
} from "../lib/export-manuscript";
import { frontMatter } from "../lib/render";
import { storedStyle } from "../lib/styles";
import {
  importTemplateFolder,
  storedTemplate,
  storeTemplate,
  templateCandidates,
} from "../lib/template-choice";

type Props = Omit<ExportRequest, "style" | "referencesTitle" | "latexTemplate"> & {
  onClose: () => void;
};

type Action = ExportFormat | "convert";

const FORMATS: readonly ExportFormat[] = ["pdf", "html", "latex"];

const ICONS = {
  pdf: FilePdfIcon,
  html: FileHtmlIcon,
  latex: FileCodeIcon,
  convert: ArrowsLeftRightIcon,
} as const;

const EXTENSIONS: Record<ExportFormat, string> = { pdf: "pdf", html: "html", latex: "tex" };

const EXPORT_ERRORS = [
  "TEMPLATE_NO_TEX",
  "TEMPLATE_TOO_LARGE",
  "TEMPLATE_INVALID_SOURCE",
  "EXPORT_TEMPLATE_DOCUMENT",
  "EXPORT_TEMPLATE_BODY",
  "EXPORT_PDF_LOCKED",
  "EXPORT_PDF_TIMEOUT",
  "EXPORT_PDF_FAILED",
] as const;

/** Only WebView2 prints straight to a file; elsewhere PDF goes through the print dialog. */
const printsThroughDialog = () => !/Windows/i.test(navigator.userAgent);

/**
 * Exports a Markdown manuscript as PDF, HTML or LaTeX, or moves a LaTeX manuscript into
 * another venue's template. Only LaTeX has options here: the venue template. The citation
 * style for PDF and HTML is a preference, as in the preview.
 */
export function ExportDialog({ onClose, ...request }: Props) {
  const { t } = useI18n();
  const { toast } = useToast();
  const titleId = useId();
  const templateId = useId();
  const isLatex = /\.tex$/i.test(request.filePath);
  const meta = isLatex ? {} : frontMatter(request.markdown).meta;
  const documentTemplate = meta["latex-template"];
  const [format, setFormat] = useState<ExportFormat>("pdf");
  const [imported, setImported] = useState<string[]>([]);
  const candidates = [
    ...new Set([...imported, ...templateCandidates(request.projectFiles, request.filePath)]),
  ];
  const [template, setTemplate] = useState(() => {
    const stored = storedTemplate(request.projectPath);
    return candidates.includes(stored) ? stored : "";
  });
  const [running, setRunning] = useState<Action | "import" | null>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const panelRef = useModalDialog<HTMLDivElement>({
    onCancel: onClose,
    onConfirm: () => primary.current?.click(),
    initialFocus: primary,
  });

  const action: Action = isLatex ? "convert" : format;
  const usesTemplate = action === "convert" || action === "latex";
  const ActionIcon = ICONS[action];

  const destination =
    action === "convert"
      ? template && convertedPath(request.filePath, template)
      : action === "pdf" && printsThroughDialog()
        ? ""
        : outputPath(request.filePath, EXTENSIONS[action]);
  const note =
    action === "pdf" && printsThroughDialog()
      ? t("export.printDialog")
      : destination
        ? t("export.destination", { name: pathSync.basename(destination) })
        : "";

  const errorText = (error: unknown) => {
    const message = String(error);
    const code = EXPORT_ERRORS.find((name) => message.includes(name));
    return code ? t(`export.errors.${code}`) : message;
  };

  const report = (result: ExportResult) => {
    if (result.missing.length)
      toast(t("export.missingCitations", { keys: result.missing.join(", ") }), "info");
    if (result.uncopied?.length)
      toast(t("export.uncopied", { files: result.uncopied.join(", ") }), "info");
    if (result.packages?.length)
      toast(t("export.packages", { packages: result.packages.join(", ") }), "info");
    if (result.path) toast(t("export.saved", { path: result.path }), "success");
  };

  const run = async () => {
    setRunning(action);
    storeTemplate(request.projectPath, template);
    try {
      if (action === "convert") {
        report(
          await convertLatexManuscript({
            projectPath: request.projectPath,
            filePath: request.filePath,
            source: request.markdown,
            template,
            projectFiles: request.projectFiles,
          }),
        );
      } else {
        report(
          await exportManuscript(
            {
              ...request,
              // The style is a preference (Settings → Library); front matter overrides it.
              style: storedStyle(),
              referencesTitle: t("export.references"),
              latexTemplate: template || undefined,
            },
            action,
          ),
        );
      }
      onClose();
    } catch (error) {
      toast(t("export.failed", { error: errorText(error) }), "error");
    } finally {
      setRunning(null);
    }
  };

  const importTemplate = async () => {
    setRunning("import");
    try {
      const result = await importTemplateFolder(request.projectPath, t("export.importTemplate"));
      if (!result) return;
      setImported((previous) => [...result.templates, ...previous]);
      const first = result.templates[0];
      if (first) setTemplate(first);
      toast(t("export.templateImported", { path: result.directory }), "success");
    } catch (error) {
      toast(t("export.failed", { error: errorText(error) }), "error");
    } finally {
      setRunning(null);
    }
  };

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
        className="motion-pop relative z-10 mx-4 w-full max-w-md rounded-lg border border-border bg-background text-foreground shadow-2xl"
      >
        <div className="border-b border-border px-5 py-4">
          <h3 id={titleId} className="text-sm font-medium">
            {t(isLatex ? "export.convertTitle" : "export.title")}
          </h3>
        </div>
        <div className="space-y-4 px-5 py-4">
          {!isLatex && (
            <fieldset className="flex gap-0.5 rounded-lg bg-surface-secondary p-0.5">
              <legend className="sr-only">{t("export.format")}</legend>
              {FORMATS.map((option) => {
                const Icon = ICONS[option];
                const active = format === option;
                return (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={active}
                    disabled={!!running}
                    onClick={() => setFormat(option)}
                    className={`flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md text-xs transition-colors duration-150 ${
                      active
                        ? "bg-background font-medium text-foreground shadow-sm"
                        : "text-muted hover:text-foreground"
                    }`}
                  >
                    <Icon
                      aria-hidden="true"
                      weight={active ? "fill" : "regular"}
                      className={`size-3.5 ${active ? "text-accent" : ""}`}
                    />
                    {t(`export.${option}`)}
                  </button>
                );
              })}
            </fieldset>
          )}

          {usesTemplate && (
            <div className="space-y-1.5">
              <label htmlFor={templateId} className="section-label block">
                {t("export.template")}
              </label>
              <div className="flex items-center gap-2">
                <select
                  id={templateId}
                  className="settings-control min-w-0 flex-1"
                  value={documentTemplate ?? template}
                  disabled={!!documentTemplate || !!running}
                  onChange={(event) => setTemplate(event.target.value)}
                >
                  {documentTemplate ? (
                    <option value={documentTemplate}>{documentTemplate}</option>
                  ) : (
                    <option value="">
                      {t(isLatex ? "export.chooseTemplate" : "export.defaultTemplate")}
                    </option>
                  )}
                  {candidates.map((path) => (
                    <option key={path} value={path}>
                      {path}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary flex shrink-0 items-center gap-1.5 disabled:opacity-50"
                  disabled={!!running}
                  onClick={() => void importTemplate()}
                >
                  {running === "import" ? (
                    <Spinner className="size-3.5" />
                  ) : (
                    <FolderPlusIcon aria-hidden="true" className="size-3.5" />
                  )}
                  {t("export.importTemplate")}
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {documentTemplate
                  ? t("export.documentTemplate", { path: documentTemplate })
                  : t(isLatex ? "export.convertHint" : "export.templateHint")}
              </p>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 border-t border-border px-5 py-3">
          <p className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground" title={note}>
            {note}
          </p>
          <button type="button" className="btn btn-sm btn-secondary" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button
            ref={primary}
            type="button"
            disabled={!!running || (action === "convert" && !template)}
            className="btn btn-sm btn-primary flex items-center gap-1.5 disabled:opacity-50"
            onClick={() => void run()}
          >
            {running === action ? (
              <Spinner className="size-3.5" />
            ) : (
              <ActionIcon aria-hidden="true" className="size-3.5" />
            )}
            {t(action === "convert" ? "export.convert" : "export.run")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
