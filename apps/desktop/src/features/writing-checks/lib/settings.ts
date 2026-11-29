import { appStorage } from "@/lib/storage/app-storage";

export type WritingChecks = {
  /** Underline misspelt English words in Markdown and LaTeX. */
  spelling: boolean;
  /** A LanguageTool server; empty means grammar checking is off and no text leaves the app. */
  grammarEndpoint: string;
  /** LanguageTool language code, or `auto`. */
  grammarLanguage: string;
  /** Words the user added; compared without case. */
  dictionary: string[];
};

export const DEFAULT_WRITING_CHECKS: WritingChecks = {
  spelling: true,
  grammarEndpoint: "",
  grammarLanguage: "auto",
  dictionary: [],
};

export const GRAMMAR_LANGUAGES = [
  "auto",
  "en-US",
  "en-GB",
  "de-DE",
  "fr",
  "es",
  "pt-PT",
  "nl",
  "zh-CN",
];

const KEY = "glossa-writing-checks-v1";
/** Dispatched on `window` whenever the settings change. */
export const WRITING_CHECKS_EVENT = "glossa-writing-checks";

export function readWritingChecks(): WritingChecks {
  try {
    const value: unknown = JSON.parse(appStorage.getItem(KEY) ?? "{}");
    const stored = value && typeof value === "object" ? (value as Partial<WritingChecks>) : {};
    return {
      spelling:
        typeof stored.spelling === "boolean" ? stored.spelling : DEFAULT_WRITING_CHECKS.spelling,
      grammarEndpoint: typeof stored.grammarEndpoint === "string" ? stored.grammarEndpoint : "",
      grammarLanguage:
        typeof stored.grammarLanguage === "string" &&
        GRAMMAR_LANGUAGES.includes(stored.grammarLanguage)
          ? stored.grammarLanguage
          : "auto",
      dictionary: Array.isArray(stored.dictionary)
        ? stored.dictionary.filter((word): word is string => typeof word === "string")
        : [],
    };
  } catch {
    return DEFAULT_WRITING_CHECKS;
  }
}

export function writeWritingChecks(change: Partial<WritingChecks>): WritingChecks {
  const next = { ...readWritingChecks(), ...change };
  try {
    appStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
  window.dispatchEvent(new Event(WRITING_CHECKS_EVENT));
  return next;
}

/** Adds a word to the user's dictionary. */
export function addToDictionary(word: string) {
  const { dictionary } = readWritingChecks();
  if (dictionary.some((entry) => entry.toLowerCase() === word.toLowerCase())) return;
  writeWritingChecks({ dictionary: [...dictionary, word].sort() });
}
