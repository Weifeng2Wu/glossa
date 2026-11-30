import { describe, expect, it, vi } from "vitest";
import { libraryFolderOf, outermostFolders, storedLibraryFolders } from "./library-folders";

const stored = new Map<string, string>();
vi.mock("@/lib/storage/app-storage", () => ({
  appStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  },
}));

describe("literature folders", () => {
  const folders = ["refs", "refs/2024", "reading/papers"];

  it("finds the outermost marked folder holding a path", () => {
    expect(libraryFolderOf(folders, "refs/2024/a.pdf")).toBe("refs");
    expect(libraryFolderOf(folders, "reading/papers")).toBe("reading/papers");
    expect(libraryFolderOf(folders, "reading/papers-old/a.pdf")).toBeUndefined();
    expect(libraryFolderOf(folders, "draft.md")).toBeUndefined();
  });

  it("drops folders inside another marked one", () => {
    expect(outermostFolders(folders)).toEqual(["refs", "reading/papers"]);
  });

  it("reads what was stored and ignores malformed data", () => {
    expect(storedLibraryFolders("/none")).toEqual({ folders: [], asked: false });
    stored.set(
      `glossa-library-folders-v1:${encodeURIComponent("/p")}`,
      JSON.stringify({ folders: ["papers", 3, ""], asked: true }),
    );
    expect(storedLibraryFolders("/p")).toEqual({ folders: ["papers"], asked: true });
    stored.set(`glossa-library-folders-v1:${encodeURIComponent("/bad")}`, "{");
    expect(storedLibraryFolders("/bad")).toEqual({ folders: [], asked: false });
  });
});
