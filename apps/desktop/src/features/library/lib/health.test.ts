import { describe, expect, it } from "vitest";
import { libraryHealth, missingFields } from "./health";
import type { LibraryItem } from "./library";

const item = (key: string, extra: Partial<LibraryItem> = {}) =>
  ({ key, title: key, year: "", doi: "", arxiv: "", ...extra }) as LibraryItem;

describe("libraryHealth", () => {
  it("lists required fields that are missing, accepting biblatex alternatives", () => {
    expect(
      missingFields({ type: "article", fields: { title: "T", journaltitle: "J", date: "2020" } }),
    ).toEqual(["author"]);
    expect(
      missingFields({
        type: "book",
        fields: { editor: "E", title: "T", publisher: "P", year: "1" },
      }),
    ).toEqual([]);
    expect(missingFields({ type: "unknown", fields: {} })).toEqual(["title"]);
  });

  it("finds unused entries, incomplete ones and duplicates", () => {
    const items = [
      item("a", { doi: "10.1/x" }),
      item("b", { doi: "10.1/X" }),
      item("pre", { arxiv: "1706.03762", title: "Attention Is All You Need", year: "2017" }),
      item("pub", { title: "Attention is all you need", year: "2017", doi: "10.5/y" }),
      item("c"),
    ];
    const records = new Map<string, { type: string; fields: Record<string, string> }>([
      ["a", { type: "misc", fields: { title: "A", year: "2020" } }],
      ["c", { type: "article", fields: { title: "C" } }],
    ]);
    const report = libraryHealth(items, records, new Set(["a", "pre"]));
    expect(report.unused?.map((entry) => entry.key)).toEqual(["b", "pub", "c"]);
    expect(report.incomplete).toEqual([
      { item: items[4], fields: ["author", "journal|journaltitle", "year|date"] },
    ]);
    expect(report.duplicates.map((group) => group.map((entry) => entry.key))).toEqual([
      ["a", "b"],
      ["pre", "pub"],
    ]);
    expect(libraryHealth(items, records, "all").unused).toEqual([]);
    expect(libraryHealth(items, records, null).unused).toBeNull();
  });
});
