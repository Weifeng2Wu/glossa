"use client";

import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useState } from "react";
import {
  type BibliographyRecord,
  parseBibliographyRecords,
} from "@/features/editor/lib/bibliography";
import { pathSync } from "@/lib/path";
import { replaceCitations } from "./citations";
import type { CitationPreview } from "./preview";
import { frontMatter } from "./render";
import {
  builtInStyleXml,
  fetchAsset,
  isBuiltInStyle,
  loadCitationStyle,
  storedStyle,
} from "./styles";

type Args = {
  projectPath: string;
  /** Project-relative `.bib` files. */
  bibliographies: readonly string[];
  /** Changes whenever the bibliographies' content does. */
  revision: string;
  markdown: string;
  enabled: boolean;
};

/**
 * Formatted citations for a draft's live preview. citeproc loads on first use; the work runs
 * a moment after typing stops. `transform` rewrites a text run; `bibliography` lists the
 * cited works as plain text.
 */
export function useCitationPreview({
  projectPath,
  bibliographies,
  revision,
  markdown,
  enabled,
}: Args) {
  const [records, setRecords] = useState<BibliographyRecord[]>([]);
  const [preview, setPreview] = useState<CitationPreview | null>(null);
  const key = [...bibliographies].sort().join("\n");
  // A new request whenever the files or their content change.
  const request = useMemo(() => ({ paths: key ? key.split("\n") : [], revision }), [key, revision]);

  useEffect(() => {
    if (!enabled || !request.paths.length) return setRecords([]);
    let current = true;
    void Promise.all(
      request.paths.map((path) =>
        invoke<string>("read_file", { path: pathSync.join(projectPath, path) }).catch(() => ""),
      ),
    ).then((texts) => {
      if (current) setRecords(texts.flatMap((text) => parseBibliographyRecords(text)));
    });
    return () => {
      current = false;
    };
  }, [enabled, projectPath, request]);

  const csl = frontMatter(markdown).meta.csl?.replace(/\.csl$/i, "");
  const styleId = csl && isBuiltInStyle(csl) ? csl : storedStyle();

  useEffect(() => {
    if (!enabled || !records.length || !/\[[^\]\n]*@/.test(markdown)) return setPreview(null);
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const [{ citationPreview }, style] = await Promise.all([
          import("./preview"),
          builtInStyleXml(styleId).then((xml) => loadCitationStyle(xml, fetchAsset)),
        ]);
        if (current) setPreview(citationPreview(markdown, records, style));
      } catch {
        if (current) setPreview(null);
      }
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [enabled, records, markdown, styleId]);

  const citations = preview?.citations;
  const transform = useMemo(
    () => (citations?.size ? (text: string) => replaceCitations(text, citations) : undefined),
    [citations],
  );
  return { transform, bibliography: preview?.bibliography ?? [] };
}
