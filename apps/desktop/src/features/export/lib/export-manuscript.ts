import { invoke } from "@tauri-apps/api/core";
import { parseBibliographyRecords } from "@/features/editor/lib/bibliography";
import { markdownRelativePath } from "@/features/editor/lib/markdown";
import { pathSync } from "@/lib/path";
import { markdownToLatex } from "./latex";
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
};

export type ExportResult = { path?: string; missing: string[] };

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

/** A project file named in the front matter, beside the document or from the project root. */
function readBeside(request: ExportRequest, path: string) {
  const directory = pathSync.dirname(request.filePath);
  const beside = directory && directory !== "." ? `${directory}/${path}` : path;
  return readProjectFile(request.projectPath, beside).catch(() =>
    readProjectFile(request.projectPath, path),
  );
}

const outputPath = (request: ExportRequest, extension: string) =>
  `${request.filePath.replace(/\.(md|markdown|mdown)$/i, "")}.${extension}`;

async function writeOutput(request: ExportRequest, path: string, content: string) {
  await invoke("write_file", {
    path: pathSync.join(request.projectPath, path),
    content,
    encoding: "utf-8",
  });
}

/** Converts the manuscript to LaTeX beside it, citing the project's bibliographies. */
async function exportLatex(request: ExportRequest): Promise<ExportResult> {
  const templatePath = frontMatter(request.markdown).meta["latex-template"];
  const latex = markdownToLatex(request.markdown, {
    template: templatePath ? await readBeside(request, templatePath) : undefined,
    bibliographies: request.bibliographies.map((bib) =>
      markdownRelativePath(request.filePath, bib).replace(/\.bib$/i, ""),
    ),
  });
  const path = outputPath(request, "tex");
  await writeOutput(request, path, latex);
  return { path, missing: [] };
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
    await printDocument(rendered.html);
    return { missing: rendered.missing };
  }
  const path = outputPath(request, "html");
  await writeOutput(request, path, rendered.html);
  return { path, missing: rendered.missing };
}
