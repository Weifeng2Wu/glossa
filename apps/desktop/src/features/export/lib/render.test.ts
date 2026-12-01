// @vitest-environment jsdom
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { BibliographyRecord } from "@/features/editor/lib/bibliography";
import { bibtexToCsl, splitNames } from "./csl-items";
import { frontMatter, renderManuscript } from "./render";
import { builtInStyleXml, loadCitationStyle } from "./styles";

const read = (path: string) => readFile(join(__dirname, "../../../../public", path), "utf8");
const style = async (id: Parameters<typeof builtInStyleXml>[0]) =>
  loadCitationStyle(await builtInStyleXml(id, read), read);

const records: Pick<BibliographyRecord, "type" | "key" | "fields">[] = [
  {
    type: "inproceedings",
    key: "vaswani2017",
    fields: {
      title: "Attention Is {All} You Need",
      author: "Vaswani, Ashish and Shazeer, Noam and Parmar, Niki",
      booktitle: "Advances in Neural Information Processing Systems",
      year: "2017",
      pages: "5998--6008",
    },
  },
  {
    type: "book",
    key: "goodfellow2016",
    fields: {
      title: "Deep Learning",
      author: "Ian Goodfellow",
      publisher: "MIT Press",
      year: "2016",
    },
  },
];

describe("BibTeX to CSL", () => {
  it("keeps braced institutions whole and maps fields", () => {
    expect(splitNames("{Barnes and Noble} and Doe, Jane and John Smith")).toEqual([
      "{Barnes and Noble}",
      "Doe, Jane",
      "John Smith",
    ]);
    expect(
      bibtexToCsl({
        type: "misc",
        key: "a",
        fields: {
          title: "X",
          author: "{World Health Organization}",
          eprint: "1706.03762",
          archiveprefix: "arXiv",
          month: "mar",
          year: "2020",
        },
      }),
    ).toEqual({
      id: "a",
      type: "article",
      title: "X",
      author: [{ literal: "World Health Organization" }],
      issued: { "date-parts": [[2020, 3]] },
      publisher: "arXiv",
      number: "arXiv:1706.03762",
      URL: "https://arxiv.org/abs/1706.03762",
    });
  });
});

describe("frontMatter", () => {
  it("reads simple YAML and strips it from the body", () => {
    const { body, meta } = frontMatter(
      '---\ntitle: "My Paper"\nauthor:\n  - Ann\n  - Bo\ncsl: ieee\nkeywords: [a, b]\n---\n# Intro\n',
    );
    expect(meta).toEqual({ title: "My Paper", author: "Ann, Bo", csl: "ieee", keywords: "a, b" });
    expect(body).toBe("# Intro\n");
    expect(frontMatter("# No front matter").meta).toEqual({});
  });
});

describe("renderManuscript", () => {
  const markdown = [
    "---",
    "title: Draft",
    "---",
    "Transformers [@vaswani2017, p. 3] changed NLP [see @goodfellow2016; @vaswani2017].",
    "",
    "Unknown [@nobody]. Code `[@vaswani2017]` and a [[notes/Idea|wiki link]].",
    "",
    "$$E = mc^2$$",
    "",
    '<script>alert(1)</script><b onclick="x()">bold</b>',
  ].join("\n");

  it("formats author-date citations and the bibliography", async () => {
    const { html, title, missing } = await renderManuscript({
      markdown,
      records,
      style: await style("apa"),
      referencesTitle: "References",
    });
    expect(title).toBe("Draft");
    expect(missing).toEqual(["nobody"]);
    expect(html).toContain("<h1>Draft</h1>");
    // Margin boxes keep the print dialog's own header and footer out of the PDF.
    expect(html).toMatch(/@page \{[^}]*@top-center \{ content: ""; \}/);
    expect(html).toContain("Transformers (Vaswani et al., 2017, p. 3) changed NLP");
    expect(html).toContain("(see Goodfellow, 2016; Vaswani et al., 2017)");
    expect(html).toContain("Unknown [nobody?]");
    expect(html).toMatch(/<code[^>]*>\[@vaswani2017\]<\/code>/);
    expect(html).toContain("a wiki link.");
    expect(html).toContain("<math");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onclick");
    expect(html).toMatch(/<section class="references hanging"><h2>References<\/h2>/);
    expect(html.indexOf("Goodfellow, I. (2016)")).toBeLessThan(html.indexOf("Vaswani, A."));
  });

  it("numbers citations in order of first use in numeric styles", async () => {
    const { html } = await renderManuscript({
      markdown: "A [@goodfellow2016]. B [@vaswani2017]. C [@goodfellow2016].",
      records,
      style: await style("ieee"),
      referencesTitle: "References",
    });
    expect(html).toContain("A [1]. B [2]. C [1].");
    expect(html.indexOf("[1]</div>")).toBeLessThan(html.indexOf("Goodfellow"));
  });

  it("formats GB/T 7714 and leaves documents without citations alone", async () => {
    const { html } = await renderManuscript({
      markdown: "见 [@vaswani2017]。",
      records,
      style: await style("china-national-standard-gb-t-7714-2015-numeric"),
      referencesTitle: "参考文献",
    });
    expect(html).toContain("见 [1]。");
    expect(html).toContain("<h2>参考文献</h2>");
    expect(html).toContain(
      "VASWANI A, SHAZEER N, PARMAR N. Attention Is All You Need[C]//Advances in Neural Information Processing Systems. 2017: 5998-6008.",
    );
    const plain = await renderManuscript({
      markdown: "Just text.",
      records,
      style: await style("nature"),
      referencesTitle: "References",
    });
    expect(plain.html).not.toContain('<section class="references');
  });

  it("rewrites image sources only when asked", async () => {
    const options = { markdown: "![fig](img/a.png)", records, referencesTitle: "R" };
    const saved = await renderManuscript({ ...options, style: await style("apa") });
    expect(saved.html).toContain('src="img/a.png"');
    const printed = await renderManuscript({
      ...options,
      style: await style("apa"),
      resolveImage: (source) => `asset://localhost/${source}`,
    });
    expect(printed.html).toContain('src="asset://localhost/img/a.png"');
  });
});

describe("citationPreview", () => {
  it("maps each cluster to its rendering and lists the bibliography as text", async () => {
    const { citationPreview } = await import("./preview");
    const { replaceCitations } = await import("./citations");
    const preview = citationPreview(
      "One [@goodfellow2016]. Two [@vaswani2017, p. 3; @goodfellow2016]. `[@code]`",
      records,
      await style("ieee"),
    );
    expect([...preview.citations]).toEqual([
      ["[@goodfellow2016]", "[1]"],
      ["[@vaswani2017, p. 3; @goodfellow2016]", "[1], [2, p. 3]"],
    ]);
    expect(preview.bibliography[0]).toMatch(/^\[1\]\s*I\. Goodfellow, Deep Learning/);
    expect(replaceCitations("See [@goodfellow2016] and [@other].", preview.citations)).toBe(
      "See [1] and [@other].",
    );
  });
});
