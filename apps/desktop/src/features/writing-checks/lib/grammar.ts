import { invoke } from "@tauri-apps/api/core";
import { maskNonProse } from "./prose";
import type { WritingChecks } from "./settings";

export type GrammarIssue = {
  start: number;
  end: number;
  message: string;
  replacements: string[];
  rule: string;
};

/** Rules that only react to the spaces left where markup was masked out. */
const IGNORED_RULES = new Set([
  "WHITESPACE_RULE",
  "COMMA_PARENTHESIS_WHITESPACE",
  "CONSECUTIVE_SPACES",
]);
const TEXT_LIMIT = 50_000;

/** Reads a LanguageTool `/v2/check` response; issues that lie only in masked markup are dropped. */
export function parseLanguageTool(body: string, masked: string): GrammarIssue[] {
  const data = JSON.parse(body) as { matches?: unknown };
  if (!Array.isArray(data.matches)) return [];
  return data.matches.flatMap((value) => {
    const match = (value ?? {}) as Record<string, unknown>;
    const rule = (match.rule ?? {}) as { id?: unknown };
    const start = Number(match.offset);
    const end = start + Number(match.length);
    const ruleId = typeof rule.id === "string" ? rule.id : "";
    if (!Number.isInteger(start) || !(end > start) || IGNORED_RULES.has(ruleId)) return [];
    if (!masked.slice(start, end).trim()) return [];
    const replacements = (Array.isArray(match.replacements) ? match.replacements : [])
      .map((replacement) => (replacement as { value?: unknown })?.value)
      .filter((replacement): replacement is string => typeof replacement === "string")
      .slice(0, 5);
    return {
      start,
      end,
      message: typeof match.message === "string" ? match.message : ruleId,
      replacements,
      rule: ruleId,
    };
  });
}

/** Checks the prose of a document with the user's LanguageTool server. */
export async function checkGrammar(
  text: string,
  language: string,
  settings: Pick<WritingChecks, "grammarEndpoint" | "grammarLanguage">,
): Promise<GrammarIssue[]> {
  if (!settings.grammarEndpoint.trim()) throw new Error("GRAMMAR_CONFIG");
  const masked = maskNonProse(text, language);
  if (masked.length > TEXT_LIMIT) throw new Error("GRAMMAR_TOO_LONG");
  const body = await invoke<string>("grammar_check", {
    endpoint: settings.grammarEndpoint,
    language: settings.grammarLanguage,
    text: masked,
  });
  return parseLanguageTool(body, masked);
}
