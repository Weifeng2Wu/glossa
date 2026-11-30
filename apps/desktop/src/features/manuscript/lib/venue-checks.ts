/**
 * Venue format checks on a LaTeX source, from the `rules.json` of a format-check skill made
 * by the venue checker factory. A port of the engine's source checks (`check_tex.py` and the
 * checklist evaluator in `run_checks.py`), so both report the same thing; checks that need
 * the compiled PDF (fonts, margins, page size, line numbers) stay with the engine.
 */

export type VenueStatus = "fail" | "warn" | "manual" | "pass" | "skip";

/** A dictionary key with parameters, or text taken verbatim from the rules. */
export type VenueMessage =
  | { key: string; params?: Record<string, string | number> }
  | { text: string };

export type VenueLocation = { path: string; line: number };

export type VenueFinding = {
  id: string;
  status: VenueStatus;
  title: VenueMessage;
  detail: VenueMessage[];
  location?: VenueLocation;
  fix?: VenueMessage;
  /** Where the kit states the rule. */
  source?: string;
};

type Json = Record<string, unknown>;

/** The parts of `rules.json` this module reads; everything else is ignored. */
export type VenueRules = Json & { venue?: string; default_phase?: string; phases?: Json };

export type VenueChecker = { id: string; name: string; rules: VenueRules };

const isObject = (value: unknown): value is Json =>
  !!value && typeof value === "object" && !Array.isArray(value);
const object = (value: unknown): Json => (isObject(value) ? value : {});
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const text = (value: unknown) => (typeof value === "string" ? value : "");

function deepMerge(base: Json, over: Json): Json {
  const out: Json = structuredClone(base);
  for (const [key, value] of Object.entries(over))
    out[key] =
      isObject(value) && isObject(out[key])
        ? deepMerge(out[key] as Json, value)
        : structuredClone(value);
  return out;
}

export function phasesOf(rules: VenueRules): string[] {
  return Object.keys(object(rules.phases));
}

/** The rules with the phase's overrides applied, as the engine does. */
export function rulesForPhase(rules: VenueRules, phase?: string): Json {
  const chosen = phase || text(rules.default_phase);
  const override = object(object(rules.phases)[chosen]);
  return chosen && Object.keys(override).length ? deepMerge(rules, override) : rules;
}

// ── Source ───────────────────────────────────────────────────────────────

const COMMENT = /(?<!\\)%.*$/;
const INPUT = /\\(?:input|include|subfile)\s*\{([^}]+)\}/g;
const USEPACKAGE = /\\(?:usepackage|RequirePackage)\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/g;
const DOCUMENTCLASS = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;

type SourceLine = { path: string; line: number; clean: string; raw: string };

/** A manuscript with the files it `\input`s, line by line, comments stripped in `clean`. */
export type LatexSource = { lines: SourceLine[]; clean: string; offsets: number[] };

const directoryOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const joinPath = (directory: string, name: string) => {
  const parts: string[] = [];
  for (const part of `${directory}/${name}`.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
};

/**
 * Loads a main `.tex` and, recursively, the files it inputs (relative to the main file),
 * the way the engine does. `read` returns undefined for files that cannot be read.
 */
export async function loadLatexSource(
  mainPath: string,
  mainText: string,
  read: (path: string) => Promise<string | undefined>,
  files: readonly string[],
): Promise<LatexSource> {
  const known = new Set(files);
  const base = directoryOf(mainPath);
  const lines: SourceLine[] = [];
  const seen = new Set<string>();
  const load = async (path: string, content: string) => {
    seen.add(path);
    const raws = content.split(/\r?\n/);
    for (const [index, raw] of raws.entries()) {
      const clean = raw.replace(COMMENT, "");
      lines.push({ path, line: index + 1, clean, raw });
      for (const match of clean.matchAll(INPUT)) {
        const target = (match[1] ?? "").trim();
        const candidate = [joinPath(base, target), joinPath(base, `${target}.tex`)].find((file) =>
          known.has(file),
        );
        if (!candidate || seen.has(candidate)) continue;
        const included = await read(candidate);
        if (included !== undefined) await load(candidate, included);
      }
    }
  };
  await load(mainPath, mainText);
  const offsets: number[] = [];
  let offset = 0;
  for (const line of lines) {
    offsets.push(offset);
    offset += line.clean.length + 1;
  }
  return { lines, clean: lines.map((line) => line.clean).join("\n"), offsets };
}

function where(source: LatexSource, offset: number): VenueLocation {
  let low = 0;
  let high = source.offsets.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((source.offsets[middle] ?? 0) <= offset) low = middle;
    else high = middle - 1;
  }
  const line = source.lines[low];
  return { path: line?.path ?? "", line: line?.line ?? 1 };
}

