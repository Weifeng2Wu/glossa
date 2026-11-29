import { describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke, convertFileSrc: vi.fn() }));
vi.mock("@/lib/storage/app-storage", () => ({
  appStorage: { getItem: () => null, setItem: () => undefined },
}));

import type { LibraryItem } from "./library";
import {
  cosine,
  embeddingKeyScope,
  paperText,
  paperVectors,
  rankBySimilarity,
  textHash,
} from "./semantic";

describe("semantic search", () => {
  it("scores by cosine similarity and ranks above the threshold", () => {
    expect(cosine([1, 0], [1, 0])).toBe(1);
    expect(cosine([1, 0], [0, 1])).toBe(0);
    expect(cosine([0, 0], [1, 1])).toBe(0);
    const vectors = new Map([
      ["near", [0.9, 0.1]],
      ["far", [0, 1]],
      ["mid", [0.6, 0.6]],
    ]);
    expect(rankBySimilarity([1, 0], vectors).map(({ key }) => key)).toEqual(["near", "mid"]);
  });

  it("describes papers and hashes texts stably", () => {
    const item = {
      title: "T",
      authors: ["A B"],
      venue: "V",
      year: "2020",
      tags: ["x"],
    } as LibraryItem;
    expect(paperText(item, "y".repeat(5000))).toBe(`T\nA B\nV\n2020\nx\n${"y".repeat(3000)}`);
    expect(textHash("abc")).toBe(textHash("abc"));
    expect(textHash("abc")).not.toBe(textHash("abd"));
    expect(embeddingKeyScope(" https://api.x.org/v1/ ")).toBe(
      '["","embedding","https://api.x.org/v1"]',
    );
  });

  it("embeds uncached papers in batches", async () => {
    mock.invoke.mockImplementation(async (_command, { texts }: { texts: string[] }) =>
      texts.map((text) => [text.length, 1]),
    );
    const papers = Array.from({ length: 40 }, (_, index) => ({
      key: `k${index}`,
      text: "x".repeat(index + 1),
    }));
    const progress: number[] = [];
    const vectors = await paperVectors({ endpoint: "https://e", model: "m" }, papers, (done) =>
      progress.push(done),
    );
    expect(mock.invoke).toHaveBeenCalledTimes(2);
    expect(vectors.get("k39")).toEqual([40, 1]);
    expect(progress).toEqual([0, 32]);
  });
});
