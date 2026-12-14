"use client";

import { type ReactNode, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { useModalDialog } from "@/components/ui/use-modal-dialog";
import { useI18n } from "@/features/i18n";

type Props = {
  title: string;
  onClose: () => void;
  /** Controls under the title, such as tabs or a form. */
  toolbar?: ReactNode;
  footer?: ReactNode;
  /** `"wide"` expands the dialog for multi-column discovery and abstract previews. */
  size?: "default" | "wide";
  children: ReactNode;
};

/** The modal frame shared by the library's larger dialogs: title, scrolling body, footer. */
export function LibraryDialog({
  title,
  onClose,
  toolbar,
  footer,
  size = "default",
  children,
}: Props) {
  const { t } = useI18n();
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  // Focus moves in, Tab stays inside, Esc closes and focus returns to the opener.
  const panelRef = useModalDialog<HTMLDivElement>({ onCancel: onClose, initialFocus: closeRef });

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
        className={`motion-pop relative z-10 mx-4 flex w-full flex-col rounded-lg border border-border bg-background text-foreground shadow-2xl ${
          size === "wide" ? "max-h-[86vh] max-w-4xl" : "max-h-[80vh] max-w-2xl"
        }`}
      >
        <div className="space-y-3 border-b border-border px-5 py-4">
          <h3 id={titleId} className="text-sm font-medium">
            {title}
          </h3>
          {toolbar}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">{children}</div>
        <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
          {footer}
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
