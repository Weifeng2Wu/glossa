"use client";

import type { Monaco } from "@monaco-editor/react";
import type { editor, languages } from "monaco-editor";
import { useEffect, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/features/i18n";
import { checkGrammar, type GrammarIssue } from "./grammar";
import { proseWords } from "./prose";
import {
  addToDictionary,
  readWritingChecks,
  WRITING_CHECKS_EVENT,
  type WritingChecks,
} from "./settings";
import { loadSpeller, misspellings } from "./spelling";

const PROSE_LANGUAGES = ["markdown", "latex"];
const SPELLING = "spelling";
const GRAMMAR = "grammar";
const ADD_WORD = "glossa.addToDictionary";
const CHECK_GRAMMAR = "glossa.checkGrammar";

/** Grammar issues of each model, for their quick fixes. */
const grammarIssues = new WeakMap<editor.ITextModel, GrammarIssue[]>();
const registered = new WeakSet<Monaco>();
/** Kept current by the hook, so quick fixes follow the interface language. */
const labels = { add: (word: string) => word };

/** Quick fixes for both checks, registered once per Monaco instance. */
function registerQuickFixes(monaco: Monaco) {
  if (registered.has(monaco)) return;
  registered.add(monaco);
  monaco.editor.registerCommand(ADD_WORD, (_accessor: unknown, word: unknown) => {
    if (typeof word === "string") addToDictionary(word);
  });
  const provider: languages.CodeActionProvider = {
    provideCodeActions: async (model, _range, context) => {
      const actions: languages.CodeAction[] = [];
      for (const marker of context.markers) {
        const range = {
          startLineNumber: marker.startLineNumber,
          startColumn: marker.startColumn,
          endLineNumber: marker.endLineNumber,
          endColumn: marker.endColumn,
        };
        const fix = (text: string): languages.CodeAction => ({
          title: text,
          kind: "quickfix",
          diagnostics: [marker],
          edit: {
            edits: [{ resource: model.uri, versionId: undefined, textEdit: { range, text } }],
          },
        });
        if (marker.source === SPELLING) {
          const word = model.getValueInRange(range);
          const speller = await loadSpeller().catch(() => null);
          for (const suggestion of speller?.suggest(word).slice(0, 5) ?? [])
            actions.push(fix(suggestion));
          actions.push({
            title: labels.add(word),
            kind: "quickfix",
            diagnostics: [marker],
            command: { id: ADD_WORD, title: labels.add(word), arguments: [word] },
          });
        } else if (marker.source === GRAMMAR) {
          const start = model.getOffsetAt({
            lineNumber: range.startLineNumber,
            column: range.startColumn,
          });
          const issue = grammarIssues.get(model)?.find((candidate) => candidate.start === start);
          for (const replacement of issue?.replacements ?? []) actions.push(fix(replacement));
        }
      }
      return { actions, dispose: () => undefined };
    },
  };
  for (const language of PROSE_LANGUAGES)
    monaco.languages.registerCodeActionProvider(language, provider, {
      providedCodeActionKinds: ["quickfix"],
    });
}

function markers(
  model: editor.ITextModel,
  ranges: readonly { start: number; end: number; message: string }[],
  source: string,
  severity: number,
): editor.IMarkerData[] {
  return ranges.map(({ start, end, message }) => {
    const from = model.getPositionAt(start);
    const to = model.getPositionAt(end);
    return {
      severity,
      source,
      message,
      startLineNumber: from.lineNumber,
      startColumn: from.column,
      endLineNumber: to.lineNumber,
      endColumn: to.column,
    };
  });
}

/**
 * Spell checking as you type and on-demand grammar checking for Markdown and LaTeX
 * documents in a Monaco editor. Misspellings are quiet info underlines; grammar issues
 * from LanguageTool are warnings that clear on the next edit.
 */
export function useWritingChecks(
  instance: editor.IStandaloneCodeEditor | null,
  monaco: Monaco | null,
  ready: boolean,
) {
  const { t } = useI18n();
  const { toast } = useToast();
  const [settings, setSettings] = useState<WritingChecks>(readWritingChecks);

  useEffect(() => {
    const update = () => setSettings(readWritingChecks());
    window.addEventListener(WRITING_CHECKS_EVENT, update);
    return () => window.removeEventListener(WRITING_CHECKS_EVENT, update);
  }, []);

  // Spelling.
  useEffect(() => {
    const model = instance?.getModel();
    if (!ready || !monaco || !model || !PROSE_LANGUAGES.includes(model.getLanguageId())) return;
    labels.add = (word) => t("writing.addToDictionary", { word });
    registerQuickFixes(monaco);
    if (!settings.spelling) return;
    let cancelled = false;
    const update = async () => {
      const speller = await loadSpeller().catch(() => null);
      if (cancelled || !speller || model.isDisposed()) return;
      const wrong = misspellings(
        proseWords(model.getValue(), model.getLanguageId()),
        speller,
        settings.dictionary,
      );
      monaco.editor.setModelMarkers(
        model,
        SPELLING,
        markers(
          model,
          wrong.map((word) => ({ ...word, message: t("writing.misspelled", { word: word.word }) })),
          SPELLING,
          monaco.MarkerSeverity.Info,
        ),
      );
    };
    let timer = setTimeout(update, 300);
    const subscription = model.onDidChangeContent(() => {
      clearTimeout(timer);
      timer = setTimeout(update, 600);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      subscription.dispose();
      if (!model.isDisposed()) monaco.editor.setModelMarkers(model, SPELLING, []);
    };
  }, [instance, monaco, ready, settings.spelling, settings.dictionary, t]);

  // Grammar, from the editor's context menu.
  useEffect(() => {
    const model = instance?.getModel();
    if (
      !ready ||
      !monaco ||
      !instance ||
      !model ||
      !PROSE_LANGUAGES.includes(model.getLanguageId())
    )
      return;
    let clearOnEdit: { dispose: () => void } | undefined;
    const action = instance.addAction({
      id: CHECK_GRAMMAR,
      label: t("writing.checkGrammar"),
      contextMenuGroupId: "1_modification",
      contextMenuOrder: 9,
      run: async () => {
        const current = readWritingChecks();
        if (!current.grammarEndpoint) return toast(t("writing.grammarNotConfigured"), "info");
        try {
          const issues = await checkGrammar(model.getValue(), model.getLanguageId(), current);
          if (model.isDisposed()) return;
          grammarIssues.set(model, issues);
          monaco.editor.setModelMarkers(
            model,
            GRAMMAR,
            markers(model, issues, GRAMMAR, monaco.MarkerSeverity.Warning),
          );
          toast(
            issues.length
              ? t("writing.grammarIssues", { count: issues.length })
              : t("writing.grammarClean"),
            issues.length ? "info" : "success",
          );
          clearOnEdit?.dispose();
          clearOnEdit = model.onDidChangeContent(() => {
            clearOnEdit?.dispose();
            clearOnEdit = undefined;
            monaco.editor.setModelMarkers(model, GRAMMAR, []);
          });
        } catch (error) {
          toast(t("writing.grammarFailed", { error: String(error) }), "error");
        }
      },
    });
    return () => {
      action.dispose();
      clearOnEdit?.dispose();
      if (!model.isDisposed()) monaco.editor.setModelMarkers(model, GRAMMAR, []);
    };
  }, [instance, monaco, ready, t, toast]);
}
