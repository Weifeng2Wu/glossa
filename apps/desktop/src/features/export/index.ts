"use client";

// Export feature — Markdown manuscripts to HTML, PDF and LaTeX with CSL-formatted citations.
// The dialog and citeproc load on first use.

import dynamic from "next/dynamic";

export const ExportDialog = dynamic(
  () => import("./components/export-dialog").then((module) => module.ExportDialog),
  { ssr: false },
);
export {
  CITATION_STYLES,
  isBuiltInStyle,
  storedStyle,
  storeStyle,
} from "./lib/styles";
export { useCitationPreview } from "./lib/use-citation-preview";
