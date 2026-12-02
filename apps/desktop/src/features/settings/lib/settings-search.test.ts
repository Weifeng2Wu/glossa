import { describe, expect, it } from "vitest";
import { matchesSettingsQuery, type SettingsSection, searchSettings } from "./settings-search";

const item = (id: string, ...terms: string[]) => ({ id, terms, node: id });
const sections: SettingsSection[] = [
  {
    id: "display",
    tab: "general",
    title: "显示",
    items: [item("fontSize", "字号", "编辑器文字大小"), item("lineNumbers", "行号", "相对行号")],
  },
  {
    id: "terminal",
    tab: "terminal",
    title: "终端",
    items: [item("terminalFontSize", "字号"), item("shell", "Shell")],
  },
  { id: "translation", tab: "translation", title: "翻译", terms: ["DeepL"], render: () => null },
  { id: "shortcuts", tab: "shortcuts", title: "快捷键", filtersItself: true, render: () => null },
];
const ids = (query: string) =>
  searchSettings(sections, query).map((section) => [
    section.id,
    ...(section.items?.map((entry) => entry.id) ?? []),
  ]);

describe("settings search", () => {
  it("returns nothing without a query", () => {
    expect(searchSettings(sections, "   ")).toEqual([]);
  });
  it("finds individual rows by label, description and option text", () => {
    expect(ids("行号")).toEqual([["display", "lineNumbers"], ["shortcuts"]]);
    expect(ids("相对")).toEqual([["display", "lineNumbers"], ["shortcuts"]]);
  });
  it("keeps every row when the section title matches", () => {
    expect(ids("终端")).toEqual([["terminal", "terminalFontSize", "shell"], ["shortcuts"]]);
  });
  it("combines words across the section title and a row", () => {
    expect(ids("终端 字号")).toEqual([["terminal", "terminalFontSize"], ["shortcuts"]]);
    expect(ids("字号")).toEqual([
      ["display", "fontSize"],
      ["terminal", "terminalFontSize"],
      ["shortcuts"],
    ]);
  });
  it("matches self-contained panels by their terms, case-insensitively", () => {
    expect(ids("deepl")).toEqual([["translation"], ["shortcuts"]]);
    expect(matchesSettingsQuery("SHELL", ["Shell path"])).toBe(true);
  });
});
