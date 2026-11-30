import { describe, expect, it, vi } from "vitest";
import {
  dailyProgress,
  dayOf,
  manuscriptSettings,
  recordWords,
  updateManuscript,
  writtenToday,
} from "./progress";

const stored = new Map<string, string>();
vi.mock("@/lib/storage/app-storage", () => ({
  appStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  },
}));

describe("writing progress", () => {
  it("records a word count per day and reports what was written", () => {
    recordWords("/p", "a.md", 1000, new Date(2026, 10, 27, 23));
    recordWords("/p", "a.md", 1400, new Date(2026, 10, 28, 9));
    recordWords("/p", "a.md", 1650, new Date(2026, 10, 28, 18));
    recordWords("/p", "a.md", 1600, new Date(2026, 10, 29, 10));
    const { history } = manuscriptSettings("/p", "a.md");
    expect(history).toEqual({ "2026-11-27": 1000, "2026-11-28": 1650, "2026-11-29": 1600 });
    expect(dailyProgress(history)).toEqual([
      { day: "2026-11-29", words: 1600, written: -50 },
      { day: "2026-11-28", words: 1650, written: 650 },
      { day: "2026-11-27", words: 1000, written: 0 },
    ]);
    expect(writtenToday(history, new Date(2026, 10, 29))).toBe(-50);
    expect(writtenToday(history, new Date(2026, 11, 1))).toBe(0);
    expect(dayOf(new Date(2026, 0, 5))).toBe("2026-01-05");
  });

  it("keeps settings and history together and rejects nonsense", () => {
    updateManuscript("/p", "b.tex", { goal: -3, venue: "iclr-2027-format-check", anonymous: true });
    recordWords("/p", "b.tex", 10, new Date(2026, 0, 1));
    expect(manuscriptSettings("/p", "b.tex")).toEqual({
      goal: undefined,
      venue: "iclr-2027-format-check",
      phase: undefined,
      anonymous: true,
      history: { "2026-01-01": 10 },
    });
    expect(manuscriptSettings("/other", "b.tex")).toEqual({ history: {} });
  });
});
