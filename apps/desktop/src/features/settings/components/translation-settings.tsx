"use client";

import {
  ArrowSquareOutIcon,
  ArrowsLeftRightIcon,
  CaretDownIcon,
  CaretRightIcon,
  XIcon,
} from "@phosphor-icons/react";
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
  isLlmTranslationProvider,
  isPresetLanguage,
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
  type TranslationProvider,
  translationCredentialMode,
  translationKeyScope,
} from "@/features/translation";
import { flushAppStorage } from "@/lib/storage/app-storage";

const CUSTOM_LANGUAGE_VALUE = "__custom__";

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

/** Custom LLM channels may bill per request; built-in free channels are safe to probe. */
function billedPerRequest(config: TranslationConfig) {
  return config.provider === "llm";
}

function TranslationRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col justify-between gap-2.5 border-b border-border/40 py-2.5 last:border-b-0 last:pb-0 sm:flex-row sm:items-center">
      <span className="block pr-4 text-xs font-medium text-foreground-secondary">{label}</span>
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
    <div className="space-y-1.5 border-b border-border/40 py-2.5 last:border-b-0 last:pb-0">
      <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
        <label htmlFor={id} className="text-xs font-medium text-foreground-secondary">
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

function LanguageField({
  field,
  value,
  allowCustom,
  onChange,
  onCustomCommit,
}: {
  field: "source" | "target";
  value: string;
  allowCustom: boolean;
  onChange: (next: string, probe?: boolean) => void;
  onCustomCommit: () => void;
}) {
  const { t } = useI18n();
  const preset = isPresetLanguage(value);
  const [customMode, setCustomMode] = useState(!preset);
  const [draft, setDraft] = useState(preset ? "" : value);

  useEffect(() => {
    const isPresetNow = isPresetLanguage(value);
    if (!allowCustom) {
      setCustomMode(false);
      setDraft("");
    } else if (!isPresetNow) {
      setCustomMode(true);
      setDraft(value);
    }
  }, [value, allowCustom]);

  const selectValue = customMode && allowCustom ? CUSTOM_LANGUAGE_VALUE : value;

  return (
    <div className="min-w-0 flex-1 space-y-1.5">
      <span className="block text-[11px] font-medium text-muted-foreground">
        {t(`translation.${field}`)}
      </span>
      <select
        aria-label={t(`translation.${field}`)}
        className="settings-control h-8 w-full text-xs"
        value={selectValue}
        onChange={(event) => {
          const picked = event.target.value;
          if (picked === CUSTOM_LANGUAGE_VALUE) {
            setCustomMode(true);
            return;
          }
          setCustomMode(false);
          setDraft("");
          onChange(picked, true);
        }}
      >
        {TRANSLATION_LANGUAGES.map((language) => (
          <option key={language} value={language}>
            {t(`translation.languages.${language}`)}
          </option>
        ))}
        {allowCustom && (
          <option value={CUSTOM_LANGUAGE_VALUE}>{t("translation.customLanguage")}</option>
        )}
      </select>
      {allowCustom && customMode && (
        <input
          type="text"
          value={draft}
          maxLength={64}
          aria-label={t("translation.customLanguageInput", { field: t(`translation.${field}`) })}
          placeholder={t("translation.customLanguagePlaceholder")}
          className="settings-control h-8 w-full text-xs"
          onChange={(event) => {
            const next = event.target.value;
            setDraft(next);
            if (next.trim()) onChange(next.trim(), false);
          }}
          onBlur={onCustomCommit}
        />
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
  const [promptOpen, setPromptOpen] = useState(false);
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
      (candidate) => force || !billedPerRequest(candidate),
    ).finally(() => requests.current.delete(controller));
  }, []);

  const scheduleProbes = useCallback(
    (configs: TranslationConfig[], { delay = 400, force = false } = {}) => {
      for (const item of configs) {
        const snapshot = { ...item };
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
    const load = () => {
      const current = readTranslationConfig();
      setConfig(current);
      if (current.prompt) setPromptOpen(true);
    };
    load();
    const initial = readTranslationConfig();
    const configs = (Object.keys(TRANSLATION_PROVIDERS) as TranslationProvider[]).map((provider) =>
      provider === initial.provider ? initial : selectTranslationProvider(initial, provider),
    );
    for (const item of configs) latestConfigs.current.set(item.provider, item);
    const unchecked = configs.filter((item) => readTranslationHealth(item).status === "idle");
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

  function update(patch: Partial<TranslationConfig>, { probe = true } = {}) {
    const next = { ...config, ...patch };
    setConfig(next);
    setError("");
    const languagesChanged = config.source !== next.source || config.target !== next.target;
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

  const probeIfEdited = () => {
    if (readTranslationHealth(config).status === "idle") scheduleProbes([config], { delay: 0 });
  };

  const credentialMode = translationCredentialMode(config.provider);
  const llmProvider = isLlmTranslationProvider(config.provider);
  const customLlm = config.provider === "llm";
  const health = readTranslationHealth(config);
  const configurableEndpoint = customLlm || config.provider === "deeplx";
  const hasConnectionFields =
    configurableEndpoint ||
    customLlm ||
    config.provider === "deepl" ||
    config.provider === "google-free" ||
    config.provider === "tencent" ||
    config.provider === "azure" ||
    credentialMode !== "none";
  const controls = "settings-control settings-select max-w-full";
  const docs = {
    deepl: "https://www.deepl.com/pro-api",
    azure: "https://learn.microsoft.com/azure/ai-services/translator/quickstart-text-rest-api",
    google: "https://cloud.google.com/translate/docs/setup",
    tencent: "https://console.cloud.tencent.com/cam/capi",
  };
  const docsUrl = config.provider in docs ? docs[config.provider as keyof typeof docs] : undefined;

  const activePrompt = promptDraft ?? (config.prompt || DEFAULT_TRANSLATION_PROMPT);
  const hasSourceVar = activePrompt.includes("{source}");
  const hasTargetVar = activePrompt.includes("{target}");
  const unknownVars = [
    ...new Set(
      [...activePrompt.matchAll(/\{([a-zA-Z0-9_-]+)\}/g)]
        .map((match) => match[0])
        .filter((token) => token !== "{source}" && token !== "{target}"),
    ),
  ];
  const insertPromptVar = (token: "{source}" | "{target}") => {
    const next =
      activePrompt.endsWith(" ") || !activePrompt
        ? `${activePrompt}${token}`
        : `${activePrompt} ${token}`;
    setPromptDraft(next);
    update({ prompt: next });
  };
  const renderHighlightedPrompt = (text: string) => {
    const parts = text.split(/(\{source\}|\{target\})/g);
    let offset = 0;
    return parts.map((part) => {
      const key = `${offset}-${part.length}`;
      offset += part.length;
      if (part === "{source}" || part === "{target}") {
        return (
          <mark
            key={key}
            className="rounded bg-accent-hover px-1 py-px font-mono font-medium text-accent"
          >
            {part}
          </mark>
        );
      }
      return <span key={key}>{part}</span>;
    });
  };
  const displayLang = (code: string) =>
    isPresetLanguage(code) ? t(`translation.languages.${code}`) : code;

  return (
    <section aria-label={t("translation.title")} className="space-y-4">
      {/* Section 1: Provider & Health */}
      <section className="settings-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-foreground">{t("translation.provider")}</h3>
            <p className="mt-0.5 text-[11px] text-muted">
              {t(`translation.status.${health.status}`)}
              {health.errorKey ? ` · ${t(health.errorKey)}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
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
                    <span className="truncate">
                      {t(`translation.providers.${config.provider}`)}
                    </span>
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {TRANSLATION_GROUPS.map((group) => (
                  <SelectGroup key={group}>
                    <SelectLabel className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
                      {t(`translation.groups.${group}`)}
                    </SelectLabel>
                    {(Object.keys(TRANSLATION_PROVIDERS) as TranslationProvider[])
                      .filter((provider) => TRANSLATION_PROVIDERS[provider].group === group)
                      .map((provider) => {
                        const candidate =
                          provider === config.provider
                            ? config
                            : selectTranslationProvider(config, provider);
                        return (
                          <SelectItem
                            key={provider}
                            value={provider}
                            data-translation-option={provider}
                          >
                            <span className="inline-flex items-center gap-2">
                              <TranslationStatusLight health={readTranslationHealth(candidate)} />
                              <span>{t(`translation.providers.${provider}`)}</span>
                            </span>
                          </SelectItem>
                        );
                      })}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
            <button
              type="button"
              className="btn btn-sm btn-secondary shrink-0"
              disabled={health.status === "testing" || !isTauri()}
              onClick={() => scheduleProbes([config], { delay: 0, force: true })}
            >
              {t(health.status === "testing" ? "translation.testing" : "translation.test")}
            </button>
          </div>
        </div>

        {health.status === "failed" && (
          <p role="alert" className="rounded-md bg-error/10 px-3 py-2 text-xs text-error">
            {health.errorKey ? t(health.errorKey) : t("translation.status.failed")}
          </p>
        )}
        {customLlm && health.status === "idle" && (
          <p className="text-xs text-muted">{t("translation.modelTestHint")}</p>
        )}
      </section>

      {/* Section 2: Languages (side-by-side with swap + custom language support for LLM) */}
      <section className="settings-card space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-foreground">
            {t("translation.languagesHeading")}
          </h3>
          {llmProvider && (
            <span className="text-[11px] text-muted-foreground">
              {t("translation.customLanguageHint")}
            </span>
          )}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <LanguageField
            field="source"
            value={config.source}
            allowCustom={llmProvider}
            onChange={(source, probe = true) => update({ source }, { probe })}
            onCustomCommit={probeIfEdited}
          />
          <Tooltip label={t("translation.swapLanguages")}>
            <button
              type="button"
              aria-label={t("translation.swapLanguages")}
              className="toolbar-icon-button mt-0 shrink-0 self-center sm:mt-5"
              onClick={() => update({ source: config.target, target: config.source })}
            >
              <ArrowsLeftRightIcon aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <LanguageField
            field="target"
            value={config.target}
            allowCustom={llmProvider}
            onChange={(target, probe = true) => update({ target }, { probe })}
            onCustomCommit={probeIfEdited}
          />
        </div>
      </section>

      {/* Section 3: Connection & Credentials (shown only when provider needs configuration) */}
      {hasConnectionFields && (
        <section className="settings-card space-y-1">
          <h3 className="pb-1 text-xs font-semibold text-foreground">
            {t("translation.connectionHeading")}
          </h3>
          {configurableEndpoint && (
            <TranslationRow
              label={t(customLlm ? "translation.endpoint" : "translation.serviceUrl")}
            >
              <input
                aria-label={t("translation.endpoint")}
                className={controls}
                value={config.baseUrl}
                list={customLlm ? `${id}-endpoints` : undefined}
                placeholder={
                  customLlm ? "https://api.openai.com/v1" : "http://127.0.0.1:1188/translate"
                }
                onChange={(event) => update({ baseUrl: event.target.value }, { probe: false })}
                onBlur={probeIfEdited}
              />
              {customLlm && (
                <datalist id={`${id}-endpoints`}>
                  {AI_TRANSLATION_ENDPOINTS.map((endpoint) => (
                    <option key={endpoint} value={endpoint} />
                  ))}
                </datalist>
              )}
            </TranslationRow>
          )}
          {customLlm && (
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
                onSaved={(saved) => scheduleProbes([saved], { delay: 0 })}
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
              onSaved={(saved) => scheduleProbes([saved], { delay: 0 })}
            />
          )}
          {docsUrl && (
            <div className="pt-2">
              <a
                className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                href={docsUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("translation.getKey")}
                <ArrowSquareOutIcon aria-hidden="true" className="size-3" />
              </a>
            </div>
          )}
        </section>
      )}

      {/* Section 4: Collapsible Translation Prompt with colored {source}/{target} validation */}
      {llmProvider && (
        <section className="settings-card space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-expanded={promptOpen}
              className="flex items-center gap-1.5 text-xs font-semibold text-foreground hover:text-accent"
              onClick={() => setPromptOpen((open) => !open)}
            >
              {promptOpen ? (
                <CaretDownIcon aria-hidden="true" className="size-3.5 text-muted" />
              ) : (
                <CaretRightIcon aria-hidden="true" className="size-3.5 text-muted" />
              )}
              {t("translation.prompt")}
            </button>
            {promptOpen && (
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                disabled={!config.prompt && promptDraft === null}
                onClick={() => {
                  setPromptDraft(null);
                  update({ prompt: "" });
                }}
              >
                {t("translation.promptReset")}
              </button>
            )}
          </div>
          {promptOpen && (
            <div className="motion-fade space-y-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-muted-foreground">{t("translation.promptVariables")}</span>
                {(
                  [
                    {
                      token: "{source}" as const,
                      active: hasSourceVar,
                      value: displayLang(config.source),
                    },
                    {
                      token: "{target}" as const,
                      active: hasTargetVar,
                      value: displayLang(config.target),
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.token}
                    type="button"
                    onClick={() => {
                      if (!item.active) insertPromptVar(item.token);
                    }}
                    className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono transition-colors duration-150 ${
                      item.active
                        ? "bg-accent-hover font-medium text-accent"
                        : "border border-dashed border-border bg-surface-secondary text-muted hover:text-foreground"
                    }`}
                  >
                    <span>{item.token}</span>
                    <span className="font-sans text-[10px] opacity-80">→ {item.value}</span>
                  </button>
                ))}
                {unknownVars.map((token) => (
                  <span
                    key={token}
                    className="rounded-md bg-error/10 px-1.5 py-0.5 font-mono text-error"
                  >
                    {t("translation.promptUnknownVar", { token })}
                  </span>
                ))}
              </div>
              <textarea
                id={`${id}-prompt`}
                aria-label={t("translation.prompt")}
                className="settings-control min-h-24 w-full resize-y py-2 text-xs leading-relaxed"
                value={activePrompt}
                maxLength={TRANSLATION_PROMPT_LIMIT}
                spellCheck={false}
                onChange={(event) => {
                  setPromptDraft(event.target.value);
                  update({ prompt: event.target.value });
                }}
              />
              <div className="rounded-md border border-border/60 bg-surface-secondary/50 px-3 py-2 text-[11px] leading-relaxed text-muted">
                {renderHighlightedPrompt(activePrompt)}
              </div>
              <p className="text-[11px] text-muted">{t("translation.promptHint")}</p>
            </div>
          )}
        </section>
      )}

      {/* Footer actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        {error ? (
          <p role="alert" className="text-xs text-error">
            {error}
          </p>
        ) : (
          <span />
        )}
        <button
          type="button"
          className="btn btn-sm btn-secondary"
          onClick={() => setConfirmReset(true)}
        >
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
    </section>
  );
}
