"use client";

import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { useEffect, useId, useState } from "react";
import { SettingsSection } from "@/components/ui/settings-section";
import { useI18n } from "@/features/i18n";
import {
  deleteDiscoveryKey,
  OPENALEX_API_URL,
  readDiscoveryKeysStatus,
  SEMANTIC_SCHOLAR_API_URL,
  saveDiscoveryKey,
} from "../lib/discover";

/** Optional API keys for OpenAlex and Semantic Scholar literature discovery and metadata lookups. */
export function DiscoveryApiSettings() {
  const { t } = useI18n();
  const id = useId();
  const [openAlexKey, setOpenAlexKey] = useState("");
  const [s2Key, setS2Key] = useState("");
  const [saved, setSaved] = useState({ openalex: false, semanticscholar: false });
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void readDiscoveryKeysStatus().then(setSaved);
  }, []);

  const openExternal = (url: string) => {
    void import("@tauri-apps/plugin-shell").then(({ open }) => open(url));
  };

  const save = async () => {
    setStatus(null);
    const trimmedOpenAlex = openAlexKey.trim();
    const trimmedS2 = s2Key.trim();
    if (!trimmedOpenAlex && !trimmedS2) return;
    try {
      if (trimmedOpenAlex) {
        await saveDiscoveryKey("openalex", trimmedOpenAlex);
        setOpenAlexKey("");
      }
      if (trimmedS2) {
        await saveDiscoveryKey("semanticscholar", trimmedS2);
        setS2Key("");
      }
      setSaved(await readDiscoveryKeysStatus());
      setStatus({ ok: true, text: t("library.discover.apiKeys.saved") });
    } catch (error) {
      setStatus({ ok: false, text: String(error) });
    }
  };

  const clear = async (provider: "openalex" | "semanticscholar") => {
    setStatus(null);
    try {
      await deleteDiscoveryKey(provider);
      setSaved(await readDiscoveryKeysStatus());
      setStatus({ ok: true, text: t("library.discover.apiKeys.cleared") });
    } catch (error) {
      setStatus({ ok: false, text: String(error) });
    }
  };

  const renderField = (
    provider: "openalex" | "semanticscholar",
    label: string,
    hint: string,
    applyUrl: string,
    value: string,
    onChange: (next: string) => void,
    isSaved: boolean,
  ) => (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={`${id}-${provider}`} className="text-xs font-medium">
          {label}
        </label>
        <button
          type="button"
          className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
          onClick={() => openExternal(applyUrl)}
        >
          {t("library.discover.apiKeys.applyLink")}
          <ArrowSquareOutIcon aria-hidden="true" className="size-3" />
        </button>
      </div>
      <div className="flex items-center gap-2">
        <input
          id={`${id}-${provider}`}
          type="password"
          autoComplete="off"
          placeholder={
            isSaved
              ? t("library.zotero.keySaved")
              : t("library.discover.apiKeys.optionalPlaceholder")
          }
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="settings-control min-w-0 flex-1"
        />
        {isSaved && (
          <button
            type="button"
            className="btn btn-sm btn-secondary flex-shrink-0"
            onClick={() => void clear(provider)}
          >
            {t("library.discover.apiKeys.clear")}
          </button>
        )}
      </div>
      <p className="text-[11px] leading-relaxed text-muted">{hint}</p>
    </div>
  );

  return (
    <SettingsSection
      title={t("library.discover.apiKeys.title")}
      description={t("library.discover.apiKeys.description")}
    >
      <div className="space-y-3.5">
        {renderField(
          "openalex",
          t("library.discover.apiKeys.openalexLabel"),
          t("library.discover.apiKeys.openalexHint"),
          OPENALEX_API_URL,
          openAlexKey,
          setOpenAlexKey,
          saved.openalex,
        )}
        {renderField(
          "semanticscholar",
          t("library.discover.apiKeys.s2Label"),
          t("library.discover.apiKeys.s2Hint"),
          SEMANTIC_SCHOLAR_API_URL,
          s2Key,
          setS2Key,
          saved.semanticscholar,
        )}
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={!openAlexKey.trim() && !s2Key.trim()}
            className="btn btn-sm btn-primary disabled:opacity-50"
            onClick={() => void save()}
          >
            {t("common.save")}
          </button>
          {status && (
            <span role="status" className={`text-xs ${status.ok ? "text-success" : "text-error"}`}>
              {status.text}
            </span>
          )}
        </div>
      </div>
    </SettingsSection>
  );
}
