import { describe, expect, it } from "vitest";
import { appendReferences, attachmentPath, planImport } from "./actions";
import { attachmentPaths, detectImportFormat, parseImport } from "./import-formats";

describe("detectImportFormat", () => {
  it("recognises formats by content, then by extension", () => {
    expect(detectImportFormat("\uFEFF[{}]")).toBe("csl-json");
    expect(detectImportFormat("TY  - JOUR\nER  - ")).toBe("ris");
    expect(detectImportFormat("PMID- 1\nTI  - x")).toBe("medline");
    expect(detectImportFormat("% comment\n@article{a,}")).toBe("bibtex");
    expect(detectImportFormat("", "empty.bib")).toBe("bibtex");
    expect(detectImportFormat("plain notes")).toBeNull();
    expect(() => parseImport("plain notes")).toThrow("LIBRARY_INVALID_IMPORT");
  });
});

describe("attachmentPaths", () => {
  it("reads Zotero, JabRef and plain file fields", () => {
    expect(attachmentPaths("Full Text PDF:files/12/Paper.pdf:application/pdf")).toEqual([
      "files/12/Paper.pdf",
    ]);
    expect(
      attachmentPaths(
        "Full Text PDF:C\\:\\\\Users\\\\me\\\\Zotero\\\\a.pdf:application/pdf;Snapshot:x.html:text/html",
      ),
    ).toEqual(["C:\\Users\\me\\Zotero\\a.pdf"]);
    expect(attachmentPaths("papers/a.pdf; papers/b.PDF")).toEqual(["papers/a.pdf", "papers/b.PDF"]);
    expect(attachmentPaths("file:///C:/papers/a.pdf")).toEqual(["C:/papers/a.pdf"]);
    expect(attachmentPaths("file:///Users/me/a.pdf")).toEqual(["/Users/me/a.pdf"]);
  });

  it("resolves relative attachments beside the export", () => {
    expect(attachmentPath("/home/me/export/lib.bib", "files/1/a.pdf")).toBe(
      "/home/me/export/files/1/a.pdf",
    );
    expect(attachmentPath("C:\\Exports\\lib.ris", "files/1/a.pdf")).toBe(
      "C:\\Exports\\files\\1\\a.pdf",
    );
    expect(attachmentPath("/x/lib.bib", "/abs/a.pdf")).toBe("/abs/a.pdf");
  });
});

