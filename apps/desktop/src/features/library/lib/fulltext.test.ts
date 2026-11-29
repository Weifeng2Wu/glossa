import { describe, expect, it } from "vitest";
import { containsAll, searchableText, snippet } from "./fulltext";

describe("full-text search", () => {
  it("normalises PDF text for matching", () => {
    expect(searchableText("Back-\n  propagation   through Tímé")).toBe(
      "backpropagation through time",
    );
    expect(searchableText("state-of-the-art")).toBe("state-of-the-art");
  });

  it("requires every term", () => {
    const text = searchableText("Gradient descent with momentum");
    expect(containsAll(text, ["momentum", "gradient"])).toBe(true);
    expect(containsAll(text, ["momentum", "adam"])).toBe(false);
    expect(containsAll(undefined, ["x"])).toBe(false);
    expect(containsAll(text, [])).toBe(false);
  });

  it("excerpts the text around the first term", () => {
    const text = `${"a ".repeat(50)}needle${" b".repeat(50)}`;
    expect(snippet(text, ["needle"], 6)).toBe("…a a a needle b b b…");
    expect(snippet("short needle", ["needle"])).toBe("short needle");
    expect(snippet(text, ["absent"])).toBe("");
  });
});
