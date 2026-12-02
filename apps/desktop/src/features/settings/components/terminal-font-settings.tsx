"use client";

import { useId } from "react";
import { useI18n } from "@/features/i18n";
import { useSystemFonts } from "../lib/use-system-fonts";
import { FontFamilySelect, SystemFontStatus } from "./font-family-select";
import { SettingRow } from "./settings-fields";

export function TerminalFontSettings({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const systemFonts = useSystemFonts();

  return (
    <>
      <SettingRow
        label={t("settings.terminalSection.fontFamily")}
        description={t("settings.terminalSection.fontFamilyDesc")}
        htmlFor={id}
        descriptionId={`${id}-description`}
      >
        <FontFamilySelect
          id={id}
          describedBy={`${id}-description`}
          value={value}
          onChange={onChange}
          presets={[
            { value: "", label: t("settings.terminalSection.fontAuto") },
            { value: "geist-mono", label: "Geist Mono" },
            { value: "monospace", label: t("settings.terminalSection.fontSystemMono") },
          ]}
          fonts={systemFonts.fonts}
        />
      </SettingRow>
      <SystemFontStatus {...systemFonts} />
    </>
  );
}
