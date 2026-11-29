"use client";

import { XIcon } from "@phosphor-icons/react";
import { useEffect, useId, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/features/i18n";
import {
  GRAMMAR_LANGUAGES,
  readWritingChecks,
  WRITING_CHECKS_EVENT,
  writeWritingChecks,
} from "../lib/settings";

/** Settings for spell checking and the optional LanguageTool grammar server. */
export function WritingChecksSettings() {
  const { t } = useI18n();
  const id = useId();
  const [settings, setSettings] = useState(readWritingChecks);
  const [endpoint, setEndpoint] = useState(settings.grammarEndpoint);

  useEffect(() => {
    const update = () => setSettings(readWritingChecks());
    window.addEventListener(WRITING_CHECKS_EVENT, update);
    return () => window.removeEventListener(WRITING_CHECKS_EVENT, update);
  }, []);

  const saveEndpoint = () => {
    const value = endpoint.trim().replace(/\/+$/, "");
    setEndpoint(value);
    if (value !== settings.grammarEndpoint) writeWritingChecks({ grammarEndpoint: value });
  };

  return (
    <section
      aria-label={t("writing.title")}
      className="mb-5 rounded-lg border border-border bg-background p-5 shadow-sm"
    >
      <h3 className="text-sm font-semibold">{t("writing.title")}</h3>
      <p className="mb-4 mt-1 text-xs leading-relaxed text-muted">{t("writing.description")}</p>
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={`${id}-spelling`} className="text-sm">
            {t("writing.spelling")}
            <span className="mt-0.5 block text-xs text-muted">{t("writing.spellingDesc")}</span>
          </label>
          <Switch
            id={`${id}-spelling`}
            checked={settings.spelling}
            onCheckedChange={(spelling) => writeWritingChecks({ spelling })}
          />
        </div>
        <div className="space-y-2 rounded-md border border-border p-3">
          <label htmlFor={`${id}-endpoint`} className="text-xs font-medium">
            {t("writing.grammarServer")}
          </label>
          <div className="flex gap-2">
            <input
              id={`${id}-endpoint`}
              className="settings-control min-w-0 flex-1"
              type="url"
              inputMode="url"
              placeholder="https://api.languagetool.org"
              value={endpoint}
              onChange={(event) => setEndpoint(event.target.value)}
              onBlur={saveEndpoint}
              onKeyDown={(event) => {
                if (event.key === "Enter") saveEndpoint();
              }}
            />
            <select
              aria-label={t("writing.grammarLanguage")}
              className="settings-control w-32"
              value={settings.grammarLanguage}
              onChange={(event) => writeWritingChecks({ grammarLanguage: event.target.value })}
            >
              {GRAMMAR_LANGUAGES.map((language) => (
                <option key={language} value={language}>
                  {language === "auto" ? t("writing.autoLanguage") : language}
                </option>
              ))}
            </select>
          </div>
          <p className="text-[11px] leading-relaxed text-muted">{t("writing.grammarPrivacy")}</p>
        </div>
        {settings.dictionary.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium">
              {t("writing.dictionary", { count: settings.dictionary.length })}
            </p>
            <ul className="flex max-h-32 flex-wrap gap-1 overflow-y-auto">
              {settings.dictionary.map((word) => (
                <li key={word}>
                  <button
                    type="button"
                    aria-label={t("writing.removeWord", { word })}
                    className="inline-flex items-center gap-1 rounded-full bg-surface-tertiary py-0.5 pl-2 pr-1.5 text-[11px] text-muted transition-colors duration-150 hover:text-foreground"
                    onClick={() =>
                      writeWritingChecks({
                        dictionary: settings.dictionary.filter((entry) => entry !== word),
                      })
                    }
                  >
                    {word}
                    <XIcon aria-hidden="true" weight="bold" className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
