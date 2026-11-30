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
import {
  convertLatexManuscript,
  type ExportFormat,
  type ExportRequest,
  type ExportResult,
  exportManuscript,
} from "../lib/export-manuscript";
import { frontMatter } from "../lib/render";
import { CITATION_STYLES, storedStyle, storeStyle } from "../lib/styles";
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

const TEMPLATE_ERRORS = [
  "TEMPLATE_NO_TEX",
  "TEMPLATE_TOO_LARGE",
  "TEMPLATE_INVALID_SOURCE",
  "EXPORT_TEMPLATE_DOCUMENT",
  "EXPORT_TEMPLATE_BODY",
] as const;

/**
 * Exports a Markdown manuscript as LaTeX, HTML or PDF, or moves a LaTeX manuscript into
 * another venue's template. Venue templates are the venue's own kit, imported by the user.
 */
export function ExportDialog({ onClose, ...request }: Props) {
  const { t } = useI18n();
  const { toast } = useToast();
  const titleId = useId();
  const templateId = useId();
  const isLatex = /\.tex$/i.test(request.filePath);
  const meta = isLatex ? {} : frontMatter(request.markdown).meta;
  const documentStyle = meta.csl;
  const documentTemplate = meta["latex-template"];
  const [style, setStyle] = useState(storedStyle);
  const [imported, setImported] = useState<string[]>([]);
  const candidates = [
    ...new Set([...imported, ...templateCandidates(request.projectFiles, request.filePath)]),
  ];
  const [template, setTemplate] = useState(() => {
    const stored = storedTemplate(request.projectPath);
    return candidates.includes(stored) ? stored : "";
  });
  const [running, setRunning] = useState<Action | "import" | null>(null);
  const selected = useRef<HTMLInputElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const panelRef = useModalDialog<HTMLDivElement>({
    onCancel: onClose,
    onConfirm: () => primary.current?.click(),
    initialFocus: isLatex || documentStyle ? primary : selected,
  });

  const errorText = (error: unknown) => {
    const message = String(error);
    const code = TEMPLATE_ERRORS.find((name) => message.includes(name));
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

  const run = async (action: Action) => {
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
        storeStyle(style);
        report(
          await exportManuscript(
            {
              ...request,
              style,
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

  const actions: readonly Action[] = isLatex ? ["convert"] : ["latex", "html", "pdf"];
  const primaryAction: Action = isLatex ? "convert" : "pdf";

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
        <div className="space-y-1.5 px-5 pt-3">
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
              : t("export.templateHint")}
          </p>
        </div>
        {!isLatex && (
          <fieldset className="space-y-0.5 px-5 py-3" disabled={!!documentStyle || !!running}>
            <legend className="section-label mb-1.5">{t("export.style")}</legend>
            {CITATION_STYLES.map((option) => (
              <label
                key={option.id}
                className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-[13px] hover:bg-surface-secondary has-[:disabled]:cursor-default has-[:disabled]:opacity-50"
              >
                <input
                  type="radio"
                  name="citation-style"
                  ref={style === option.id ? selected : undefined}
                  checked={style === option.id}
                  onChange={() => setStyle(option.id)}
                />
                {option.label}
              </label>
            ))}
            {documentStyle && (
              <p className="pt-1.5 text-[11px] leading-relaxed text-muted">
                {t("export.documentStyle", { style: documentStyle })}
              </p>
            )}
          </fieldset>
        )}
        <p className="px-5 py-3 text-[11px] leading-relaxed text-muted-foreground">
          {t(isLatex ? "export.convertHint" : "export.hint")}
        </p>
        <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
          <button type="button" className="btn btn-sm btn-secondary mr-auto" onClick={onClose}>
            {t("common.cancel")}
          </button>
          {actions.map((action) => (
            <button
              key={action}
              ref={action === primaryAction ? primary : undefined}
              type="button"
              disabled={!!running || (action === "convert" && !template)}
              className={`btn btn-sm flex items-center gap-1.5 disabled:opacity-50 ${action === primaryAction ? "btn-primary" : "btn-secondary"}`}
              onClick={() => void run(action)}
            >
              {running === action ? (
                <Spinner className="size-3.5" />
              ) : action === "pdf" ? (
                <FilePdfIcon aria-hidden="true" className="size-3.5" />
              ) : action === "latex" ? (
                <FileCodeIcon aria-hidden="true" className="size-3.5" />
              ) : action === "convert" ? (
                <ArrowsLeftRightIcon aria-hidden="true" className="size-3.5" />
              ) : (
                <FileHtmlIcon aria-hidden="true" className="size-3.5" />
              )}
              {t(`export.${action}`)}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
