import { describe, expect, it } from "vitest";
import {
  checkVenue,
  hashText,
  loadLatexSource,
  officialFileNames,
  phasesOf,
  type VenueFinding,
  type VenueRules,
} from "./venue-checks";

const RULES: VenueRules = {
  venue: "ACL 2027",
  default_phase: "review",
  phases: {
    review: { anonymity: { required: true } },
    final: { anonymity: { required: false } },
  },
  pdf: {
    page_limit: { main_body: 8 },
    fonts: { body_size_pt: 11 },
    _sources: { page_limit: "p.1" },
  },
  tex: {
    documentclass: { name: "article", options_required: ["11pt"] },
    packages_required: [
      { name: "acl", options_required: ["review"], options_forbidden: ["final"] },
    ],
    packages_forbidden: ["geometry"],
    forbid_layout_hacks: true,
    bibliography_style: ["acl_natbib"],
    official_files: { "acl.sty": { sha256: "" } },
    _sources: { packages_forbidden: "acl.pdf p.2: 'do not change the margins'" },
  },
  anonymity: { required: false, forbid_text_patterns: ["our (previous|prior) work"] },
  checklist: [
    {
      id: "limitations",
      title: "Limitations section",
      severity: "error",
      source: "cfp p.3",
      description: "A Limitations section is required.",
      needs_judgement: false,
      detect: [{ type: "tex_section", title_regex: "Limitations", min_words: 5 }],
      fix: "Add \\section*{Limitations}.",
    },
    {
      id: "ethics",
      title: "Ethics statement",
      severity: "warn",
      source: "cfp p.4",
      description: "Discuss ethical considerations.",
      needs_judgement: true,
      detect: [{ type: "pdf_regex", patterns: ["Ethics"] }],
      fix: "Add an ethics statement.",
    },
  ],
};

const MAIN = String.raw`\documentclass[11pt]{article}
\usepackage[final]{acl}
\usepackage{geometry} % squeeze
\input{sections/intro}
\bibliographystyle{plain}
\bibliography{refs}
% \vspace{-5pt} in a comment is fine
`;
const INTRO = String.raw`\section{Introduction}
As in our previous work, \vspace{-3mm} we contact ann@uni.edu.
\section*{Limitations}
Only short.
`;

async function run(phase?: string, extra: Partial<Parameters<typeof checkVenue>[0]> = {}) {
  const files = ["paper/main.tex", "paper/sections/intro.tex", "paper/acl.sty"];
  const read = async (path: string) => (path === "paper/sections/intro.tex" ? INTRO : undefined);
  const source = await loadLatexSource("paper/main.tex", MAIN, read, files);
  const findings = checkVenue({ source, rules: RULES, phase, official: new Map(), ...extra });
  return new Map(findings.map((finding) => [finding.id, finding] as const));
}

const statusOf = (findings: Map<string, VenueFinding>) =>
  Object.fromEntries([...findings].map(([id, finding]) => [id, finding.status]));

describe("checkVenue", () => {
  it("reports what the engine's source checks report", async () => {
    const findings = await run("review");
    expect(statusOf(findings)).toEqual({
      "tex.documentclass": "pass",
      "tex.pkg.acl": "fail",
      "tex.pkg_forbidden": "fail",
      "tex.layout_hacks": "warn",
      "tex.bibstyle": "fail",
      "tex.official.acl.sty": "skip",
      "tex.anon": "fail",
      "pdf.main_body": "skip",
      "pdf.engine": "skip",
      "checklist.limitations": "fail",
      "checklist.ethics": "manual",
    });
    expect(findings.get("tex.pkg.acl")?.detail).toEqual([
      { key: "manuscript.venue.missingOption", params: { option: "review" } },
      { key: "manuscript.venue.forbiddenOption", params: { option: "final" } },
    ]);
    expect(findings.get("tex.pkg_forbidden")).toMatchObject({
      detail: [{ text: "geometry (paper/main.tex:3)" }],
      location: { path: "paper/main.tex", line: 3 },
      source: "acl.pdf p.2: 'do not change the margins'",
    });
    // The hack in the included file is found; the one in a comment is not.
    expect(findings.get("tex.layout_hacks")?.detail).toEqual([
      {
        text: "paper/sections/intro.tex:2 `As in our previous work, \\vspace{-3mm} we contact ann@uni.edu.`",
      },
    ]);
    expect(findings.get("tex.anon")?.detail).toEqual([
      { key: "manuscript.venue.leakEmail", params: { where: "paper/sections/intro.tex:2" } },
      {
        key: "manuscript.venue.leakPattern",
        params: { where: "paper/sections/intro.tex:2", pattern: "our (previous|prior) work" },
      },
    ]);
    expect(findings.get("checklist.limitations")).toMatchObject({
      // The last section runs to the end of the source, as in the engine (verified: 4 words).
      detail: [{ key: "manuscript.venue.sectionShort", params: { words: 4, need: 5 } }],
      location: { path: "paper/sections/intro.tex", line: 3 },
      fix: { text: "Add \\section*{Limitations}." },
    });
  });

  it("applies the phase's overrides", async () => {
    const final = await run("final");
    expect(final.has("tex.anon")).toBe(false);
    expect(phasesOf(RULES)).toEqual(["review", "final"]);
    // The default phase is review.
    expect((await run()).get("tex.anon")?.status).toBe("fail");
  });

  it("compares official files by their hash, CRLF read as LF", async () => {
    const sha256 = await hashText("% acl style\r\n");
    expect(sha256).toBe(await hashText("% acl style\n"));
    const rules = structuredClone(RULES);
    (rules.tex as { official_files: object }).official_files = { "acl.sty": { sha256 } };
    expect(officialFileNames(rules)).toEqual(["acl.sty"]);
    const same = await run("review", {
      rules,
      official: new Map([["acl.sty", { path: "paper/acl.sty", sha256 }]]),
    });
    expect(same.get("tex.official.acl.sty")?.status).toBe("pass");
    const changed = await run("review", {
      rules,
      official: new Map([["acl.sty", { path: "paper/acl.sty", sha256: "0".repeat(64) }]]),
    });
    expect(changed.get("tex.official.acl.sty")?.status).toBe("fail");
  });

  it("settles the main-body page limit only when the whole PDF fits", async () => {
    expect((await run("review", { pages: 7 })).get("pdf.main_body")?.status).toBe("pass");
    expect((await run("review", { pages: 10 })).get("pdf.main_body")?.detail).toEqual([
      { key: "manuscript.venue.mainBodyNeedsEngine" },
    ]);
  });
});
