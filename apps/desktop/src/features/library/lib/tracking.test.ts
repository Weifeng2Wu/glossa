import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_METADATA } from "./bibtex";
import type { LibraryItem } from "./library";
import {
  arxivSearchExpression,
  checkLibrary,
  citationNetwork,
  fetchFeed,
  type LiteratureFeed,
  libraryMatch,
  markSeen,
  trackingDoi,
} from "./tracking";

const mock = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
vi.mock("@/lib/storage/app-storage", () => ({
  appStorage: { getItem: () => null, setItem: () => undefined },
}));

const item = (key: string, doi: string, arxiv = "") =>
  ({ key, doi, arxiv, title: key }) as LibraryItem;
const work = (id: string, doi: string, extra: Record<string, unknown> = {}) => ({
  id: `https://openalex.org/${id}`,
  doi: `https://doi.org/${doi}`,
  title: `Work ${id}`,
  ...extra,
});

beforeEach(() => {
  mock.invoke.mockReset();
});

describe("identity", () => {
  it("tracks arXiv preprints by their DataCite DOI", () => {
    expect(trackingDoi({ doi: " 10.1/ABC ", arxiv: "" })).toBe("10.1/abc");
    expect(trackingDoi({ doi: "", arxiv: "1706.03762" })).toBe("10.48550/arxiv.1706.03762");
    expect(trackingDoi({ doi: "", arxiv: "" })).toBe("");
    const items = [item("a", "10.1/x"), item("b", "", "1706.03762")];
    expect(libraryMatch(items, { ...EMPTY_METADATA, doi: "10.1/X" })?.key).toBe("a");
    expect(libraryMatch(items, { ...EMPTY_METADATA, arxiv: "1706.03762" })?.key).toBe("b");
    expect(libraryMatch(items, { ...EMPTY_METADATA, title: "x" })).toBeUndefined();
  });
});

describe("checkLibrary", () => {
  it("batches DOIs and maps retractions and citation counts back to entries", async () => {
    const items = Array.from({ length: 60 }, (_, index) => item(`k${index}`, `10.1/${index}`));
    items.push(item("nodoi", ""), item("bad", "10.1/a b"));
    mock.invoke.mockImplementation(async (_command, { query }) =>
      String(query).startsWith("10.1/0|")
        ? JSON.stringify({
            results: [
              work("W1", "10.1/0", { is_retracted: true, cited_by_count: 3 }),
              work("W2", "10.1/1", { cited_by_count: 7 }),
            ],
          })
        : JSON.stringify({ results: [] }),
    );
    const report = await checkLibrary(items);
    expect(mock.invoke).toHaveBeenCalledTimes(2);
    expect(String(mock.invoke.mock.calls[0]?.[1].query).split("|")).toHaveLength(50);
    expect(report.works).toEqual({
      k0: { citedBy: 3, retracted: true },
      k1: { citedBy: 7, retracted: false },
    });
  });
});

describe("citationNetwork", () => {
  it("resolves the work, then fetches what it cites and what cites it", async () => {
    mock.invoke.mockImplementation(async (_command, { source, query }) => {
      if (source === "openalex-doi") return JSON.stringify({ results: [work("W9", query)] });
      if (source === "openalex-references")
        return JSON.stringify({ results: [work("W1", "10.1/r")] });
      return JSON.stringify({ results: [work("W2", "10.1/c"), work("W3", "10.1/d")] });
    });
    const network = await citationNetwork({ doi: "10.1/x", arxiv: "" });
    expect(network?.work.id).toBe("W9");
    expect(network?.references.map((entry) => entry.id)).toEqual(["W1"]);
    expect(network?.citations.map((entry) => entry.id)).toEqual(["W2", "W3"]);
    expect(mock.invoke).toHaveBeenCalledWith("library_lookup", {
      source: "openalex-citations",
      query: "W9",
    });
    expect(await citationNetwork({ doi: "", arxiv: "" })).toBeNull();
  });

  it("returns nothing for papers OpenAlex does not know", async () => {
    mock.invoke.mockRejectedValue("LIBRARY_NOT_FOUND");
    expect(await citationNetwork({ doi: "10.1/x", arxiv: "" })).toBeNull();
  });
});

describe("feeds", () => {
  it("turns keywords into an arXiv search and keeps expressions", () => {
    expect(arxivSearchExpression(" graph  (neural) ")).toBe("all:graph AND all:neural");
    expect(arxivSearchExpression("cat:cs.CL AND abs:retrieval")).toBe(
      "cat:cs.CL AND abs:retrieval",
    );
  });

  it("marks papers new only after the first check", async () => {
    mock.invoke.mockResolvedValue(
      JSON.stringify({ results: [work("W1", "10.1/a"), work("W2", "10.1/b")] }),
    );
    const feed: LiteratureFeed = {
      id: "f",
      name: "GNN",
      source: "openalex",
      query: "graph neural",
      seen: [],
    };
    const first = await fetchFeed(feed);
    expect(first.map((entry) => entry.fresh)).toEqual([false, false]);
    const seen = markSeen({ ...feed, seen: ["W0"] }, first.slice(1));
    expect(seen.seen).toEqual(["W0", "W2"]);
    expect((await fetchFeed(seen)).map((entry) => [entry.id, entry.fresh])).toEqual([
      ["W1", true],
      ["W2", false],
    ]);
  });
});
