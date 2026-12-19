import { activeEditor, cursorSnapshot } from "@/features/editor/lib/active-editor";
import type { IdeaSource } from "./ideas";

const MAX_QUOTE = 600;

function trimQuote(text: string): string | undefined {
  const value = text.replace(/\s+\n/g, "\n").trim();
  if (!value) return undefined;
  return value.length > MAX_QUOTE ? `${value.slice(0, MAX_QUOTE).trimEnd()}…` : value;
}

/** The PDF page holding the selection, else the page that fills most of the window. */
function pdfPosition(root: Document): { page?: number; quote?: string } {
  const selection = root.getSelection();
  const anchor = selection?.anchorNode;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement;
  const selected = element?.closest("[data-pdf-page]");
  const text = selection?.toString() ?? "";
  if (selected && text.trim())
    return { page: Number(selected.getAttribute("data-pdf-page")) || undefined, quote: text };
  const height = root.defaultView?.innerHeight ?? 0;
  let best: { page: number; area: number } | undefined;
  for (const page of root.querySelectorAll("[data-pdf-page]")) {
    const box = page.getBoundingClientRect();
    const visible = Math.max(0, Math.min(box.bottom, height) - Math.max(box.top, 0));
    const number = Number(page.getAttribute("data-pdf-page"));
    if (visible > 0 && number > 0 && (!best || visible > best.area))
      best = { page: number, area: visible };
  }
  return { page: best?.page };
}

/**
 * Where the author is right now, taken when the capture box opens: the open document, the
 * line of the caret and any selected text, or the PDF page being read.
 */
export function captureContext(activePath: string | null | undefined): IdeaSource | undefined {
  if (!activePath) return undefined;
  if (/\.pdf$/i.test(activePath) && typeof document !== "undefined") {
    const { page, quote } = pdfPosition(document);
    return { path: activePath, page, quote: quote ? trimQuote(quote) : undefined };
  }
  const selection = activeEditor()?.selection?.();
  return {
    path: activePath,
    line: selection?.line ?? cursorSnapshot()?.line,
    quote: trimQuote(selection?.text ?? ""),
  };
}
