import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import {
  bundledCatalog,
  installBundledSkill,
  syncBundledSkills,
  syncGitHubSkills,
} from "../src/github-skills.mjs";
import { changeMarketSkill, saveRegistry } from "../src/market.mjs";
import { sharedSkills } from "../src/shared-skills.mjs";

const ID = "paper-story";
const RESOURCES = [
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
];

test("paper story skill installs offline, declares its scripts and references, and can be removed", async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "glossa-paper-story-skill-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, "registry.json"), '{"schemaVersion":1,"skills":[]}');
  const bundle = new URL("../skills/paper-story-bundle.json", import.meta.url);
  await copyFile(bundle, path.join(root, "paper-story-bundle.json"));
  await copyFile(
    new URL("../skills/literature-bundle.json", import.meta.url),
    path.join(root, "literature-bundle.json"),
  );
  const snapshot = JSON.parse(await readFile(bundle, "utf8"));
  assert.equal(snapshot.id, ID);
  assert.equal(snapshot.source, "Glossa built-in");
  assert.equal(snapshot.local, true);
  assert.ok(snapshot.description.length <= 500);
  assert.equal(
    snapshot.revision,
    createHash("sha1").update(JSON.stringify(snapshot.files)).digest("hex"),
  );
  assert.deepEqual(Object.keys(snapshot.files), ["SKILL.md", ...RESOURCES]);
  for (const [relative, content] of Object.entries(snapshot.files)) {
    assert.equal(
      (await readFile(new URL(`../skills/${ID}/${relative}`, import.meta.url), "utf8")).replaceAll(
        "\r\n",
        "\n",
      ),
      content,
    );
  }
  assert.match(snapshot.files["SKILL.md"], /^---\nname: paper-story\ndescription: .+\n---\n/);

  assert.deepEqual(
    (await bundledCatalog(root)).map((skill) => skill.id),
    ["literature-review", ID],
  );
  let library = await installBundledSkill(root, ID);
  library = await syncBundledSkills(
    await saveRegistry(library, [
      { ...library.registry.skills[0], revision: "0".repeat(40), version: "stale" },
    ]),
  );
  assert.equal(library.registry.skills[0].revision, snapshot.revision);
  assert.equal(library.registry.skills[0].source, "Glossa built-in");

  const selection = library.select([ID]);
  const { instructions, resources } = await selection.load(ID);
  assert.deepEqual([...resources].sort(), [...RESOURCES].sort());
  // Every reference file the instructions point to must be a declared resource.
  for (const reference of new Set(instructions.match(/references\/[a-z0-9-]+\.md/g)))
    assert.ok(RESOURCES.includes(reference), reference);
  assert.match(instructions, /run_python/);
  assert.match(instructions, /scripts\/prose_check\.py/);
  assert.match(instructions, /never invent script output/);
  assert.match(
    (await selection.resource(ID, "references/review.md")).content,
    /Triage before acting on the reviews/,
  );
  assert.match(
    (await selection.resource(ID, "references/repo-mining.md")).content,
    /Translate the repository's vocabulary/,
  );
  JSON.parse((await selection.resource(ID, "assets/norms.json")).content);

  const acpContext = await sharedSkills(root, { type: "context", skillIds: [ID] });
  assert.equal(acpContext.skills[0].name, "Paper Story");
  assert.equal(acpContext.skills[0].resources.length, RESOURCES.length);

  const synced = await syncGitHubSkills(root, {
    fetcher: () => {
      throw new Error("Unexpected network");
    },
  });
  assert.equal(synced.catalog().length, 1);
  assert.equal((await changeMarketSkill(root, ID, false)).catalog().length, 0);
});

