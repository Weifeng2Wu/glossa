import { describe, expect, it } from "vitest";
import { canvasRegion, captureName, captureRect, figureSnippet } from "./pdf-capture";

describe("pdf capture", () => {
  it("normalises drags in any direction and ignores clicks", () => {
    const bounds = { width: 600, height: 800 };
    expect(captureRect({ x: 300, y: 400 }, { x: 100, y: 50 }, bounds)).toEqual({
      x: 100,
      y: 50,
      width: 200,
      height: 350,
    });
    expect(captureRect({ x: 550, y: 10 }, { x: 900, y: -20 }, bounds)).toEqual({
      x: 550,
      y: 0,
      width: 50,
      height: 10,
    });
    expect(captureRect({ x: 10, y: 10 }, { x: 14, y: 40 }, bounds)).toBeNull();
  });

  it("scales to the canvas resolution", () => {
    expect(
      canvasRegion({ x: 10, y: 20, width: 100, height: 50 }, { width: 500 }, { width: 1000 }),
    ).toEqual({ x: 20, y: 40, width: 200, height: 100 });
  });

  it("names captures after the PDF and page", () => {
    expect(captureName("papers/Attention Is All.pdf", 3)).toBe("Attention-Is-All-p3.png");
    expect(captureName("C:\\x\\.pdf", 1)).toBe("figure-p1.png");
  });

  it("cites the source in Markdown and LaTeX", () => {
    expect(figureSnippet("markdown", "../images/a-p3.png", 3, "vaswani2017")).toBe(
      "![](../images/a-p3.png)\n*[@vaswani2017, p. 3]*\n",
    );
    expect(figureSnippet("latex", "images/a-p3.png", 3, "vaswani2017")).toContain(
      "\\caption{Adapted from \\cite[p.~3]{vaswani2017}.}\n  \\label{fig:vaswani2017-p3}",
    );
    expect(figureSnippet("markdown", "a.png", 2, undefined)).toBe("![](a.png)\n*p. 2*\n");
  });
});
