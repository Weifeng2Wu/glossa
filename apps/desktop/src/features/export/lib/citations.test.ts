import { describe, expect, it } from "vitest";
import { findCitations } from "./citations";

const items = (text: string) => findCitations(text).map((cluster) => cluster.items);

describe("findCitations", () => {
  it("reads keys, prefixes, locators and suffixes", () => {
    expect(items("As shown [@vaswani2017].")).toEqual([[{ id: "vaswani2017" }]]);
    expect(items("[see @a, p. 33; also @b, chap. 2, emphasis added]")).toEqual([
      [
        { id: "a", prefix: "see ", label: "page", locator: "33" },
        { id: "b", prefix: "also ", label: "chapter", locator: "2", suffix: ", emphasis added" },
      ],
    ]);
    expect(items("[@a, pp. 33-35, 38]")).toEqual([
      [{ id: "a", label: "page", locator: "33-35, 38" }],
    ]);
    expect(items("[@a, 12]")).toEqual([[{ id: "a", label: "page", locator: "12" }]]);
    expect(items("[-@smith04]")).toEqual([[{ id: "smith04", "suppress-author": true }]]);
    expect(items("[@doe:2020.v2]")).toEqual([[{ id: "doe:2020.v2" }]]);
  });

  it("ignores links, emails and brackets without keys", () => {
    expect(items("[@a](https://x.org) [mail me@x.org] [note] [[wiki]] [x; y]")).toEqual([]);
  });

  it("reports ranges for replacement", () => {
    const text = "A [@a] and [@b; @c].";
    expect(findCitations(text).map(({ start, end }) => text.slice(start, end))).toEqual([
      "[@a]",
      "[@b; @c]",
    ]);
  });
});
