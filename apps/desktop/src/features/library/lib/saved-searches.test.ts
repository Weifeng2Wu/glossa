import { describe, expect, it, vi } from "vitest";
import { saveSearch, storedSearches } from "./saved-searches";

const stored = new Map<string, string>();
vi.mock("@/lib/storage/app-storage", () => ({
  appStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  },
}));

describe("saved searches", () => {
  it("adds, replaces by name, removes, and ignores malformed data", () => {
    const filter = {
      query: "author:hinton",
      status: "unread" as const,
      tag: null,
      collection: "Thesis",
      folder: "papers",
    };
    saveSearch("/p", { name: "Hinton", filter });
    saveSearch("/p", { name: " hinton ", filter: { ...filter, status: "read" } });
    expect(storedSearches("/p")).toEqual([
      { name: "hinton", filter: { ...filter, status: "read" } },
    ]);
    expect(storedSearches("/other")).toEqual([]);
    saveSearch("/p", { name: "HINTON", filter: null });
    expect(storedSearches("/p")).toEqual([]);
    stored.set(
      "glossa-library-searches-v1:%2Fp",
      JSON.stringify([{ name: "x", filter: { status: "?" } }, 3]),
    );
    expect(storedSearches("/p")).toEqual([]);
  });
});
