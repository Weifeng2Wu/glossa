import { describe, expect, it, vi } from "vitest";
import type { LibraryItem } from "../lib/library";
import { libraryMenuItems } from "./library-menu";

const item = {
  key: "a",
  title: "A",
  status: "unread",
  doi: "10.1/a",
  arxiv: "",
  url: "",
  file: "papers/a.pdf",
} as LibraryItem;
const base = {
  t: (key: string) => key,
  onCite: vi.fn(),
  onOpenBeside: vi.fn(),
  onStatus: vi.fn(),
  onLiteratureNote: vi.fn(),
  onEditEntry: vi.fn(),
};
const labels = (handlers: Parameters<typeof libraryMenuItems>[1]) =>
  libraryMenuItems(item, handlers).map((entry) => entry.label);

describe("libraryMenuItems", () => {
  it("offers dialog actions only where the host has them", () => {
    const tree = labels({ ...base, onShowInLibrary: vi.fn() });
    expect(tree).toContain("library.showInLibrary");
    expect(tree).not.toContain("library.editTags");
    expect(tree).not.toContain("common.remove");
    expect(tree).not.toContain("library.network.open");

    const panel = labels({
      ...base,
      onAttach: vi.fn(),
      onEditTags: vi.fn(),
      onEditCollections: vi.fn(),
      onCitationNetwork: vi.fn(),
      onRemove: vi.fn(),
      onRevealFile: vi.fn(),
    });
    expect(panel).toEqual(
      expect.arrayContaining([
        "library.revealInTree",
        "library.editTags",
        "library.network.open",
        "common.remove",
      ]),
    );
    expect(panel).not.toContain("library.showInLibrary");
  });

  it("runs the reveal action with the PDF path", () => {
    const onRevealFile = vi.fn();
    libraryMenuItems(item, { ...base, onRevealFile })
      .find((entry) => entry.label === "library.revealInTree")
      ?.onClick();
    expect(onRevealFile).toHaveBeenCalledWith("papers/a.pdf");
  });
});
