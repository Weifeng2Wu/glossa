/** A dragged region in CSS pixels of the page element. */
export type CaptureRect = { x: number; y: number; width: number; height: number };

/** Normalises a drag between two points, clamped to the page; tiny drags are ignored. */
export function captureRect(
  start: { x: number; y: number },
  end: { x: number; y: number },
  bounds: { width: number; height: number },
): CaptureRect | null {
  const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max);
  const x1 = clamp(Math.min(start.x, end.x), bounds.width);
  const y1 = clamp(Math.min(start.y, end.y), bounds.height);
  const x2 = clamp(Math.max(start.x, end.x), bounds.width);
  const y2 = clamp(Math.max(start.y, end.y), bounds.height);
  return x2 - x1 >= 8 && y2 - y1 >= 8 ? { x: x1, y: y1, width: x2 - x1, height: y2 - y1 } : null;
}

/** The same region in canvas pixels, which may be denser than CSS pixels. */
export function canvasRegion(
  rect: CaptureRect,
  page: { width: number },
  canvas: { width: number },
) {
  const ratio = canvas.width / page.width;
  return {
    x: Math.round(rect.x * ratio),
    y: Math.round(rect.y * ratio),
    width: Math.max(1, Math.round(rect.width * ratio)),
    height: Math.max(1, Math.round(rect.height * ratio)),
  };
}

/** File name for a capture: the PDF's name and the page, e.g. `vaswani-p3.png`. */
export function captureName(pdfPath: string, page: number): string {
  const stem = (pdfPath.replace(/\\/g, "/").split("/").pop() ?? "figure").replace(/\.pdf$/i, "");
  const safe = stem.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "") || "figure";
  return `${safe}-p${page}.png`;
}

/**
 * What to insert for a captured figure: an image with its source cited, as Markdown or as a
 * LaTeX figure. `href` is the image path as the target document should reference it.
 */
export function figureSnippet(
  language: string,
  href: string,
  page: number,
  key: string | undefined,
): string {
  if (language === "latex") {
    const label = `fig:${(key ?? href.split("/").pop() ?? "capture").replace(/[^\w:-]+/g, "-")}-p${page}`;
    const caption = key ? `Adapted from \\cite[p.~${page}]{${key}}.` : `Page ${page}.`;
    return [
      "\\begin{figure}[htbp]",
      "  \\centering",
      `  \\includegraphics[width=\\linewidth]{${href}}`,
      `  \\caption{${caption}}`,
      `  \\label{${label}}`,
      "\\end{figure}",
      "",
    ].join("\n");
  }
  const source = key ? `*[@${key}, p. ${page}]*` : `*p. ${page}*`;
  return `![](${href})\n${source}\n`;
}