const label = (location: VenueLocation) => `${location.path}:${location.line}`;
const options = (value?: string) =>
  (value ?? "")
    .split(",")
    .map((option) => option.trim())
    .filter(Boolean);

/** A Python regular expression as a JavaScript one, or undefined if it does not translate. */
function pattern(source: string, flags: string): RegExp | undefined {
  try {
    return new RegExp(source, flags);
  } catch {
    return undefined;
  }
}

// ── Checks ───────────────────────────────────────────────────────────────

const LAYOUT_HACKS = [
  /\\vspace\*?\s*\{\s*-/,
  /\\vskip\s*-/,
  /\\(baselinestretch|linespread|setstretch)/,
  /\\(?:set|add)length\s*\{\s*\\(textwidth|textheight|oddsidemargin|evensidemargin|topmargin|headheight|columnsep|parskip|parindent|textfloatsep|floatsep|intextsep|abovecaptionskip|belowcaptionskip|abovedisplayskip|belowdisplayskip)\s*\}/,
  /\\fontsize\s*\{/,
  /\\(?:geometry|newgeometry)\s*\{/,
  /\\looseness\s*=?\s*-/,
  /\\enlargethispage/,
  /\\(?:titlespacing|titleformat)/,
];
const DEFAULT_FORBIDDEN_PACKAGES = ["savetrees", "fullpage", "setspace", "titlesec"];

/** An official style file found in the project, with the hash of its text (CRLF as LF). */
export type OfficialFile = { path: string; sha256: string };

export type VenueCheckInput = {
  source: LatexSource;
  rules: VenueRules;
  phase?: string;
  /** Official files by name, as found in the project; missing ones are absent. */
  official: ReadonlyMap<string, OfficialFile>;
  /** Pages of the compiled PDF, when known. */
  pages?: number;
};

const key = (name: string, params?: Record<string, string | number>): VenueMessage => ({
  key: `manuscript.venue.${name}`,
  ...(params ? { params } : {}),
});

/** Passes when `ok`; otherwise fails, or only warns when the rule's severity is "warn". */
function result(
  id: string,
  ok: boolean,
  title: VenueMessage,
  {
    severity = "error",
    ...finding
  }: Omit<VenueFinding, "id" | "status" | "title"> & { severity?: string },
): VenueFinding {
  return { id, status: ok ? "pass" : severity === "error" ? "fail" : "warn", title, ...finding };
}

/** Runs the source checks of a venue's rules; see the module comment for what is left out. */
export function checkVenue(input: VenueCheckInput): VenueFinding[] {
  const { source } = input;
  const rules = rulesForPhase(input.rules, input.phase);
  const tex = object(rules.tex);
  const sources = object(tex._sources);
  const findings: VenueFinding[] = [];

  // documentclass
  const documentclass = object(tex.documentclass);
  if (isObject(tex.documentclass)) {
    const match = DOCUMENTCLASS.exec(source.clean);
    if (!match)
      findings.push(
        result("tex.documentclass", false, key("documentclass"), {
          detail: [key("noDocumentclass")],
        }),
      );
    else {
      const found = options(match[1]);
      const name = (match[2] ?? "").trim();
      const expected = text(documentclass.name);
      const required = strings(documentclass.options_required);
      const problems = [
        ...(expected && name !== expected ? [key("wrongClass", { found: name, expected })] : []),
        ...required
          .filter((option) => !found.includes(option))
          .map((option) => key("missingOption", { option })),
        ...strings(documentclass.options_forbidden)
          .filter((option) => found.includes(option))
          .map((option) => key("forbiddenOption", { option })),
      ];
      findings.push(
        result("tex.documentclass", !problems.length, key("documentclass"), {
          detail: problems,
          location: where(source, match.index),
          fix: key("useCommand", {
            command: `\\documentclass[${required.join(",")}]{${expected || name}}`,
          }),
          source: text(sources.documentclass),
        }),
      );
    }
  }

  // packages
  const used = new Map<string, { options: string[]; location: VenueLocation }>();
  for (const match of source.clean.matchAll(USEPACKAGE))
    for (const name of options(match[2]))
      used.set(name, { options: options(match[1]), location: where(source, match.index) });
  for (const raw of Array.isArray(tex.packages_required) ? tex.packages_required : []) {
    const required = typeof raw === "string" ? { name: raw } : object(raw);
    const name = text(required.name);
    if (!name) continue;
    const wanted = strings(required.options_required);
    const command = `\\usepackage${wanted.length ? `[${wanted.join(",")}]` : ""}{${name}}`;
    const loaded = used.get(name);
    if (!loaded) {
      findings.push(
        result(`tex.pkg.${name}`, false, key("requiredPackage", { name }), {
          detail: [key("packageMissing", { name })],
          fix: key("addCommand", { command }),
          source: text(sources.packages_required),
        }),
      );
      continue;
    }
    const problems = [
      ...wanted
        .filter((option) => !loaded.options.includes(option))
        .map((option) => key("missingOption", { option })),
      ...strings(required.options_forbidden)
        .filter((option) => loaded.options.includes(option))
        .map((option) => key("forbiddenOption", { option })),
    ];
    findings.push(
      result(`tex.pkg.${name}`, !problems.length, key("requiredPackage", { name }), {
        detail: problems,
        location: loaded.location,
        fix: key("useCommand", { command }),
        source: text(sources.packages_required),
      }),
    );
  }
  const forbidLayout = tex.forbid_layout_hacks === true;
  const forbidden =
    tex.packages_forbidden === undefined || tex.packages_forbidden === null
      ? forbidLayout
        ? DEFAULT_FORBIDDEN_PACKAGES
        : undefined
      : (Array.isArray(tex.packages_forbidden) ? tex.packages_forbidden : []).map((entry) =>
          typeof entry === "string" ? entry : text(object(entry).name),
        );
  if (forbidden) {
    const allowed = new Set(strings(tex.allow_packages));
    const bad = forbidden.filter((name) => name && used.has(name) && !allowed.has(name));
    findings.push(
      result("tex.pkg_forbidden", !bad.length, key("forbiddenPackages"), {
        detail: bad.map((name) => {
          const location = used.get(name)?.location;
          return { text: `${name}${location ? ` (${label(location)})` : ""}` };
        }),
        location: bad[0] ? used.get(bad[0])?.location : undefined,
        fix: key("removePackages"),
        source: text(sources.packages_forbidden) || text(sources.forbid_layout_hacks),
        severity: text(tex.layout_hacks_severity) || "error",
      }),
    );
  }

  // layout hacks
  if (forbidLayout) {
    const hits = source.lines.filter((line) => LAYOUT_HACKS.some((hack) => hack.test(line.clean)));
    findings.push(
      result("tex.layout_hacks", !hits.length, key("layoutHacks"), {
        detail: hits.slice(0, 8).map((line) => ({
          text: `${line.path}:${line.line} \`${line.clean.trim().slice(0, 70)}\``,
        })),
        location: hits[0] && { path: hits[0].path, line: hits[0].line },
        fix: key("removeLayoutHacks"),
        source: text(sources.forbid_layout_hacks),
        severity: text(tex.layout_hacks_severity) || "warn",
      }),
    );
  }

  // bibliography style
  const styles = strings(tex.bibliography_style);
  if (styles.length) {
    const match = /\\bibliographystyle\s*\{([^}]*)\}/.exec(source.clean);
    if (!match && !/\\bibliography\s*\{/.test(source.clean))
      findings.push({
        id: "tex.bibstyle",
        status: "skip",
        title: key("bibliographyStyle"),
        detail: [key("bibliographyUnverifiable", { styles: styles.join(", ") })],
      });
    else
      findings.push(
        result(
          "tex.bibstyle",
          !!match && styles.includes((match[1] ?? "").trim()),
          key("bibliographyStyle"),
          {
            detail: [
              match
                ? key("bibliographyFound", { style: match[1] ?? "" })
                : key("bibliographyNoStyle"),
            ],
            location: match ? where(source, match.index) : undefined,
            fix: key("useCommand", { command: `\\bibliographystyle{${styles[0]}}` }),
            source: text(sources.bibliography_style),
          },
        ),
      );
  }

  // official style files
  for (const [file, meta] of Object.entries(object(tex.official_files))) {
    const found = input.official.get(file);
    const expected = text(object(meta).sha256);
    const title = key("officialFile", { file });
    if (!found || !expected) {
      findings.push({
        id: `tex.official.${file}`,
        status: "skip",
        title,
        detail: [key(found ? "officialNoHash" : "officialNotFound")],
      });
      continue;
    }
    findings.push(
      result(`tex.official.${file}`, found.sha256 === expected, title, {
        detail: found.sha256 === expected ? [] : [key("officialModified")],
        location: { path: found.path, line: 1 },
        fix: key("restoreOfficial", { file }),
        source: text(sources.official_files),
      }),
    );
  }

  // anonymity
  const anonymity = object(rules.anonymity);
  if (anonymity.required === true) {
    const leaks: VenueMessage[] = [];
    let first: VenueLocation | undefined;
    const leak = (message: VenueMessage, location: VenueLocation) => {
      leaks.push(message);
      first ??= location;
    };
    const patterns = strings(anonymity.forbid_text_patterns)
      .map((expression) => [expression, pattern(expression, "i")] as const)
      .filter((entry): entry is readonly [string, RegExp] => !!entry[1]);
    for (const line of source.lines) {
      const location = { path: line.path, line: line.line };
      if (EMAIL.test(line.raw)) leak(key("leakEmail", { where: label(location) }), location);
      for (const [expression, regex] of patterns)
        if (regex.test(line.clean))
          leak(key("leakPattern", { where: label(location), pattern: expression }), location);
    }
    for (const match of source.clean.matchAll(/\\(?:thanks|affiliation|email)\s*\{/g)) {
      const location = where(source, match.index);
      leak(
        key("leakCommand", { where: label(location), command: match[0].slice(0, -1).trim() }),
        location,
      );
    }
    findings.push(
      result("tex.anon", !leaks.length, key("anonymity"), {
        detail: leaks.slice(0, 10),
        location: first,
        fix: key("removeIdentity"),
        source: text(object(anonymity._sources).required),
      }),
    );
  }

  // page limit: the compiled PDF's page count settles it only when it is within the limit
  const pdf = object(rules.pdf);
  const limits = object(pdf.page_limit);
  const mainBody = typeof limits.main_body === "number" ? limits.main_body : undefined;
  const total = typeof limits.total === "number" ? limits.total : undefined;
  const pageSource = text(object(pdf._sources).page_limit);
  if (total !== undefined && input.pages !== undefined)
    findings.push(
      result("pdf.total_pages", input.pages <= total, key("totalPages", { limit: total }), {
        detail: [key("pagesFound", { pages: input.pages })],
        fix: key("cutPages"),
        source: pageSource,
      }),
    );
  if (mainBody !== undefined)
    findings.push(
      input.pages !== undefined && input.pages <= mainBody
        ? {
            id: "pdf.main_body",
            status: "pass",
            title: key("mainBodyPages", { limit: mainBody }),
            detail: [key("pagesFound", { pages: input.pages })],
            source: pageSource,
          }
        : {
            id: "pdf.main_body",
            status: "skip",
            title: key("mainBodyPages", { limit: mainBody }),
            detail: [key(input.pages === undefined ? "noPdf" : "mainBodyNeedsEngine")],
            source: pageSource,
          },
    );
  if (Object.keys(pdf).some((name) => name !== "page_limit" && name !== "_sources"))
    findings.push({
      id: "pdf.engine",
      status: "skip",
      title: key("pdfChecks"),
      detail: [key("pdfChecksEngine")],
    });

  findings.push(...checklist(rules, source));
  return findings;
}

/** Words in the first section whose title matches, as the engine approximates them. */
function sectionWords(source: LatexSource, title: string) {
  const heading = /\\(?:sub)*section\*?\s*\{([^}]*)\}/g;
  const matches = [...source.clean.matchAll(heading)];
  const regex = pattern(`^(?:${title})$`, "i");
  if (!regex) return undefined;
  for (const [index, match] of matches.entries()) {
    if (!regex.test((match[1] ?? "").trim())) continue;
    const end = matches[index + 1]?.index ?? source.clean.length;
    const body = source.clean
      .slice(match.index + match[0].length, end)
      .replace(/\\(cite[a-z]*|ref|label|eqref)\s*(\[[^\]]*\])?\{[^}]*\}/g, " ")
      .replace(/\\[a-zA-Z]+\*?/g, " ");
    return {
      found: true,
      words: body.match(/[A-Za-z]{3,}/g)?.length ?? 0,
      location: where(source, match.index),
    };
  }
  return { found: false, words: 0, location: undefined };
}

function checklist(rules: Json, source: LatexSource): VenueFinding[] {
  const items = Array.isArray(rules.checklist) ? rules.checklist.map(object) : [];
  return items.map((item) => {
    const id = `checklist.${text(item.id)}`;
    const title: VenueMessage = { text: text(item.title) || text(item.id) };
    const fix = text(item.fix) ? { text: text(item.fix) } : undefined;
    const description = text(item.description);
    const severity = text(item.severity) || "error";
    const detectors = Array.isArray(item.detect) ? item.detect : item.detect ? [item.detect] : [];
    let outcome: { ok: boolean; detail: VenueMessage; location?: VenueLocation } | undefined;
    for (const raw of detectors.map(object)) {
      const present = text(raw.expect) !== "absent";
      if (raw.type === "tex_regex") {
        const regexes = strings(raw.patterns).map((expression) => pattern(expression, "im"));
        if (regexes.some((regex) => !regex)) continue;
        const match = regexes.map((regex) => regex?.exec(source.clean)).find((found) => !!found);
        outcome = {
          ok: !!match === present,
          detail: key(match ? "foundInSource" : "notFoundInSource"),
          location: match ? where(source, match.index) : undefined,
        };
      } else if (raw.type === "tex_section") {
        const section = sectionWords(source, text(raw.title_regex));
        if (!section) continue;
        const need = typeof raw.min_words === "number" ? raw.min_words : 1;
        outcome = {
          ok: section.found && section.words >= need,
          detail: section.found
            ? key(section.words >= need ? "sectionFound" : "sectionShort", {
                words: section.words,
                need,
              })
            : key("sectionMissing"),
          location: section.location,
        };
      }
      if (outcome) break;
    }
    if (!outcome)
      return {
        id,
        status: "manual",
        title,
        detail: [{ text: description }, key("manualOnly")],
        fix,
        source: text(item.source),
      };
    if (outcome.ok && item.needs_judgement === true)
      return {
        id,
        status: "manual",
        title,
        detail: [outcome.detail, { text: description }],
        location: outcome.location,
        fix,
        source: text(item.source),
      };
    return {
      id,
      status: outcome.ok ? "pass" : severity === "error" ? "fail" : "warn",
      title,
      detail: [outcome.detail],
      location: outcome.location,
      fix,
      source: text(item.source),
    };
  });
}

/** The engine's ordering: must-fix first, then warnings, manual checks, passes, not checked. */
export const STATUS_ORDER: readonly VenueStatus[] = ["fail", "warn", "manual", "pass", "skip"];

/** sha256 of a text file as the engine computes it: CRLF read as LF. */
export async function hashText(content: string): Promise<string> {
  const bytes = new TextEncoder().encode(content.replace(/\r\n/g, "\n"));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Names of the official files the rules (any phase) compare against. */
export function officialFileNames(rules: VenueRules): string[] {
  const names = new Set(Object.keys(object(object(rules.tex).official_files)));
  for (const phase of Object.values(object(rules.phases)))
    for (const name of Object.keys(object(object(object(phase).tex).official_files)))
      names.add(name);
  return [...names];
}
