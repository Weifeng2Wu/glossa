import { describe, expect, it, vi } from "vitest";
import { storedFolderState, storeFolderState } from "./folder-state";

const stored = new Map<string, string>();
vi.mock("@/lib/storage/app-storage", () => ({
  appStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  },
}));

describe("file tree folder state", () => {
  it("remembers each project's folders separately", () => {
    expect(storedFolderState("/a")).toBeUndefined();
    storeFolderState("/a", { figures: false, "figures/raw": true });
    storeFolderState("/b", { notes: true });
    expect(storedFolderState("/a")).toEqual({ figures: false, "figures/raw": true });
    expect(storedFolderState("/b")).toEqual({ notes: true });
  });

  it("ignores malformed data", () => {
    stored.set(`glossa-file-tree-v1:${encodeURIComponent("/bad")}`, "{");
    expect(storedFolderState("/bad")).toBeUndefined();
    stored.set(`glossa-file-tree-v1:${encodeURIComponent("/list")}`, "[true]");
    expect(storedFolderState("/list")).toBeUndefined();
    stored.set(
      `glossa-file-tree-v1:${encodeURIComponent("/mixed")}`,
      JSON.stringify({ src: false, docs: "yes" }),
    );
    expect(storedFolderState("/mixed")).toEqual({ src: false });
  });
});
