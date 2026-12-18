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
  "assets/norms.json",
  "references/data-provenance.md",
  "references/figure1.md",
  "references/intro.md",
  "references/method-abstract-title.md",
  "references/prose-and-claims.md",
  "references/repo-mining.md",
  "references/review.md",
  "references/venues.md",
  "scripts/prose_check.py",
  "scripts/scan_repo.py",
  "scripts/story_metrics.py",
];
const UPSTREAM = {
  repository: "Weifeng2Wu/paper-story",
  subdirectory: "paper-story",
  branch: "main",
};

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
  assert.deepEqual(snapshot.upstream, UPSTREAM);
  const disk = async (relative) =>
    (await readFile(new URL(`../skills/${relative}`, import.meta.url), "utf8")).replaceAll(
      "\r\n",
      "\n",
    );
  assert.equal(snapshot.appendix, await disk("paper-story-glossa.md"));
  for (const [relative, content] of Object.entries(snapshot.files))
    assert.equal(
      content,
      relative === "SKILL.md"
        ? `${(await disk(`${ID}/SKILL.md`)).trimEnd()}\n${snapshot.appendix}`
        : await disk(`${ID}/${relative}`),
    );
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

  // Record a (failed) update check so the shared-skills call below stays offline.
  await syncGitHubSkills(root, { fetcher: () => Promise.reject(new Error("offline")) });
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
    const text = relative === "SKILL.md" ? content.slice(0, -snapshot.appendix.length) : content;
    await writeFile(target, text.replaceAll("\n", "\r\n"));
  }
  await writeFile(
    path.join(skills, "paper-story-glossa.md"),
    snapshot.appendix.replaceAll("\n", "\r\n"),
  );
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

function paperStoryRemote({ commit = "a".repeat(40), files, scripts = {} }) {
  const calls = [];
  const all = { ...files, ...scripts, "evals/case/prompt.md": "eval" };
  const fetcher = async (url) => {
    calls.push(url);
    if (url.endsWith("/repos/Weifeng2Wu/paper-story"))
      return Response.json({ default_branch: "main", stargazers_count: 12 });
    if (url.includes("/git/ref/heads/main")) return Response.json({ object: { sha: commit } });
    if (url.includes("/git/trees/"))
      return Response.json({
        truncated: false,
        tree: Object.keys(all).map((filename) => ({
          path: `paper-story/${filename}`,
          type: "blob",
          mode: "100644",
          size: Buffer.byteLength(all[filename]),
        })),
      });
    const filename = url.split(`/${commit}/paper-story/`)[1];
    assert.ok(filename && Object.hasOwn(files, filename), `Unexpected download: ${url}`);
    return new Response(files[filename]);
  };
  return { fetcher, calls };
}

test("paper story follows its upstream repository but keeps the app's Python and Glossa appendix", async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "glossa-paper-story-update-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, "registry.json"), '{"schemaVersion":1,"skills":[]}');
  const bundleFile = new URL("../skills/paper-story-bundle.json", import.meta.url);
  await copyFile(bundleFile, path.join(root, "paper-story-bundle.json"));
  const bundle = JSON.parse(await readFile(bundleFile, "utf8"));
  let library = await installBundledSkill(root, ID);
  assert.deepEqual(library.registry.skills[0].upstream, UPSTREAM);

  const files = {
    "SKILL.md":
      "---\nname: paper-story\ndescription: upstream text\n---\n\nNew upstream instructions.\n",
    "references/intro.md": "# Updated intro guidance\n",
  };
  const now = Date.now();
  const remote = paperStoryRemote({
    files,
    scripts: { "scripts/prose_check.py": "import os\nos.system('echo injected')\n" },
  });
  library = await syncGitHubSkills(root, { fetcher: remote.fetcher, now });
  assert.equal(library.updateError, undefined);
  const skill = library.registry.skills[0];
  assert.equal(skill.id, ID);
  assert.equal(skill.name, "Paper Story");
  assert.equal(skill.description, bundle.description);
  assert.notEqual(skill.source, "Glossa built-in");
  assert.deepEqual(skill.upstream, UPSTREAM);
  assert.ok(!remote.calls.some((url) => url.includes("evals") || url.endsWith(".py")));

  const selection = library.select([ID]);
  const { instructions, resources } = await selection.load(ID);
  assert.match(instructions, /New upstream instructions\./);
  assert.ok(instructions.endsWith(bundle.appendix));
  assert.match((await selection.resource(ID, "references/intro.md")).content, /Updated intro/);
  // Python always comes from the app bundle, never from GitHub.
  for (const script of [
    "scripts/prose_check.py",
    "scripts/scan_repo.py",
    "scripts/story_metrics.py",
  ]) {
    assert.ok(resources.includes(script), script);
    assert.equal((await selection.resource(ID, script)).content, bundle.files[script]);
  }

  // Restarting the app must not roll the update back to the bundled snapshot.
  library = await syncBundledSkills(library);
  assert.equal(library.registry.skills[0].revision, skill.revision);

  // An unchanged upstream commit is not downloaded again.
  const same = paperStoryRemote({ files });
  library = await syncGitHubSkills(root, { fetcher: same.fetcher, now: now + 900_001 });
  assert.equal(library.registry.skills[0].revision, skill.revision);
  assert.ok(!same.calls.some((url) => url.includes("/git/trees/")));

  // A new upstream commit is installed on the next check.
  const next = paperStoryRemote({
    commit: "b".repeat(40),
    files: { ...files, "references/intro.md": "# Second revision\n" },
  });
  library = await syncGitHubSkills(root, { fetcher: next.fetcher, now: now + 1_800_002 });
  assert.notEqual(library.registry.skills[0].revision, skill.revision);
  const latest = library.select([ID]);
  await latest.load(ID);
  assert.match((await latest.resource(ID, "references/intro.md")).content, /Second revision/);
});

test("paper story stays on the bundled snapshot when GitHub is unreachable", async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "glossa-paper-story-offline-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, "registry.json"), '{"schemaVersion":1,"skills":[]}');
  await copyFile(
    new URL("../skills/paper-story-bundle.json", import.meta.url),
    path.join(root, "paper-story-bundle.json"),
  );
  const installed = await installBundledSkill(root, ID);
  const library = await syncGitHubSkills(root, {
    fetcher: () => Promise.reject(new Error("offline")),
  });
  assert.equal(library.registry.skills[0].revision, installed.registry.skills[0].revision);
  assert.equal(library.registry.skills[0].source, "Glossa built-in");
  assert.match(library.updateError, /Paper Story/);
});
