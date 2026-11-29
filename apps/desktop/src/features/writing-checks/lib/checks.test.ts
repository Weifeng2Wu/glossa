import { describe, expect, it } from "vitest";
import { parseLanguageTool } from "./grammar";
import { proseWords } from "./prose";
import { misspellings } from "./spelling";

describe("misspellings", () => {
  it("checks each word once and respects the user's dictionary", () => {
    const checked: string[] = [];
    const spell = {
      correct: (word: string) => {
        checked.push(word);
        return !["recieve", "Glossa"].includes(word);
      },
    };
    const words = proseWords("We recieve data. Glossa can recieve it.", "markdown");
    expect(misspellings(words, spell, ["glossa"]).map(({ word, start }) => [word, start])).toEqual([
      ["recieve", 3],
      ["recieve", 28],
    ]);
    expect(checked.filter((word) => word === "recieve")).toHaveLength(1);
    expect(checked).not.toContain("Glossa");
  });
});

describe("parseLanguageTool", () => {
  it("keeps prose issues with their replacements and drops masked ones", () => {
    const masked = "He go home.      ";
    const body = JSON.stringify({
      matches: [
        {
          message: "Possible agreement error",
          offset: 3,
          length: 2,
          replacements: [{ value: "goes" }, { value: "went" }],
          rule: { id: "HE_VERB_AGR" },
        },
        { message: "Spaces", offset: 11, length: 4, replacements: [], rule: { id: "SOME_RULE" } },
        { message: "Whitespace", offset: 2, length: 1, rule: { id: "WHITESPACE_RULE" } },
        { message: "Broken", offset: "x", length: 1, rule: {} },
      ],
    });
    expect(parseLanguageTool(body, masked)).toEqual([
      {
        start: 3,
        end: 5,
        message: "Possible agreement error",
        replacements: ["goes", "went"],
        rule: "HE_VERB_AGR",
      },
    ]);
    expect(parseLanguageTool("{}", masked)).toEqual([]);
  });
});