test("only Glossa built-in snapshots may carry Python resources", async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "glossa-paper-story-python-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, "registry.json"), '{"schemaVersion":1,"skills":[]}');
  const files = {
    "SKILL.md": "---\nname: probe\ndescription: probe\n---\n",
    "run.py": "print(1)\n",
  };
  const revision = createHash("sha1").update(JSON.stringify(files)).digest("hex");
  const base = { id: "probe", name: "Probe", description: "Probe", revision, files };
  await writeFile(
    path.join(root, "poster-bundle.json"),
    JSON.stringify({ ...base, source: "https://github.com/example/skills" }),
  );
  await assert.rejects(installBundledSkill(root, "probe"), /Invalid GitHub skill resource/);
  await writeFile(
    path.join(root, "poster-bundle.json"),
    JSON.stringify({ ...base, source: "Glossa built-in", local: true }),
  );
  const library = await installBundledSkill(root, "probe");
  assert.deepEqual(
    library
      .select(["probe"])
      .find("probe")
      .resources.map((r) => r.path),
    ["run.py"],
  );
});

test("paper story prose check runs from the materialized bundle layout", async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "glossa-paper-story-run-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const snapshot = JSON.parse(
    await readFile(new URL("../skills/paper-story-bundle.json", import.meta.url), "utf8"),
  );
  for (const [relative, content] of Object.entries(snapshot.files)) {
    const target = path.join(root, relative);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  const tex = path.join(root, "paper.tex");
  await writeFile(
    tex,
    "\\documentclass{article}\\title{A Test}\\begin{document}\\maketitle\n\\begin{abstract}We cut errors by 12\\% on R0 and D1.\\end{abstract}\n\\section{Introduction}\nOur novel framework achieves state-of-the-art performance. Readers who want the details will find them in the method description below. We test it on R0, D1, D2, V1 and M3.\n\\end{document}\n",
  );
  const run = promisify(execFile);
  const python = process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
  try {
    // Windows ships a Store stub named python that exits 9009 instead of running code.
    await run(python, ["-c", "import sys; assert sys.version_info >= (3, 8)"]);
  } catch {
    return context.skip("Python 3 is not available");
  }
  const result = await run(
    python,
    [path.join(root, "scripts/prose_check.py"), tex, "--venue", "acl"],
    { env: { ...process.env, PYTHONIOENCODING: "utf-8" } },
  );
  assert.match(result.stdout, /Story check: paper\.tex/);
  assert.match(result.stdout, /state-of-the-art/);
  assert.match(result.stdout, /Internal codes in running text \(5 distinct/);
});

test("paper story bundle is embedded in both desktop runtimes", async () => {
  for (const file of ["academic_agent.rs", "external_agent.rs"]) {
    const rust = await readFile(
      new URL(`../../../apps/desktop/src-tauri/src/commands/${file}`, import.meta.url),
      "utf8",
    );
    assert.match(
      rust,
      /"skills\/paper-story-bundle\.json",\s*include_str!\("\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/packages\/academic-agent\/skills\/paper-story-bundle\.json"\)/,
    );
  }
});

test("paper story bundle checks and rebuilds identically from a Windows CRLF checkout", async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "glossa-paper-story-crlf-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const script = path.join(root, "scripts/bundle-paper-story-skill.mjs");
  await mkdir(path.dirname(script), { recursive: true });
  await copyFile(new URL("../../../scripts/bundle-paper-story-skill.mjs", import.meta.url), script);
  const bundled = (
    await readFile(new URL("../skills/paper-story-bundle.json", import.meta.url), "utf8")
  ).replaceAll("\r\n", "\n");
  const snapshot = JSON.parse(bundled);
  const skills = path.join(root, "packages/academic-agent/skills");
  for (const [relative, content] of Object.entries(snapshot.files)) {
    const target = path.join(skills, ID, relative);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content.replaceAll("\n", "\r\n"));
  }
  const target = path.join(skills, "paper-story-bundle.json");
  await writeFile(target, bundled.replaceAll("\n", "\r\n"));
  const run = promisify(execFile);
  await run(process.execPath, [script, "--check"]);
  await run(process.execPath, [script]);
  assert.equal(await readFile(target, "utf8"), bundled);

  await writeFile(path.join(skills, ID, "SKILL.md"), "Changed instructions\r\n");
  await assert.rejects(
    run(process.execPath, [script, "--check"]),
    /Paper story skill bundle is stale/,
  );
});
