import type { Monaco } from "@monaco-editor/react";
import type { languages } from "monaco-editor";

/** A light Typst grammar: markup, `#` code, `$` math, references, labels and raw text. */
export const typstLanguage: languages.IMonarchLanguage = {
  tokenPostfix: ".typst",
  tokenizer: {
    root: [
      [/\/\/.*$/, "comment"],
      [/\/\*/, "comment", "@blockComment"],
      [/^\s*=+\s.*$/, "heading"],
      [/```/, "verbatim", "@raw"],
      [/`[^`]*`/, "verbatim"],
      [/\$/, "math", "@math"],
      [/\\./, "escape"],
      [/#(?:let|set|show|import|include|if|else|for|while|return)\b/, "keyword"],
      [/#[a-zA-Z_][\w-]*(?:\.[a-zA-Z_][\w-]*)*/, "name"],
      [/@[\w:.-]*[\w-]/, "reference"],
      [/<[\w:.-]+>/, "reference"],
      [/\*[^*\n]+\*/, "strong"],
      [/_[^_\n]+_/, "emphasis"],
      [/"(?:[^"\\]|\\.)*"/, "attribute"],
      [/[[\](){}]/, "delimiter"],
    ],
    blockComment: [
      [/\*\//, "comment", "@pop"],
      [/[^*]+|\*/, "comment"],
    ],
    raw: [
      [/```/, "verbatim", "@pop"],
      [/[^`]+|`/, "verbatim"],
    ],
    math: [
      [/\\\$/, "math"],
      [/\$/, "math", "@pop"],
      [/[^$\\]+|\\/, "math"],
    ],
  },
};

const registered = new WeakSet<Monaco>();

export function registerTypstLanguage(monaco: Monaco) {
  if (registered.has(monaco)) return;
  registered.add(monaco);
  monaco.languages.register({ id: "typst", extensions: [".typ"], aliases: ["Typst"] });
  monaco.languages.setLanguageConfiguration("typst", {
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: [
      ["[", "]"],
      ["(", ")"],
      ["{", "}"],
    ],
    autoClosingPairs: [
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: "{", close: "}" },
      { open: "$", close: "$" },
      { open: '"', close: '"' },
    ],
  });
  monaco.languages.setMonarchTokensProvider("typst", typstLanguage);
}
