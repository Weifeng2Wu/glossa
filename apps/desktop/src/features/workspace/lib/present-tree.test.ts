import { describe, expect, it } from "vitest";
import type { FileNode } from "@/types/files";
import { hasBuildArtifacts, nestBuildArtifacts, sortFileTree } from "./present-tree";

const file = (path: string): FileNode => ({
  name: path.split("/").pop() ?? path,
  path,
  type: "file",
});
const dir = (path: string, children: FileNode[]): FileNode => ({
  name: path.split("/").pop() ?? path,
  path,
  type: "directory",
  children,
});
const names = (nodes: readonly FileNode[]) => nodes.map((node) => node.name);

describe("nestBuildArtifacts", () => {
  it("moves a source's artifacts underneath it and keeps its PDF a sibling", () => {
    const tree = nestBuildArtifacts([
      file("main.tex"),
      file("main.aux"),
      file("main.log"),
      file("main.synctex.gz"),
      file("main.pdf"),
    ]);
    expect(names(tree)).toEqual(["main.tex", "main.pdf"]);
    expect(names(tree[0]?.children ?? [])).toEqual(["main.aux", "main.log", "main.synctex.gz"]);
    expect(tree[0] && hasBuildArtifacts(tree[0])).toBe(true);
  });

  it("leaves files without a matching source alone", () => {
    const tree = nestBuildArtifacts([file("main.tex"), file("notes.log"), file("main.aux.bak")]);
    expect(names(tree)).toEqual(["main.tex", "notes.log", "main.aux.bak"]);
    expect(tree[0]?.children).toBeUndefined();
  });

  it("only matches within the same folder", () => {
    const tree = nestBuildArtifacts([file("main.tex"), dir("chap", [file("chap/main.aux")])]);
    expect(names(tree[1]?.children ?? [])).toEqual(["main.aux"]);
    expect(tree[0]?.children).toBeUndefined();
  });
});

describe("sortFileTree", () => {
  it("puts folders first and sorts naturally, ignoring case", () => {
    const tree = sortFileTree([
      file("fig10.png"),
      file("Zeta.tex"),
      file("fig2.png"),
      dir("sections", []),
      file("alpha.tex"),
    ]);
    expect(names(tree)).toEqual(["sections", "alpha.tex", "fig2.png", "fig10.png", "Zeta.tex"]);
  });
});
