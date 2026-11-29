import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { prepareSpellingAssets } from "../prepare-spelling-assets.mjs";

test("copies the English Hunspell dictionary and its license", () => {
  const destination = mkdtempSync(join(tmpdir(), "glossa-spelling-"));
  try {
    prepareSpellingAssets(destination);
    for (const name of ["en-US.aff", "en-US.dic", "LICENSE-en-US"])
      assert.ok(existsSync(join(destination, name)), name);
    assert.match(readFileSync(join(destination, "en-US.aff"), "utf8"), /^SET UTF-8/m);
  } finally {
    rmSync(destination, { recursive: true, force: true });
  }
});
