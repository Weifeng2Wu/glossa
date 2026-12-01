import type { FileNode } from "@/types/files";

/**
 * Files LaTeX writes next to `<base>.tex`: the list `latex_clean_aux_files` removes
 * (src-tauri/src/commands/latex.rs), plus SyncTeX data. The PDF stays a sibling.
 */
const LATEX_ARTIFACTS = [
  ".aux",
  ".log",
  ".out",
  ".toc",
  ".lof",
  ".lot",
  ".fls",
  ".fdb_latexmk",
  ".bbl",
  ".blg",
  ".nav",
  ".snm",
  ".vrb",
  ".synctex.gz",
];

/** Whether `node` is a LaTeX source with build artifacts listed underneath. */
export function hasBuildArtifacts(node: FileNode): boolean {
  return node.type === "file" && /\.tex$/i.test(node.name) && !!node.children?.length;
}

/**
 * Lists each `<base>.tex`'s build artifacts as its children instead of its siblings.
 * Only files with the same base name and a known artifact extension move; every other
 * file stays where it is.
 */
export function nestBuildArtifacts(nodes: readonly FileNode[]): FileNode[] {
  const sources = new Set(
    nodes
      .filter((node) => node.type === "file" && /\.tex$/i.test(node.name))
      .map((node) => node.name.slice(0, -4)),
  );
  const artifacts = new Map<string, FileNode[]>();
  for (const node of nodes) {
    if (node.type !== "file") continue;
    const ext = LATEX_ARTIFACTS.find((suffix) => node.name.endsWith(suffix));
    const base = ext ? node.name.slice(0, -ext.length) : undefined;
    if (base === undefined || !sources.has(base)) continue;
    artifacts.set(base, [...(artifacts.get(base) ?? []), node]);
  }
  const moved = new Set([...artifacts.values()].flat().map((node) => node.path));
  return nodes
    .filter((node) => !moved.has(node.path))
    .map((node) => {
      if (node.type === "directory")
        return node.children ? { ...node, children: nestBuildArtifacts(node.children) } : node;
      const children = /\.tex$/i.test(node.name)
        ? artifacts.get(node.name.slice(0, -4))
        : undefined;
      return children ? { ...node, children: [...(node.children ?? []), ...children] } : node;
    });
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Folders first, then natural, case-insensitive order (`fig2` before `fig10`). */
export function sortFileTree(nodes: readonly FileNode[]): FileNode[] {
  return [...nodes]
    .sort((a, b) =>
      a.type === b.type ? collator.compare(a.name, b.name) : a.type === "directory" ? -1 : 1,
    )
    .map((node) => (node.children ? { ...node, children: sortFileTree(node.children) } : node));
}
