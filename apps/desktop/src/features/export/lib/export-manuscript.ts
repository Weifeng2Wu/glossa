import { invoke } from "@tauri-apps/api/core";
import { parseBibliographyRecords } from "@/features/editor/lib/bibliography";
import { markdownRelativePath } from "@/features/editor/lib/markdown";
import { pathSync } from "@/lib/path";
import { markdownToLatex } from "./latex";
import { convertLatexTemplate, isDocumentTemplate } from "./latex-template";
import { frontMatter, renderManuscript } from "./render";
import {
  builtInStyleXml,
  type CitationStyleId,
  fetchAsset,
  isBuiltInStyle,
  loadCitationStyle,
} from "./styles";

export type ExportFormat = "html" | "pdf" | "latex";

export type ExportRequest = {
  projectPath: string;
  /** Project-relative path of the Markdown file. */
  filePath: string;
  markdown: string;
  /** Project-relative `.bib` files to cite from. */
  bibliographies: readonly string[];
  style: CitationStyleId;
  referencesTitle: string;
  /** How the preview resolves an image source to a URL the app can display. */
  resolveImage: (source: string) => string | undefined;
  /** Project-relative LaTeX template chosen in the dialog; front matter overrides it. */
  latexTemplate?: string;
  /** Every project file, project-relative; a template's style files are found among them. */
  projectFiles: readonly string[];
};

export type ExportResult = {
  path?: string;
  /** Citation keys not found in any bibliography. */
  missing: string[];
  /** Template style files that could not be copied beside the output. */
  uncopied?: string[];
  /** Packages the original loaded that the new template does not (commented out). */
  packages?: string[];
};

const readProjectFile = (projectPath: string, path: string) =>
  invoke<string>("read_file", { path: pathSync.join(projectPath, path) });

/** The style the document asks for in its front matter (`csl:`), else the chosen one. */
async function styleXml(request: ExportRequest, csl: string | undefined) {
  if (!csl) return builtInStyleXml(request.style);
  const id = csl.replace(/\.csl$/i, "");
  if (isBuiltInStyle(id)) return builtInStyleXml(id);
  return readBeside(request, csl);
}

/** Opens the system print dialog for a document; "Save as PDF" there makes the PDF. */
function printDocument(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    // Scripts never run in the printed copy; same origin lets the app call print().
    frame.setAttribute("sandbox", "allow-same-origin allow-modals");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
    frame.onload = () => {
      const view = frame.contentWindow;
      if (!view) {
        frame.remove();
        return reject(new Error("EXPORT_PRINT_FAILED"));
      }
      // Images load before printing; give them a moment, then clean up after the dialog.
      setTimeout(() => {
        view.focus();
        view.print();
        setTimeout(() => frame.remove(), 1000);
        resolve();
      }, 250);
    };
    frame.srcdoc = html;
    document.body.append(frame);
  });
}

/**
 * Prints the document straight to a PDF beside the manuscript, with no dialog. False
 * where the webview cannot (macOS, Linux), so the caller opens the print dialog instead.
 */
async function savePdf(projectPath: string, path: string, html: string): Promise<boolean> {
  try {
    await invoke("export_pdf", { path: pathSync.join(projectPath, path), html });
    return true;
  } catch (error) {
    if (String(error).includes("EXPORT_PDF_UNSUPPORTED")) return false;
    throw error;
  }
}

const inDirectory = (directory: string, name: string) =>
  directory && directory !== "." ? `${directory}/${name}` : name;

type ProjectText = { path: string; text: string };

/** A project file named in the front matter, beside the document or from the project root. */
function readBesideFile(
  request: Pick<ExportRequest, "projectPath" | "filePath">,
  path: string,
): Promise<ProjectText> {
  const beside = inDirectory(pathSync.dirname(request.filePath), path);
  const read = (candidate: string) =>
    readProjectFile(request.projectPath, candidate).then((text) => ({ path: candidate, text }));
  return read(beside).catch(() => read(path));
}

const readBeside = (request: ExportRequest, path: string) =>
  readBesideFile(request, path).then((file) => file.text);

const SUPPORT_FILE = /\.(sty|cls|bst|bbx|cbx|clo|cfg)$/i;

/**
 * Copies the style files beside a venue template (its `.sty`, `.cls`, `.bst`…) to the
 * output's folder so the output compiles there. Files already present are left alone.
 * Returns the names that could not be copied.
 */
