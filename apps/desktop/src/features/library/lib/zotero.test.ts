import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), convertFileSrc: vi.fn() }));
vi.mock("@/lib/storage/app-storage", () => ({
  appStorage: { getItem: () => null, setItem: () => undefined },
}));

import { mergeZotero, zoteroReference } from "./zotero";

const item = (
  key: string,
  title: string,
  extra: Record<string, unknown> = {},
  tags: string[] = [],
) => ({
  key,
  data: { itemType: "journalArticle", tags: tags.map((tag) => ({ tag })) },
  csljson: {
    id: key,
    type: "article-journal",
    title,
    issued: { "date-parts": [[2020]] },
    ...extra,
  },
});

describe("Zotero pull", () => {
  it("reads items with their Zotero key and tags, skipping notes", () => {
    const reference = zoteroReference(
      item(
        "ABCD1234",
        "Deep Learning",
        { author: [{ family: "LeCun", given: "Yann" }], DOI: "10.1038/n" },
        ["review"],
      ),
    );
    expect(reference).toMatchObject({
      key: undefined,
      fields: {
        title: "Deep Learning",
        doi: "10.1038/n",
        keywords: "review",
        zoterokey: "ABCD1234",
      },
    });
    expect(
      zoteroReference({ key: "X", data: { itemType: "note" }, csljson: { title: "n" } }),
    ).toBeNull();
  });

  it("updates matched entries, keeps the reader's fields and appends new ones", () => {
    const sources = new Map([
      [
        "references.bib",
        [
          "@misc{old, title = {Old title}, zoterokey = {ABCD1234}, readstatus = {read}, groups = {Thesis}, keywords = {mine}}",
          "@article{byDoi, title = {Graph nets}, doi = {10.5/g}, file = {papers/g.pdf}}",
          "@misc{other, title = {Untouched}}",
        ].join("\n\n"),
      ],
      ["extra.bib", "@misc{x, title = {X}}\n"],
    ]);
    const references = [
      zoteroReference(item("ABCD1234", "New title", {}, ["zotero-tag"])),
      zoteroReference(item("EFGH5678", "Graph nets", { DOI: "10.5/G" })),
      zoteroReference(item("IJKL9012", "Brand New Paper", { author: [{ family: "Lee" }] })),
    ].flatMap((reference) => reference ?? []);
    const result = mergeZotero(sources, "references.bib", references);
    expect([...result.texts.keys()]).toEqual(["references.bib"]);
    expect(result).toMatchObject({ added: 1, updated: 2 });
    const text = result.texts.get("references.bib") ?? "";
    expect(text).toContain("@article{old,\n  title = {New title},");
    expect(text).toMatch(/readstatus = \{read\}[\s\S]*groups = \{Thesis\}/);
    expect(text).toContain("keywords = {mine, zotero-tag}");
    expect(text).toMatch(
      /@article\{byDoi,[\s\S]*zoterokey = \{EFGH5678\}[\s\S]*file = \{papers\/g\.pdf\}/,
    );
    expect(text).toContain("@misc{other, title = {Untouched}}");
    expect(text.trimEnd().endsWith("zoterokey = {IJKL9012},\n}")).toBe(true);
    expect(text).toContain("@article{lee2020brand,");
    expect(mergeZotero(result.texts, "references.bib", references)).toMatchObject({
      added: 0,
      updated: 0,
    });
  });
});
