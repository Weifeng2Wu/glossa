"use client";

import { XIcon } from "@phosphor-icons/react";
import { Group as SelectGroup, Label as SelectLabel } from "@radix-ui/react-select";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/features/i18n";
import {
  AI_TRANSLATION_ENDPOINTS,
  DEFAULT_TRANSLATION_CONFIG,
  DEFAULT_TRANSLATION_PROMPT,
  deleteTranslationKey,
  invalidateTranslationHealth,
  probeTranslationChannels,
  readTranslationConfig,
  readTranslationHealth,
  saveTranslationConfig,
  saveTranslationKey,
  selectTranslationProvider,
  subscribeTranslationHealth,
  TRANSLATION_GROUPS,
  TRANSLATION_LANGUAGES,
  TRANSLATION_PROMPT_LIMIT,
  TRANSLATION_PROVIDERS,
  TRANSLATION_STORAGE,
  type TranslationConfig,
  type TranslationHealth,
  type TranslationLanguage,
  type TranslationProvider,
  translationCredentialMode,
  translationKeyScope,
} from "@/features/translation";
import { flushAppStorage } from "@/lib/storage/app-storage";

function TranslationStatusLight({ health }: { health: TranslationHealth }) {
  const { t } = useI18n();
  const label = [
    t(`translation.status.${health.status}`),
    health.errorKey ? t(health.errorKey) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const colors = {
    idle: "bg-muted-foreground/40",
    unconfigured: "bg-muted-foreground/40",
    testing: "bg-accent motion-safe:animate-pulse",
    available: "bg-success",
    failed: "bg-error",
  };
  return (
    <Tooltip label={label} side="top">
      <span
        role="img"
        aria-label={label}
        data-translation-status={health.status}
        className={`inline-block size-2 shrink-0 rounded-full ${colors[health.status]}`}
      />
    </Tooltip>
  );
}

/** Model channels cost a paid request per check; the others are free to probe. */
function billedPerRequest(config: TranslationConfig) {
  return config.provider === "llm";
}

function TranslationRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col justify-between gap-3 border-b border-border/40 py-2 last:border-b-0 last:pb-0 sm:flex-row sm:items-center">
      <span className="block pr-4 text-sm font-medium text-foreground-secondary">{label}</span>
      <div className="max-w-full shrink-0 self-start sm:self-auto">{children}</div>
    </div>
  );
}
function maskCredential(value: string) {
  return value.length > 12 ? `${value.slice(0, 4)}***${value.slice(-4)}` : "********";
}
function CredentialField({
  config,
  field = "key",
  onSaved,
}: {
  config: TranslationConfig;
  field?: "key" | "secretId";
  onSaved: (config: TranslationConfig) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [mask, setMask] = useState("");
  const [replacement, setReplacement] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const revision = useRef(0);
  const scope = (() => {
    try {
      return translationKeyScope(config, field);
    } catch {
      return "";
    }
  })();
  useEffect(() => {
    const current = ++revision.current;
    setBusy(true);
    setMask("");
    setEditing(false);
    setReplacement("");
    setError(false);
    void (
      scope && isTauri()
        ? invoke<string | null>("agent_api_key_read", { scope })
        : Promise.resolve(null)
    )
      .then((value) => {
        if (current === revision.current) setMask(value ? maskCredential(value) : "");
      })
      .catch(() => {
        if (current === revision.current) setError(true);
      })
      .finally(() => {
        if (current === revision.current) setBusy(false);
      });
    return () => {
      revision.current++;
    };
  }, [scope]);
  async function commit() {
    if (busy) return;
    setEditing(false);
    if (!replacement.trim()) return;
    const current = revision.current;
    setBusy(true);
    setError(false);
    try {
      await saveTranslationKey(config, replacement, field);
      if (current === revision.current) {
        setMask(maskCredential(replacement.trim()));
        setReplacement("");
        onSaved(config);
      }
    } catch {
      if (current === revision.current) setError(true);
    } finally {
      if (current === revision.current) setBusy(false);
    }
  }
  async function clear() {
    setConfirmClear(false);
    const current = revision.current;
    setBusy(true);
    setError(false);
    try {
      await deleteTranslationKey(config, field);
      if (current === revision.current) {
        setMask("");
        onSaved(config);
      }
    } catch {
      if (current === revision.current) setError(true);
    } finally {
      if (current === revision.current) setBusy(false);
    }
  }
  const label =
    field === "secretId"
      ? "SecretId"
      : config.provider === "tencent"
        ? "SecretKey"
        : t("translation.keyPlaceholder");
  return (
    <div className="space-y-1.5 border-b border-border/40 py-2">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <label htmlFor={id} className="text-sm font-medium text-foreground-secondary">
          {label}
        </label>
        <div className="flex max-w-full items-center gap-1">
          <input
            id={id}
            type="password"
            autoComplete="off"
            spellCheck={false}
            className="settings-control settings-select max-w-full"
            value={editing ? replacement : mask}
            placeholder={t("translation.keyPlaceholder")}
            disabled={busy || !scope || !isTauri()}
            onFocus={() => {
              setEditing(true);
              setReplacement("");
            }}
            onChange={(event) => setReplacement(event.target.value)}
            onBlur={() => void commit()}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
          />
          {mask && !editing && (
            <Tooltip label={t("translation.keyClear")}>
              <button
                type="button"
                className="toolbar-icon-button"
                disabled={busy}
                aria-label={t("translation.keyClear")}
                onClick={() => setConfirmClear(true)}
              >
                <XIcon className="size-3.5" aria-hidden="true" />
              </button>
            </Tooltip>
          )}
        </div>
      </div>
      {confirmClear && (
        <ConfirmDialog
          title={t("translation.keyClearTitle", { name: label })}
          message={t("translation.keyClearMessage")}
          confirmLabel={t("translation.keyClear")}
          danger
          onConfirm={() => void clear()}
          onCancel={() => setConfirmClear(false)}
        />
      )}
      {error && (
        <p role="alert" className="text-xs text-error">
          {t("translation.vaultError")}
        </p>
      )}
    </div>
  );
}

export function TranslationSettings() {
  const { t } = useI18n();
  const id = useId();
  const [config, setConfig] = useState<TranslationConfig>(DEFAULT_TRANSLATION_CONFIG);
  const [error, setError] = useState("");
  // What the user is typing; an emptied box stays empty (the default applies) until reset.
  const [promptDraft, setPromptDraft] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [, refreshHealth] = useState(0);
  const requests = useRef(new Set<AbortController>());
  const latestConfigs = useRef(new Map<TranslationProvider, TranslationConfig>());
  const pendingProbes = useRef(new Map<TranslationProvider, TranslationConfig>());
  const pendingForce = useRef(false);
  const probeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runProbes = useCallback((configs: TranslationConfig[], force = false) => {
    if (!isTauri() || !configs.length) return;
    const controller = new AbortController();
    requests.current.add(controller);
    void probeTranslationChannels(
      configs,
      controller.signal,
      (candidate) => latestConfigs.current.get(candidate.provider) === candidate,
      // Billed channels only get local checks unless the user pressed Test.
      (candidate) => force || !billedPerRequest(candidate),
    ).finally(() => requests.current.delete(controller));
  }, []);
  /**
   * Re-checks channels after a change. Billed channels only get local checks (missing
   * endpoint, model or key) unless the user presses Test (`force`).
   */
  const scheduleProbes = useCallback(
    (configs: TranslationConfig[], { delay = 400, force = false } = {}) => {
      for (const config of configs) {
        const snapshot = { ...config };
        latestConfigs.current.set(snapshot.provider, snapshot);
        pendingProbes.current.set(snapshot.provider, snapshot);
        invalidateTranslationHealth(snapshot);
      }
      if (force) pendingForce.current = true;
      if (probeTimer.current) clearTimeout(probeTimer.current);
      probeTimer.current = setTimeout(() => {
        const pending = [...pendingProbes.current.values()];
        const forced = pendingForce.current;
        pendingProbes.current.clear();
        pendingForce.current = false;
        probeTimer.current = null;
        runProbes(pending, forced);
      }, delay);
    },
    [runProbes],
  );
  useEffect(() => subscribeTranslationHealth(() => refreshHealth((value) => value + 1)), []);
  useEffect(() => {
    const load = () => setConfig(readTranslationConfig());
    load();
    const initial = readTranslationConfig();
    const configs = (Object.keys(TRANSLATION_PROVIDERS) as TranslationProvider[]).map((provider) =>
      provider === initial.provider ? initial : selectTranslationProvider(initial, provider),
    );
    for (const config of configs) latestConfigs.current.set(config.provider, config);
    // Results are cached for the session; only check channels that have no result yet.
    const unchecked = configs.filter((config) => readTranslationHealth(config).status === "idle");
    const initialProbe = setTimeout(() => runProbes(unchecked), 0);
    window.addEventListener(TRANSLATION_STORAGE, load);
    return () => {
      window.removeEventListener(TRANSLATION_STORAGE, load);
      clearTimeout(initialProbe);
      if (probeTimer.current) clearTimeout(probeTimer.current);
      probeTimer.current = null;
      pendingProbes.current.clear();
      for (const request of requests.current) request.abort();
      requests.current.clear();
    };
  }, [runProbes]);
  /** `probe: false` saves without re-checking; text fields check once editing ends. */
  function update(patch: Partial<TranslationConfig>, { probe = true } = {}) {
    const next = { ...config, ...patch };
    setConfig(next);
    setError("");
    const languagesChanged = config.source !== next.source || config.target !== next.target;
    // Editing the prompt does not re-check the service: each check is a paid model request.
    const promptOnly =
      JSON.stringify({ ...next, prompt: "" }) === JSON.stringify({ ...config, prompt: "" });
    if (promptOnly) {
      // Nothing to re-check.
    } else if (!probe) {
      invalidateTranslationHealth(next);
      latestConfigs.current.set(next.provider, next);
    } else if (languagesChanged) {
      scheduleProbes(
        (Object.keys(TRANSLATION_PROVIDERS) as TranslationProvider[]).map((provider) =>
          provider === next.provider ? next : selectTranslationProvider(next, provider),
        ),
      );
    } else if (JSON.stringify(next) !== JSON.stringify(config)) {
      scheduleProbes([next]);
    }
    try {
      saveTranslationConfig(next);
      void flushAppStorage().catch(() => setError(t("translation.saveError")));
    } catch {
      setError(t("translation.configError"));
    }
  }
  /** Checks a text field's edit once, when the field loses focus. */
  const probeIfEdited = () => {
    if (readTranslationHealth(config).status === "idle") scheduleProbes([config], { delay: 0 });
  };
  const credentialMode = translationCredentialMode(config.provider);
  const modelProvider = config.provider === "llm";
  const health = readTranslationHealth(config);
  const configurableEndpoint = modelProvider || config.provider === "deeplx";
  const controls = "settings-control settings-select max-w-full";
  const docs = {
    deepl: "https://www.deepl.com/pro-api",
    azure: "https://learn.microsoft.com/azure/ai-services/translator/quickstart-text-rest-api",
    google: "https://cloud.google.com/translate/docs/setup",
    tencent: "https://console.cloud.tencent.com/cam/capi",
  };
  const docsUrl = config.provider in docs ? docs[config.provider as keyof typeof docs] : undefined;
  return (
    <section aria-label={t("translation.title")} className="settings-card">
      <div className="space-y-4">
        <TranslationRow label={t("translation.provider")}>
          <Select
            value={config.provider}
            onValueChange={(provider) =>
              update(selectTranslationProvider(config, provider as TranslationProvider))
            }
          >
            <SelectTrigger
              id={`${id}-provider`}
              data-translation-provider
              aria-label={t("translation.provider")}
              className={controls}
            >
              <SelectValue>
                <span className="inline-flex min-w-0 items-center gap-2">
                  <TranslationStatusLight health={health} />
                  <span className="truncate">{t(`translation.providers.${config.provider}`)}</span>
                </span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent className="settings-select-content">
              {TRANSLATION_GROUPS.map((providerGroup) => (
                <SelectGroup key={providerGroup}>
                  <SelectLabel className="px-3 pb-1 pt-2 text-xs text-muted">
                    {t(`translation.groups.${providerGroup}`)}
                  </SelectLabel>
                  {(Object.keys(TRANSLATION_PROVIDERS) as TranslationProvider[])
                    .filter((provider) => TRANSLATION_PROVIDERS[provider].group === providerGroup)
                    .map((provider) => (
                      <SelectItem
                        key={provider}
                        value={provider}
                        data-translation-option={provider}
                        textValue={t(`translation.providers.${provider}`)}
                      >
                        <span className="inline-flex items-center gap-2">
                          <TranslationStatusLight
                            health={readTranslationHealth(
                              provider === config.provider
                                ? config
                                : selectTranslationProvider(config, provider),
                            )}
                          />
                          <span>{t(`translation.providers.${provider}`)}</span>
                        </span>
                      </SelectItem>
                    ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </TranslationRow>
        {health.status === "failed" && (
          <p role="alert" className="select-text text-xs text-error">
            {health.errorKey ? t(health.errorKey) : t("translation.status.failed")}
          </p>
        )}
        {modelProvider && health.status === "idle" && (
          <p className="text-xs text-muted">{t("translation.modelTestHint")}</p>
        )}
        {(["source", "target"] as const).map((field) => (
          <TranslationRow key={field} label={t(`translation.${field}`)}>
            <select
              aria-label={t(`translation.${field}`)}
              className={controls}
              value={config[field]}
              onChange={(event) => update({ [field]: event.target.value as TranslationLanguage })}
            >
              {TRANSLATION_LANGUAGES.map((language) => (
                <option key={language} value={language}>
                  {t(`translation.languages.${language}`)}
                </option>
              ))}
            </select>
          </TranslationRow>
        ))}
        {configurableEndpoint && (
          <TranslationRow
            label={t(modelProvider ? "translation.endpoint" : "translation.serviceUrl")}
          >
            <input
              aria-label={t("translation.endpoint")}
              className={controls}
              value={config.baseUrl}
              list={modelProvider ? `${id}-endpoints` : undefined}
              placeholder={
                modelProvider ? "https://api.openai.com/v1" : "http://127.0.0.1:1188/translate"
              }
              onChange={(event) => update({ baseUrl: event.target.value }, { probe: false })}
              onBlur={probeIfEdited}
            />
            {modelProvider && (
              <datalist id={`${id}-endpoints`}>
                {AI_TRANSLATION_ENDPOINTS.map((endpoint) => (
                  <option key={endpoint} value={endpoint} />
                ))}
              </datalist>
            )}
          </TranslationRow>
        )}
        {modelProvider && (
          <TranslationRow label={t("translation.model")}>
            <input
              aria-label={t("translation.model")}
              className={controls}
              value={config.model}
              placeholder={t("translation.modelPlaceholder")}
              onChange={(event) => update({ model: event.target.value }, { probe: false })}
            />
          </TranslationRow>
        )}
        {modelProvider && (
          <div className="space-y-2 border-b border-border/40 py-2">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor={`${id}-prompt`}
                className="text-sm font-medium text-foreground-secondary"
              >
                {t("translation.prompt")}
              </label>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!config.prompt && promptDraft === null}
                onClick={() => {
                  setPromptDraft(null);
                  update({ prompt: "" });
                }}
              >
                {t("translation.promptReset")}
              </button>
            </div>
            <textarea
              id={`${id}-prompt`}
              className="settings-control min-h-28 w-full resize-y py-2 leading-relaxed"
              value={promptDraft ?? (config.prompt || DEFAULT_TRANSLATION_PROMPT)}
              maxLength={TRANSLATION_PROMPT_LIMIT}
              spellCheck={false}
              onChange={(event) => {
                setPromptDraft(event.target.value);
                update({ prompt: event.target.value });
              }}
            />
            <p className="text-xs text-muted">{t("translation.promptHint")}</p>
          </div>
        )}
        {config.provider === "deepl" && (
          <TranslationRow label={t("translation.endpoint")}>
            <select
              aria-label={t("translation.endpoint")}
              className={controls}
              value={config.baseUrl}
              onChange={(event) => update({ baseUrl: event.target.value })}
            >
              <option value="https://api-free.deepl.com">DeepL API Free</option>
              <option value="https://api.deepl.com">DeepL API Pro</option>
            </select>
          </TranslationRow>
        )}
        {config.provider === "google-free" && (
          <TranslationRow label={t("translation.endpoint")}>
            <select
              aria-label={t("translation.endpoint")}
              className={controls}
              value={config.baseUrl}
              onChange={(event) => update({ baseUrl: event.target.value })}
            >
              <option value="https://translate.googleapis.com/translate_a/single">
                translate.googleapis.com
              </option>
              <option value="https://translate.google.com/translate_a/single">
                translate.google.com
              </option>
            </select>
          </TranslationRow>
        )}
        {config.provider === "tencent" && (
          <>
            <CredentialField
              config={config}
              field="secretId"
              onSaved={(config) => scheduleProbes([config], { delay: 0 })}
            />
            <TranslationRow label={t("translation.region")}>
              <select
                aria-label={t("translation.region")}
                className={controls}
                value={config.region}
                onChange={(event) => update({ region: event.target.value })}
              >
                {["ap-guangzhou", "ap-shanghai", "ap-beijing"].map((region) => (
                  <option key={region} value={region}>
                    {region}
                  </option>
                ))}
              </select>
            </TranslationRow>
          </>
        )}
        {config.provider === "azure" && (
          <TranslationRow label={t("translation.region")}>
            <input
              aria-label={t("translation.region")}
              className={controls}
              value={config.region}
              placeholder="global / eastasia"
              onChange={(event) => update({ region: event.target.value }, { probe: false })}
              onBlur={probeIfEdited}
            />
          </TranslationRow>
        )}
        {credentialMode !== "none" && (
          <CredentialField
            config={config}
            onSaved={(config) => scheduleProbes([config], { delay: 0 })}
          />
        )}
        {docsUrl && (
          <a
            className="inline-block text-xs text-accent hover:underline"
            href={docsUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t("translation.getKey")}
          </a>
        )}
      </div>
      <div className="mt-4 border-t border-border pt-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn btn-sm"
            disabled={health.status === "testing" || !isTauri()}
            onClick={() => scheduleProbes([config], { delay: 0, force: true })}
          >
            {t(health.status === "testing" ? "translation.testing" : "translation.test")}
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setConfirmReset(true)}>
            {t("translation.reset")}
          </button>
        </div>
        {confirmReset && (
          <ConfirmDialog
            title={t("translation.resetTitle")}
            message={t("translation.resetMessage")}
            confirmLabel={t("translation.reset")}
            onConfirm={() => {
              setConfirmReset(false);
              setPromptDraft(null);
              update(DEFAULT_TRANSLATION_CONFIG);
            }}
            onCancel={() => setConfirmReset(false)}
          />
        )}
        {error && (
          <p role="alert" className="mt-3 text-xs text-error">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
