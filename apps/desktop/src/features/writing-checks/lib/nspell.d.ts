// The subset of nspell (https://github.com/wooorm/nspell) the spell checker uses.
declare module "nspell" {
  export type NSpell = {
    correct(word: string): boolean;
    suggest(word: string): string[];
  };
  export default function nspell(aff: string, dic: string): NSpell;
}
