"use client";

import { useId } from "react";
import { useI18n } from "@/features/i18n";
import type { EditorSettings } from "../lib/editor-settings";
import { FONT_PRESETS } from "../lib/font-stacks";
import { useSystemFonts } from "../lib/use-system-fonts";
import { FontFamilySelect, SystemFontStatus } from "./font-family-select";
import { SettingRow } from "./settings-fields";

const FONT_FIELDS = ["uiFontFamily", "textFontFamily", "codeFontFamily"] as const;

export function FontSettings({
  settings,
  onChange,
}: {
  settings: EditorSettings;
  onChange: (updates: Partial<EditorSettings>) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const { fonts, status, retry } = useSystemFonts();

  return (
    <>
      {FONT_FIELDS.map((field) => (
        <SettingRow
          key={field}
          label={t(`settings.fonts.${field}`)}
          description={t(`settings.fonts.${field}Desc`)}
          htmlFor={`${id}-${field}`}
          descriptionId={`${id}-${field}-description`}
        >
          <FontFamilySelect
            id={`${id}-${field}`}
            describedBy={`${id}-${field}-description`}
            value={settings[field]}
            onChange={(font) => onChange({ [field]: font })}
            presets={FONT_PRESETS.map((preset) => ({
              value: preset,
              label: t(`settings.fonts.${preset}`),
            }))}
            fonts={fonts}
          />
        </SettingRow>
      ))}
      <SystemFontStatus fonts={fonts} status={status} retry={retry} />
    </>
  );
}
