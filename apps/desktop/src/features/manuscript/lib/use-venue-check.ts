import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { pathSync } from "@/lib/path";
import {
  checkVenue,
  hashText,
  loadLatexSource,
  type OfficialFile,
  officialFileNames,
  type VenueChecker,
  type VenueFinding,
} from "./venue-checks";

/** The venue format-check skills made by the venue checker factory, with their rules. */
export function useVenueCheckers() {
  const [checkers, setCheckers] = useState<VenueChecker[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    invoke<{ checkers: VenueChecker[] }>("agent_shared_skills", {
      request: { type: "venue_checkers" },
    })
      .then((result) => current && setCheckers(result.checkers))
      .catch((caught) => {
        if (!current) return;
        setCheckers([]);
        setError(String(caught));
      });
    return () => {
      current = false;
    };
  }, []);
  return { checkers, error };
}

type VenueCheckOptions = {
  projectPath: string;
  path: string;
  text: string;
  files: readonly string[];
  /** The project's main `.tex`, checked when the open file is one of its parts. */
  mainFile?: string;
  checker?: VenueChecker;
  phase?: string;
  pages?: number;
};

/** The file venue rules apply to: the open one if it is a whole document, else the main file. */
export function venueMainFile(path: string, text: string, mainFile?: string): string {
  return /\\documentclass\b/.test(text) || !mainFile ? path : mainFile;
}

/** The official file of that name nearest the main file: in its folder or below, else anywhere. */
function officialPath(files: readonly string[], name: string, main: string) {
  const directory = pathSync.dirname(main);
  const matches = files.filter((file) => pathSync.basename(file) === name);
  return matches.find((file) => !directory || file.startsWith(`${directory}/`)) ?? matches[0];
}

/** Runs a venue's source checks on the manuscript, again shortly after each edit. */
export function useVenueCheck(options: VenueCheckOptions): VenueFinding[] | null {
  const { projectPath, path, text, files, mainFile, checker, phase, pages } = options;
  const [findings, setFindings] = useState<VenueFinding[] | null>(null);
  useEffect(() => {
    if (!checker) {
      setFindings(null);
      return;
    }
    let current = true;
    const read = (file: string) =>
      file === path
        ? Promise.resolve(text)
        : invoke<string>("read_file", { path: pathSync.join(projectPath, file) }).catch(
            () => undefined,
          );
    const timer = setTimeout(async () => {
      const main = venueMainFile(path, text, mainFile);
      const source = await loadLatexSource(main, (await read(main)) ?? "", read, files);
      const official = new Map<string, OfficialFile>();
      await Promise.all(
        officialFileNames(checker.rules).map(async (name) => {
          const file = officialPath(files, name, main);
          const content = file ? await read(file) : undefined;
          if (file && content !== undefined)
            official.set(name, { path: file, sha256: await hashText(content) });
        }),
      );
      if (current)
        setFindings(checkVenue({ source, rules: checker.rules, phase, official, pages }));
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [projectPath, path, text, files, mainFile, checker, phase, pages]);
  return findings;
}
