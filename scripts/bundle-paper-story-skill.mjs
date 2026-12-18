import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";

// Rebuild after changing the skill. The packaged snapshot is used offline by both runtimes; when online,
// Glossa replaces its text files with the latest commit of the upstream repository (see github-skills.mjs).
// packages/academic-agent/skills/paper-story mirrors the repository's paper-story/ folder without evals/;
// paper-story-glossa.md holds the Glossa-only instructions appended to SKILL.md.
const root = new URL("../packages/academic-agent/skills/", import.meta.url);
const skill = new URL("paper-story/", root);
// Git may check out these text files with CRLF on Windows; keep snapshot hashes portable.
const read = async (url) => (await readFile(url, "utf8")).replaceAll("\r\n", "\n");

async function list(relative = "") {
  const entries = await readdir(new URL(relative, skill), { withFileTypes: true });
  const names = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === "evals" || entry.name === "__pycache__" || entry.name.startsWith("."))
      continue;
    if (entry.isDirectory()) names.push(...(await list(`${relative}${entry.name}/`)));
    else names.push(`${relative}${entry.name}`);
  }
  return names;
}

const appendix = await read(new URL("paper-story-glossa.md", root));
const files = { "SKILL.md": `${(await read(new URL("SKILL.md", skill))).trimEnd()}\n${appendix}` };
for (const file of await list())
  if (file !== "SKILL.md") files[file] = await read(new URL(file, skill));

const snapshot = {
  id: "paper-story",
  name: "Paper Story",
  description:
    "Turn a code repository and its results into a paper story for top ML/AI venues: introduction, Figure 1, method opening, abstract and title. Every number traces to an evidence ledger; claims stay calibrated, generic prose is cut, and a two-reviewer check runs before hand-back.",
  source: "Glossa built-in",
  local: true,
  upstream: { repository: "Weifeng2Wu/paper-story", subdirectory: "paper-story", branch: "main" },
  appendix,
  revision: createHash("sha1").update(JSON.stringify(files)).digest("hex"),
  files,
};
const target = new URL("paper-story-bundle.json", root);
const output = `${JSON.stringify(snapshot, null, 2)}\n`;
if (process.argv.includes("--check")) {
  if ((await read(target)) !== output)
    throw new Error(
      "Paper story skill bundle is stale. Run node scripts/bundle-paper-story-skill.mjs",
    );
} else await writeFile(target, output);
