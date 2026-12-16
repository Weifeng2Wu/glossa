import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

// Rebuild after changing the skill. The packaged snapshot is used offline by both runtimes.
const root = new URL("../packages/academic-agent/skills/", import.meta.url);
const files = {};
for (const file of [
  "SKILL.md",
  "references/intro.md",
  "references/figure1.md",
  "references/method-abstract-title.md",
  "references/prose-and-claims.md",
  "references/venues.md",
  "references/repo-mining.md",
  "references/review.md",
  "references/data-provenance.md",
  "scripts/scan_repo.py",
  "scripts/prose_check.py",
  "assets/norms.json",
]) {
  // Git may check out these text files with CRLF on Windows; keep snapshot hashes portable.
  files[file] = (await readFile(new URL(`paper-story/${file}`, root), "utf8")).replaceAll(
    "\r\n",
    "\n",
  );
}
const snapshot = {
  id: "paper-story",
  name: "Paper Story",
  description:
    "Turn a code repository and its results into a paper story for top ML/AI venues: introduction, Figure 1, method opening, abstract and title. Every number traces to an evidence ledger; claims stay calibrated, generic prose is cut, and a two-reviewer check runs before hand-back.",
  source: "Glossa built-in",
  local: true,
  revision: createHash("sha1").update(JSON.stringify(files)).digest("hex"),
  files,
};
const target = new URL("paper-story-bundle.json", root);
const output = `${JSON.stringify(snapshot, null, 2)}\n`;
if (process.argv.includes("--check")) {
  if ((await readFile(target, "utf8")).replaceAll("\r\n", "\n") !== output)
    throw new Error(
      "Paper story skill bundle is stale. Run node scripts/bundle-paper-story-skill.mjs",
    );
} else await writeFile(target, output);
