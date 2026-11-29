import { invoke } from "@tauri-apps/api/core";

export type TypstStatus = {
  available: boolean;
  path: string | null;
  version: string | null;
  /** Installed by the app rather than found on the system. */
  managed: boolean;
};

/** Typst documents compile with Typst instead of a TeX engine. */
export function isTypstFile(path: string | null | undefined): path is string {
  return !!path && /\.typ$/i.test(path);
}

/** The PDF a LaTeX or Typst source compiles to, beside it. */
export function compiledPdfPath(source: string): string {
  return source.replace(/\.(tex|typ)$/i, ".pdf");
}

export function detectTypst(): Promise<TypstStatus> {
  return invoke<TypstStatus>("typst_detect");
}

/** Downloads the pinned official Typst release into the app's data directory. */
export function installTypst(): Promise<TypstStatus> {
  return invoke<TypstStatus>("typst_install");
}
