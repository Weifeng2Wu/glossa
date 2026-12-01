import { describe, expect, it } from "vitest";
import { type CloudSnapshot, cloudErrorKey, groupSnapshots } from "./cloud-backup";

const snapshot = (
  key: string,
  project: string,
  projectId: string | null,
  createdAt: string,
): CloudSnapshot => ({
  key,
  project,
  projectId,
  createdAt,
  device: projectId ? "laptop" : null,
});

describe("groupSnapshots", () => {
  const history = [
    snapshot("a", "paper", "id-paper", "2026-12-03T00:00:00.000Z"),
    snapshot("b", "thesis-v2", "id-thesis", "2026-12-02T00:00:00.000Z"),
    snapshot("c", "paper", "id-other-paper", "2026-12-01T12:00:00.000Z"),
    snapshot("d", "thesis", "id-thesis", "2026-12-01T00:00:00.000Z"),
    snapshot("e", "thesis", null, "2026-11-01T00:00:00.000Z"),
  ];

  it("keeps same-named projects apart and renamed projects together", () => {
    const groups = groupSnapshots(history, null);
    expect(groups.map((group) => [group.id, group.snapshots.map((item) => item.key)])).toEqual([
      ["id-paper", ["a"]],
      ["id-thesis", ["b", "d"]],
      ["id-other-paper", ["c"]],
      ["legacy:thesis", ["e"]],
    ]);
    expect(groups[1]?.name).toBe("thesis-v2");
    expect(groups.some((group) => group.current)).toBe(false);
  });

  it("puts the open project first", () => {
    const groups = groupSnapshots(history, "id-other-paper");
    expect(groups.map((group) => group.id)).toEqual([
      "id-other-paper",
      "id-paper",
      "id-thesis",
      "legacy:thesis",
    ]);
    expect(groups[0]?.current).toBe(true);
  });
});

it("maps an unreadable project identity to its own message", () => {
  expect(cloudErrorKey("CLOUD_PROJECT_ID")).toBe("cloudBackup.errors.projectId");
});