async function copySupportFiles(
  projectPath: string,
  template: string,
  output: string,
  projectFiles: readonly string[],
): Promise<string[]> {
  const from = pathSync.dirname(template);
  const to = pathSync.dirname(output);
  if (from === to) return [];
  const present = new Set(projectFiles);
  const failed: string[] = [];
  await Promise.all(
    projectFiles
      .filter((file) => pathSync.dirname(file) === from && SUPPORT_FILE.test(file))
      .map(async (file) => {
        const target = inDirectory(to, pathSync.basename(file));
        if (present.has(target)) return;
        try {
          await writeProjectFile(projectPath, target, await readProjectFile(projectPath, file));
        } catch {
          failed.push(pathSync.basename(file));
        }
      }),
  );
  return failed.sort();
}

/** `notes/paper.md` exported as PDF becomes `notes/paper.pdf`, beside the manuscript. */
export const outputPath = (filePath: string, extension: string) =>
  `${filePath.replace(/\.(md|markdown|mdown)$/i, "")}.${extension}`;

async function writeProjectFile(projectPath: string, path: string, content: string) {
  await invoke("write_file", {
    path: pathSync.join(projectPath, path),
    content,
    encoding: "utf-8",
  });
}

const writeOutput = (request: ExportRequest, path: string, content: string) =>
  writeProjectFile(request.projectPath, path, content);

/** The template the front matter names (`latex-template:`), else the one chosen. */
async function latexTemplate(request: ExportRequest): Promise<ProjectText | undefined> {
  const named = frontMatter(request.markdown).meta["latex-template"];
  if (named) return readBesideFile(request, named);
  if (!request.latexTemplate) return undefined;
  const text = await readProjectFile(request.projectPath, request.latexTemplate);
  return { path: request.latexTemplate, text };
}

/** Converts the manuscript to LaTeX beside it, citing the project's bibliographies. */
async function exportLatex(request: ExportRequest): Promise<ExportResult> {
  const template = await latexTemplate(request);
  const latex = markdownToLatex(request.markdown, {
    template: template?.text,
    bibliographies: request.bibliographies.map((bib) =>
      markdownRelativePath(request.filePath, bib).replace(/\.bib$/i, ""),
    ),
  });
  const path = outputPath(request.filePath, "tex");
  await writeOutput(request, path, latex);
  const uncopied =
    template && isDocumentTemplate(template.text)
      ? await copySupportFiles(request.projectPath, template.path, path, request.projectFiles)
      : [];
  return { path, missing: [], uncopied };
}

export type ConvertRequest = {
  projectPath: string;
  /** Project-relative path of the `.tex` manuscript. */
  filePath: string;
  source: string;
  /** Project-relative path of the venue's sample `.tex`. */
  template: string;
  projectFiles: readonly string[];
};

/** `paper.tex` with `kit/iclr2026_conference.tex` becomes `paper-iclr2026_conference.tex`. */
export function convertedPath(filePath: string, template: string): string {
  const stem = pathSync.basename(template).replace(/\.tex$/i, "");
  return filePath.replace(/(\.tex)?$/i, `-${stem}.tex`);
}

/** Writes a copy of a LaTeX manuscript in another venue's template, beside the original. */
export async function convertLatexManuscript(request: ConvertRequest): Promise<ExportResult> {
  const template = await readProjectFile(request.projectPath, request.template);
  const { tex, packages } = convertLatexTemplate(request.source, template);
  const path = convertedPath(request.filePath, request.template);
  await writeProjectFile(request.projectPath, path, tex);
  const uncopied = await copySupportFiles(
    request.projectPath,
    request.template,
    path,
    request.projectFiles,
  );
  return { path, missing: [], uncopied, packages };
}

/** Renders the manuscript with formatted citations and saves it as HTML, LaTeX or prints it. */
export async function exportManuscript(
  request: ExportRequest,
  format: ExportFormat,
): Promise<ExportResult> {
  if (format === "latex") return exportLatex(request);
  const sources = await Promise.all(
    request.bibliographies.map((path) =>
      readProjectFile(request.projectPath, path).catch(() => ""),
    ),
  );
  const records = sources.flatMap((text) => parseBibliographyRecords(text));
  const { meta } = frontMatter(request.markdown);
  const style = await loadCitationStyle(await styleXml(request, meta.csl), fetchAsset);
  const rendered = await renderManuscript({
    markdown: request.markdown,
    records,
    style,
    referencesTitle: request.referencesTitle,
    // The saved HTML keeps relative sources, which resolve beside it; the printed copy
    // needs the URLs the preview uses.
    resolveImage: format === "pdf" ? request.resolveImage : undefined,
  });
  if (format === "pdf") {
    const path = outputPath(request.filePath, "pdf");
    if (!(await savePdf(request.projectPath, path, rendered.html))) {
      await printDocument(rendered.html);
      return { missing: rendered.missing };
    }
    return { path, missing: rendered.missing };
  }
  const path = outputPath(request.filePath, "html");
  await writeOutput(request, path, rendered.html);
  return { path, missing: rendered.missing };
}
