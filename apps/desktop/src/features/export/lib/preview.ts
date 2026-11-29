import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import {
  type CitationContext,
  citationItems,
  formatCitations,
  frontMatter,
  type Node,
  type RenderOptions,
} from "./render";

/** How a draft's citations read in a style, for the live preview. */
export type CitationPreview = {
  /** Source text of each citation cluster (`[@a, p. 3]`) and its rendering. */
  citations: ReadonlyMap<string, string>;
  /** Bibliography entries of the cited works, as plain text. */
  bibliography: string[];
};

/** Formats a draft's citations without rendering the rest of it. */
export function citationPreview(
  markdown: string,
  records: RenderOptions["records"],
  style: RenderOptions["style"],
): CitationPreview {
  const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
  const tree = parser.runSync(parser.parse(frontMatter(markdown).body)) as Node;
  const context: CitationContext = {
    items: citationItems(records),
    style,
    cited: [],
    missing: new Set(),
    rendered: [],
  };
  formatCitations(tree, context);
  let bibliography: string[] = [];
  if (context.engine && context.cited.length) {
    context.engine.setOutputFormat("text");
    const result = context.engine.makeBibliography();
    if (result) bibliography = result[1].map((entry) => entry.trim()).filter(Boolean);
  }
  return { citations: new Map(context.rendered), bibliography };
}