describe("parseImport", () => {
  it("keeps BibTeX fields and moves file links to attachments", () => {
    const [entry] = parseImport(
      "@article{smith2020,\n  title = {Deep {Nets}},\n  author = {Smith, Jo},\n  keywords = {ml, vision},\n  file = {Full Text:files/1/smith.pdf:application/pdf}\n}",
    );
    expect(entry).toEqual({
      type: "article",
      key: "smith2020",
      fields: { title: "Deep {Nets}", author: "Smith, Jo", keywords: "ml, vision" },
      attachments: ["files/1/smith.pdf"],
    });
  });

  it("reads RIS records from Zotero, EndNote and Mendeley", () => {
    const ris = [
      "TY  - JOUR",
      "TI  - Attention Is All You Need",
      "AU  - Vaswani, Ashish",
      "AU  - Shazeer, Noam",
      "PY  - 2017/12/06/",
      "T2  - Advances in Neural Information Processing Systems",
      "SP  - 5998",
      "EP  - 6008",
      "DO  - https://doi.org/10.5555/3295222.3295349",
      "KW  - transformers",
      "KW  - attention",
      "AB  - The dominant sequence",
      "  transduction models.",
      "L1  - files/7/Vaswani.pdf",
      "ER  - ",
      "",
      "TY  - CHAP",
      "T1  - A Chapter",
      "A1  - Doe, Jane",
      "T2  - The Book",
      "Y1  - 2001",
      "ER  - ",
      "TY  - JOUR",
      "ER  - ",
    ].join("\r\n");
    const [article, chapter, ...rest] = parseImport(ris);
    expect(rest).toEqual([]);
    expect(article).toEqual({
      type: "article",
      key: undefined,
      fields: {
        title: "Attention Is All You Need",
        author: "Vaswani, Ashish and Shazeer, Noam",
        year: "2017",
        journal: "Advances in Neural Information Processing Systems",
        pages: "5998--6008",
        doi: "10.5555/3295222.3295349",
        keywords: "transformers, attention",
        abstract: "The dominant sequence transduction models.",
      },
      attachments: ["files/7/Vaswani.pdf"],
    });
    expect(chapter?.fields).toMatchObject({
      booktitle: "The Book",
      author: "Doe, Jane",
      year: "2001",
    });
  });

  it("reads CSL JSON with citation keys", () => {
    const json = JSON.stringify([
      {
        id: "http://zotero.org/users/1/items/ABC",
        "citation-key": "lecun2015",
        type: "article-journal",
        title: "Deep learning",
        author: [{ family: "LeCun", given: "Yann" }, { literal: "OpenAI" }],
        issued: { "date-parts": [[2015, 5, 28]] },
        "container-title": "Nature",
        page: "436-444",
        DOI: "10.1038/nature14539",
        keyword: "deep learning; review",
      },
      {
        id: "bad id with spaces",
        type: "book",
        title: "Untitled Book",
        issued: { raw: "c. 1999" },
      },
      { type: "article" },
    ]);
    const [article, book, ...rest] = parseImport(json);
    expect(rest).toEqual([]);
    expect(article).toMatchObject({
      type: "article",
      key: "lecun2015",
      fields: {
        author: "LeCun, Yann and OpenAI",
        year: "2015",
        journal: "Nature",
        pages: "436--444",
        keywords: "deep learning, review",
      },
    });
    expect(book).toMatchObject({ type: "book", key: undefined, fields: { year: "1999" } });
  });

  it("reads MEDLINE (.nbib) exports from PubMed", () => {
    const nbib = [
      "PMID- 31452104",
      "TI  - Deep learning for medical image analysis: a",
      "      review.",
      "FAU - Smith, John A",
      "AU  - Smith JA",
      "DP  - 2019 Aug",
      "JT  - Nature medicine",
      "VI  - 25",
      "PG  - 1200-10",
      "LID - 10.1038/s41591-019-0000-0 [doi]",
      "OT  - imaging",
      "",
      "PMID- 2",
      "TI  - Second.",
    ].join("\n");
    const [first, second] = parseImport(nbib);
    expect(first?.fields).toMatchObject({
      title: "Deep learning for medical image analysis: a review",
      author: "Smith, John A",
      year: "2019",
      journal: "Nature medicine",
      pages: "1200--10",
      doi: "10.1038/s41591-019-0000-0",
      url: "https://pubmed.ncbi.nlm.nih.gov/31452104/",
      keywords: "imaging",
    });
    expect(second?.fields.title).toBe("Second");
  });
});

describe("batch import", () => {
  const files = (initial = "") => {
    const disk = new Map([["references.bib", initial]]);
    return {
      disk,
      files: {
        projectPath: "/p",
        readFile: async (path: string) => disk.get(path) ?? null,
        writeFile: async (path: string, content: string) => void disk.set(path, content),
      },
    };
  };

  it("skips references the library has, and duplicates within the import", () => {
    const references = parseImport(
      [
        "@article{a, title={Known by DOI}, doi={10.1/X}}",
        "@article{b, title={Known by arXiv}, eprint={1706.03762}}",
        "@article{c, title={Attention Is All You Need}, year={2017}}",
        "@article{d, title={Attention is all you need!}, year={2017}}",
        "@article{e, title={Fresh paper about graphs}, year={2020}}",
      ].join("\n"),
    );
    const { fresh, duplicates } = planImport(
      [{ key: "x", doi: "10.1/x", arxiv: "1706.03762" }],
      references,
    );
    expect(fresh.map((reference) => reference.key)).toEqual(["c", "e"]);
    expect(duplicates).toBe(3);
  });

  it("appends every new entry in one write and renames clashing keys", async () => {
    const { disk, files: project } = files("@misc{taken, title = {Old}}\n");
    const added = await appendReferences(
      project,
      [{ key: "taken", doi: "", arxiv: "" }],
      ["references.bib"],
      [
        {
          type: "article",
          key: "taken",
          fields: { title: "New Paper", author: "Lee, Ann", year: "2021" },
          attachments: [],
        },
        { type: "misc", fields: { title: "No Key" }, attachments: [], file: "papers/n.pdf" },
      ],
    );
    expect(added).toEqual(["lee2021new", "no"]);
    expect(disk.get("references.bib")).toBe(
      "@misc{taken, title = {Old}}\n\n@article{lee2021new,\n  title = {New Paper},\n  author = {Lee, Ann},\n  year = {2021},\n}\n\n@misc{no,\n  title = {No Key},\n  file = {papers/n.pdf},\n}\n",
    );
  });
});
