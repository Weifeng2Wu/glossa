import { appStorage } from "@/lib/storage/app-storage";

/** What the app remembers about one manuscript, per project on this device. */
export type ManuscriptSettings = {
  /** Words the author aims to reach. */
  goal?: number;
  /** Venue format-check skill the manuscript is checked against. */
  venue?: string;
  /** That venue's phase, e.g. `review` or `final`; empty for its default. */
  phase?: string;
  /** Submitted for double-blind review (general checks, without a venue). */
  anonymous?: boolean;
  /** Word count at the end of each day, by `YYYY-MM-DD`. */
  history: Record<string, number>;
};

const KEY = "glossa-manuscript-v1:";
const HISTORY_DAYS = 120;
/** Dispatched on `window` when a manuscript's settings or history change. */
export const MANUSCRIPT_EVENT = "glossa-manuscript";

/** The local calendar day, as `YYYY-MM-DD`. */
export function dayOf(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

type Store = Record<string, ManuscriptSettings>;

const positive = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : undefined;

function read(projectPath: string): Store {
  try {
    const value: unknown = JSON.parse(
      appStorage.getItem(KEY + encodeURIComponent(projectPath)) ?? "{}",
    );
    if (!value || typeof value !== "object") return {};
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([path, raw]) => {
        const entry = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
        const history = Object.fromEntries(
          Object.entries((entry.history as Record<string, unknown>) ?? {}).filter(
            ([day, words]) => /^\d{4}-\d{2}-\d{2}$/.test(day) && typeof words === "number",
          ),
        ) as Record<string, number>;
        return [
          path,
          {
            goal: positive(entry.goal),
            venue: typeof entry.venue === "string" && entry.venue ? entry.venue : undefined,
            phase: typeof entry.phase === "string" && entry.phase ? entry.phase : undefined,
            anonymous: entry.anonymous === true,
            history,
          },
        ];
      }),
    );
  } catch {
    return {};
  }
}

function write(projectPath: string, store: Store) {
  try {
    appStorage.setItem(KEY + encodeURIComponent(projectPath), JSON.stringify(store));
  } catch {}
  if (typeof window !== "undefined") window.dispatchEvent(new Event(MANUSCRIPT_EVENT));
}

export function manuscriptSettings(projectPath: string, path: string): ManuscriptSettings {
  return read(projectPath)[path] ?? { history: {} };
}

export function updateManuscript(
  projectPath: string,
  path: string,
  change: Partial<Omit<ManuscriptSettings, "history">>,
) {
  const store = read(projectPath);
  store[path] = { ...(store[path] ?? { history: {} }), ...change };
  write(projectPath, store);
}

/** Records the current word count as today's; keeps the last 120 days. */
export function recordWords(projectPath: string, path: string, words: number, now = new Date()) {
  const store = read(projectPath);
  const entry = store[path] ?? { history: {} };
  const today = dayOf(now);
  if (entry.history[today] === words) return;
  const days = Object.keys({ ...entry.history, [today]: words })
    .sort()
    .slice(-HISTORY_DAYS);
  const history = Object.fromEntries(
    days.map((day) => [day, day === today ? words : (entry.history[day] ?? 0)]),
  );
  store[path] = { ...entry, history };
  write(projectPath, store);
}

export type DayProgress = { day: string; words: number; written: number };

/**
 * Words at the end of each recorded day and how many were written that day, compared with
 * the day before it was last recorded; newest first.
 */
export function dailyProgress(history: Record<string, number>, limit = 14): DayProgress[] {
  const days = Object.keys(history).sort();
  return days
    .map((day, index) => {
      const words = history[day] ?? 0;
      const previous = index > 0 ? (history[days[index - 1] ?? ""] ?? words) : words;
      return { day, words, written: words - previous };
    })
    .reverse()
    .slice(0, limit);
}

/** Words written today, against the last day before it. */
export function writtenToday(history: Record<string, number>, now = new Date()): number {
  return dailyProgress(history, 1).find((entry) => entry.day === dayOf(now))?.written ?? 0;
}
