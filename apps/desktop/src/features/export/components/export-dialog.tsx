"use client";

import { FileCodeIcon, FileHtmlIcon, FilePdfIcon } from "@phosphor-icons/react";
import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { useModalDialog } from "@/components/ui/use-modal-dialog";
import { useI18n } from "@/features/i18n";
import { type ExportFormat, type ExportRequest, exportManuscript } from "../lib/export-manuscript";
import { frontMatter } from "../lib/render";
import { CITATION_STYLES, storedStyle, storeStyle } from "../lib/styles";

type Props = Omit<ExportRequest, "style" | "referencesTitle"> & { onClose: () => void };

/** Exports a Markdown manuscript as HTML or PDF with citations in a chosen CSL style. */
export function ExportDialog({ onClose, ...request }: Props) {
  const { t } = useI18n();
  const { toast } = useToast();
  const titleId = useId();
  const [style, setStyle] = useState(storedStyle);
  const [running, setRunning] = useState<ExportFormat | null>(null);
  const documentStyle = frontMatter(request.markdown).meta.csl;
  const selected = useRef<HTMLInputElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const panelRef = useModalDialog<HTMLDivElement>({
    onCancel: onClose,
    onConfirm: () => primary.current?.click(),
    initialFocus: documentStyle ? primary : selected,
  });

  const run = async (format: ExportFormat) => {
    setRunning(format);
    storeStyle(style);
    try {
      const result = await exportManuscript(
        { ...request, style, referencesTitle: t("export.references") },
        format,
      );
      if (result.missing.length)
        toast(t("export.missingCitations", { keys: result.missing.join(", ") }), "info");
      if (result.path) toast(t("export.saved", { path: result.path }), "success");
      onClose();
    } catch (error) {
      toast(t("export.failed", { error: String(error) }), "error");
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
        className="motion-pop relative z-10 mx-4 w-full max-w-sm rounded-lg border border-border bg-background text-foreground shadow-2xl"
      >
        <div className="border-b border-border px-5 py-4">
          <h3 id={titleId} className="text-sm font-medium">
            {t("export.title")}
          </h3>
        </div>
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
        <p className="px-5 pb-3 text-[11px] leading-relaxed text-muted-foreground">
          {t("export.hint")}
        </p>
        <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
          <button type="button" className="btn btn-sm btn-secondary mr-auto" onClick={onClose}>
            {t("common.cancel")}
          </button>
          {(["latex", "html", "pdf"] as const).map((format) => (
            <button
              key={format}
              ref={format === "pdf" ? primary : undefined}
              type="button"
              disabled={!!running}
              className={`btn btn-sm flex items-center gap-1.5 disabled:opacity-50 ${format === "pdf" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => void run(format)}
            >
              {running === format ? (
                <Spinner className="size-3.5" />
              ) : format === "pdf" ? (
                <FilePdfIcon aria-hidden="true" className="size-3.5" />
              ) : format === "latex" ? (
                <FileCodeIcon aria-hidden="true" className="size-3.5" />
              ) : (
                <FileHtmlIcon aria-hidden="true" className="size-3.5" />
              )}
              {t(`export.${format}`)}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
