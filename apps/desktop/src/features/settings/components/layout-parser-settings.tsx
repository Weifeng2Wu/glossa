"use client";

import { ArrowSquareOutIcon, CircleNotchIcon } from "@phosphor-icons/react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useId, useRef, useState } from "react";
import { SettingsDisclosure } from "@/components/ui/settings-disclosure";
import { SettingsSection } from "@/components/ui/settings-section";
import { Switch } from "@/components/ui/switch";
import { CustomHeadersInput } from "@/features/agent/components/custom-headers-input";
import { ServiceModelInput } from "@/features/agent/components/service-model-input";
import { errorMessage, useI18n } from "@/features/i18n";
import {
  DEFAULT_LAYOUT_CONFIG,
  type LayoutConfig,
  layoutKeyScope,
  layoutParserErrorKey,
  normalizeLayoutKey,
  readLayoutConfig,
  saveLayoutConfig,
  saveLayoutKey,
} from "../lib/layout-parser";

export function LayoutParserSettings() {
  const { t } = useI18n();
  const id = useId();
  const [config, setConfig] = useState<LayoutConfig>(DEFAULT_LAYOUT_CONFIG);
  const [key, setKey] = useState("");
  const [savedKey, setSavedKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const revision = useRef(0);
  const credentialScope = layoutKeyScope(config);
  useEffect(() => {
    setConfig(readLayoutConfig());
  }, []);
  useEffect(() => {
    const version = ++revision.current;
    setLoading(true);
    setKey("");
    setSavedKey("");
    void (
      isTauri()
        ? invoke<string | null>("agent_api_key_read", { scope: credentialScope })
        : Promise.resolve(null)
    )
      .then((value) => {
        if (revision.current !== version) return;
        setKey(value ?? "");
        setSavedKey(value ?? "");
      })
      .catch(() => {
        if (revision.current === version) setError(t("layoutParser.keyError"));
      })
      .finally(() => {
        if (revision.current === version) setLoading(false);
      });
    return () => {
      revision.current++;
    };
  }, [credentialScope, t]);
  function update(patch: Partial<LayoutConfig>) {
    const next = { ...config, ...patch };
    setConfig(next);
    setStatus("");
    setError("");
    try {
      saveLayoutConfig(next);
    } catch {
      setError(t("layoutParser.saveError"));
    }
  }
  /** The key saves itself when the field loses focus, like every other setting. */
  async function saveKey() {
    const apiKey = normalizeLayoutKey(key);
    if (loading || !apiKey || apiKey === savedKey) return;
    setStatus("");
    setError("");
    try {
      await saveLayoutKey(config, apiKey);
      setKey(apiKey);
      setSavedKey(apiKey);
      setStatus(t("layoutParser.saved"));
    } catch (caught) {
      setError(t("layoutParser.failed", { error: errorMessage(caught, t) }));
    }
  }
  async function test() {
    if (busy || loading) return;
    setBusy(true);
    setStatus("");
    setError("");
    try {
      const apiKey = normalizeLayoutKey(key);
      if (
        !apiKey ||
        (config.provider === "custom" &&
          (!config.baseUrl.trim() || !config.model.trim() || !config.prompt.trim()))
      )
        throw new Error(t("layoutParser.missing"));
      saveLayoutConfig(config);
      if (apiKey !== savedKey) {
        await saveLayoutKey(config, apiKey);
        setKey(apiKey);
        setSavedKey(apiKey);
      }
      await invoke("layout_parser_request", {
        request: { type: "test", config, apiKey },
      });
      setStatus(t("layoutParser.testOk"));
    } catch (caught) {
      const message = errorMessage(caught, t);
      const errorKey = layoutParserErrorKey(message);
      setError(errorKey ? t(errorKey) : t("layoutParser.failed", { error: message }));
    } finally {
      setBusy(false);
    }
  }
  const keyField = (
    <div className="space-y-2">
      <label className="text-xs font-medium" htmlFor={`${id}-key`}>
        {t("layoutParser.apiKey")}
      </label>
      <input
        id={`${id}-key`}
        className="settings-control w-full"
        type="password"
        autoComplete="off"
        value={key}
        disabled={busy || loading}
        onChange={(event) => {
          setKey(event.target.value);
          setStatus("");
          setError("");
        }}
        onBlur={() => void saveKey()}
      />
    </div>
  );
  return (
    <SettingsSection title={t("layoutParser.title")} description={t("layoutParser.description")}>
      <fieldset disabled={busy} className="space-y-4">
        <legend className="sr-only">{t("layoutParser.provider")}</legend>
        <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">
          {(["mineru", "custom"] as const).map((provider) => (
            <label
              key={provider}
              className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors focus-within:outline-2 focus-within:outline-accent ${
                config.provider === provider
                  ? "border-accent bg-accent/10 text-foreground"
                  : "border-border text-foreground-secondary hover:bg-accent-hover"
              }`}
            >
              <input
                type="radio"
                name={`${id}-provider`}
                className="accent-accent"
                checked={config.provider === provider}
                onChange={() => update({ provider })}
              />
              {provider === "mineru" ? "MinerU" : t("layoutParser.custom")}
            </label>
          ))}
        </div>
        {config.provider === "mineru" ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted">
                {t("layoutParser.fixedBaseUrl", { url: "https://mineru.net" })}
              </p>
              <a
                href="https://mineru.net/apiManage/docs"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
              >
                {t("layoutParser.getKey")}
                <ArrowSquareOutIcon className="size-3.5" aria-hidden="true" />
              </a>
            </div>
            {keyField}
            <SettingsDisclosure title={t("layoutParser.advanced")}>
              <label
                className="flex items-center justify-between gap-3 text-xs"
                htmlFor={`${id}-language`}
              >
                {t("layoutParser.language")}
                <select
                  id={`${id}-language`}
                  className="settings-control"
                  value={config.language}
                  onChange={(event) =>
                    update({ language: event.target.value === "en" ? "en" : "ch" })
                  }
                >
                  <option value="ch">{t("layoutParser.chineseEnglish")}</option>
                  <option value="en">{t("layoutParser.english")}</option>
                </select>
              </label>
              <div className="flex items-center justify-between gap-3 text-xs">
                <label htmlFor={`${id}-ocr`}>{t("layoutParser.ocr")}</label>
                <Switch
                  id={`${id}-ocr`}
                  checked={config.forceOcr}
                  onCheckedChange={(forceOcr) => update({ forceOcr })}
                />
              </div>
            </SettingsDisclosure>
          </div>
        ) : (
          <div className="space-y-3">
            {(["baseUrl", "model", "prompt"] as const).map((field) => (
              <div key={field} className="space-y-2">
                <label className="text-xs font-medium" htmlFor={`${id}-${field}`}>
                  {t(`layoutParser.${field}`)}
                </label>
                {field === "prompt" ? (
                  <textarea
                    id={`${id}-${field}`}
                    className="settings-control min-h-28 w-full resize-none"
                    value={config[field]}
                    onChange={(event) => update({ [field]: event.target.value })}
                    maxLength={16384}
                  />
                ) : field === "model" ? (
                  <ServiceModelInput
                    id={`${id}-model`}
                    baseUrl={config.baseUrl}
                    customHeaders={config.customHeaders}
                    apiKey={normalizeLayoutKey(key)}
                    loading={loading}
                    value={config.model}
                    onChange={(model) => update({ model })}
                  />
                ) : (
                  <input
                    id={`${id}-${field}`}
                    className="settings-control w-full"
                    value={config[field]}
                    onChange={(event) => update({ [field]: event.target.value })}
                    placeholder="https://api.example.com/v1"
                  />
                )}
              </div>
            ))}
            {keyField}
            <CustomHeadersInput
              value={config.customHeaders}
              onChange={(customHeaders) => update({ customHeaders })}
            />
          </div>
        )}
      </fieldset>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy || loading || !key.trim()}
          onClick={() => void test()}
        >
          {busy && <CircleNotchIcon className="size-4 animate-spin" aria-hidden="true" />}
          {t("layoutParser.test")}
        </button>
        <span className="text-xs text-muted">{t("layoutParser.autoSave")}</span>
      </div>
      {status && (
        <p role="status" className="mt-3 text-xs text-success">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 break-words text-xs text-error">
          {error}
        </p>
      )}
    </SettingsSection>
  );
}
