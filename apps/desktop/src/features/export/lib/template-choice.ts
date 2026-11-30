import { invoke } from "@tauri-apps/api/core";
import { appStorage } from "@/lib/storage/app-storage";

const KEY = "glossa-latex-template-v1:";

/** The LaTeX template last chosen in a project; empty for the built-in article. */
export function storedTemplate(projectPath: string): string {
  try {
    return appStorage.getItem(KEY + projectPath) ?? "";
  } catch {
    return "";
  }
}

export function storeTemplate(projectPath: string, template: string) {
  try {
    if (template) appStorage.setItem(KEY + projectPath, template);
    else appStorage.removeItem(KEY + projectPath);
  } catch {}
}

/** `.tex` files that can serve as a template for `filePath`, imported kits first. */
export function templateCandidates(projectFiles: readonly string[], filePath: string): string[] {
  const own = filePath.replace(/\.[^./]+$/, ".tex");
  const imported = (path: string) => (path.startsWith("templates/") ? 0 : 1);
  return projectFiles
    .filter((path) => /\.tex$/i.test(path) && path !== filePath && path !== own)
    .sort((a, b) => imported(a) - imported(b) || a.localeCompare(b));
}

type ImportedTemplate = { directory: string; templates: string[] };

/**
 * Asks for a venue's unzipped LaTeX kit and copies it into `templates/`. Returns its `.tex`
 * files, or null when the user cancels.
 */
export async function importTemplateFolder(
  projectPath: string,
  title: string,
): Promise<ImportedTemplate | null> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const sourcePath = await open({ directory: true, multiple: false, title });
  if (typeof sourcePath !== "string") return null;
  return invoke<ImportedTemplate>("latex_import_template", {
    sourcePath,
    expectedProject: projectPath,
  });
}
