import nspell, { type NSpell } from "nspell";
import type { ProseWord } from "./prose";

let speller: Promise<NSpell> | null = null;

async function asset(path: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error("SPELLING_DICTIONARY_UNAVAILABLE");
  return response.text();
}

/** The English (US) Hunspell dictionary, loaded once from the app's own assets. */
export function loadSpeller(): Promise<NSpell> {
  speller ??= Promise.all([asset("/dictionaries/en-US.aff"), asset("/dictionaries/en-US.dic")])
    .then(([aff, dic]) => nspell(aff, dic))
    .catch((error: unknown) => {
      speller = null;
      throw error;
    });
  return speller;
}

/** Words the dictionary does not know and the user has not added; each word is checked once. */
export function misspellings(
  words: readonly ProseWord[],
  spell: Pick<NSpell, "correct">,
  dictionary: readonly string[],
): ProseWord[] {
  const known = new Set(dictionary.map((word) => word.toLowerCase()));
  const verdicts = new Map<string, boolean>();
  return words.filter(({ word }) => {
    let wrong = verdicts.get(word);
    if (wrong === undefined) {
      wrong = !known.has(word.toLowerCase()) && !spell.correct(word);
      verdicts.set(word, wrong);
    }
    return wrong;
  });
}
