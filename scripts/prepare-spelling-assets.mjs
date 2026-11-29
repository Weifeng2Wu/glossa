import { cpSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const requireFromDesktop = createRequire(new URL("../apps/desktop/package.json", import.meta.url));
const publicDirectory = fileURLToPath(
  new URL("../apps/desktop/public/dictionaries/", import.meta.url),
);

// The spell checker reads its Hunspell dictionary from the app's own origin, offline.
export function prepareSpellingAssets(destination = publicDirectory) {
  // The package exports only its entry point, which sits beside the dictionary files.
  const dictionary = dirname(requireFromDesktop.resolve("dictionary-en"));
  mkdirSync(destination, { recursive: true });
  cpSync(join(dictionary, "index.aff"), join(destination, "en-US.aff"));
  cpSync(join(dictionary, "index.dic"), join(destination, "en-US.dic"));
  cpSync(join(dictionary, "license"), join(destination, "LICENSE-en-US"));
}
