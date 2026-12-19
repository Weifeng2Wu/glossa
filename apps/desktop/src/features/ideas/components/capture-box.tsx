"use client";

import { FilePdfIcon, FileTextIcon, LightbulbIcon, XIcon } from "@phosphor-icons/react";
import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/features/i18n";
import { captureDraft, setCaptureDraft } from "../lib/app-inbox";
import type { IdeaSource } from "../lib/ideas";

function basename(path: string) {
  return path.slice(path.replace(/\\/g, "/").lastIndexOf("/") + 1);
}

/**
 * The quick-capture box: opens over whatever is on screen, takes one idea and closes.
 * Enter saves, Shift+Enter starts a new line, Esc closes and keeps the text for next time.
 */
export function CaptureBox({
  source,
  inProject,
  onSave,
  onClose,
}: {
  /** Where the author was when the box opened; it can be removed before saving. */
  source?: IdeaSource;
  /** False when no project is open: the idea is kept on this device. */
  inProject: boolean;
  onSave: (text: string, source: IdeaSource | undefined) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [text, setText] = useState(captureDraft);
  const [withSource, setWithSource] = useState(Boolean(source));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();

  const close = () => {
    setCaptureDraft(text);
    onClose();
  };
  const save = async () => {
    const value = text.trim();
    if (!value || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(value, withSource ? source : undefined);
      setCaptureDraft("");
      onClose();
    } catch (reason) {
      setError(t("ideas.capture.failed", { error: String(reason) }));
      setSaving(false);
      field.current?.focus();
    }
  };

  const where = source
    ? source.page
      ? t("ideas.capture.atPage", { name: basename(source.path), page: source.page })
      : source.line
        ? t("ideas.capture.atLine", { name: basename(source.path), line: source.line })
        : basename(source.path)
    : "";
  const SourceIcon = source && /\.pdf$/i.test(source.path) ? FilePdfIcon : FileTextIcon;

  return createPortal(
    <div
      className="fixed inset-0 z-[10002] flex justify-center px-4 pt-[14vh]"
      role="dialog"
      aria-modal="true"
      aria-label={t("ideas.capture.title")}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("common.close")}
        className="motion-fade absolute inset-0 cursor-default bg-black/20"
        onClick={close}
      />
      <div className="motion-pop relative flex w-full max-w-lg flex-col self-start overflow-hidden rounded-lg border border-border bg-background shadow-2xl">
        <div className="flex items-start gap-2 px-3 pt-3">
          <LightbulbIcon className="mt-0.5 size-4 flex-shrink-0 text-accent" aria-hidden="true" />
          <textarea
            ref={field}
            // biome-ignore lint/a11y/noAutofocus: the box exists to be typed into at once.
            autoFocus
            value={text}
            rows={3}
            aria-label={t("ideas.capture.title")}
            aria-describedby={hintId}
            placeholder={t("ideas.capture.placeholder")}
            className="min-h-16 min-w-0 flex-1 resize-none bg-transparent text-sm leading-6 outline-none placeholder:text-muted-foreground"
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                close();
              } else if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void save();
              }
            }}
          />
        </div>
        {source && withSource && (
          <div className="px-3 pb-1 pl-9">
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-surface-secondary py-0.5 pr-1 pl-2 text-xs text-muted">
              <SourceIcon className="size-3.5 flex-shrink-0" aria-hidden="true" />
              <span className="min-w-0 truncate">
                {where}
                {source.quote && ` · “${source.quote.split("\n")[0]}”`}
              </span>
              <Tooltip label={t("ideas.capture.removeSource")}>
                <button
                  type="button"
                  className="toolbar-icon-button size-5"
                  aria-label={t("ideas.capture.removeSource")}
                  onClick={() => {
                    setWithSource(false);
                    field.current?.focus();
                  }}
                >
                  <XIcon className="size-3" aria-hidden="true" />
                </button>
              </Tooltip>
            </span>
          </div>
        )}
        {error && (
          <p role="alert" className="px-3 pb-1 pl-9 text-xs text-error">
            {error}
          </p>
        )}
        <div
          id={hintId}
          className="mt-1 flex items-center justify-between gap-3 border-t border-border px-3 py-1.5 text-[11px] text-muted"
        >
          <span className="truncate">
            {inProject ? t("ideas.capture.whereProject") : t("ideas.capture.whereDevice")}
          </span>
          <span className="flex-shrink-0">{t("ideas.capture.hint")}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
