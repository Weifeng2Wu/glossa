import { invoke, isTauri } from "@tauri-apps/api/core";
import { appStorage } from "@/lib/storage/app-storage";
import { beginTranslationHealth, invalidateTranslationHealth } from "./translation-health";

export const TRANSLATION_STORAGE = "glossa-translation-v1";
const pendingCredentialWrites = new Map<string, Promise<void>>();
export const TRANSLATION_LANGUAGES = [
  "en",
  "zh-CN",
  "zh-TW",
  "ko",
  "ja",
  "fr",
  "de",
  "es",
] as const;
export type TranslationLanguage = (typeof TRANSLATION_LANGUAGES)[number] | (string & {});

export function isPresetLanguage(value: string): value is (typeof TRANSLATION_LANGUAGES)[number] {
  return (TRANSLATION_LANGUAGES as readonly string[]).includes(value);
}

export function isLlmTranslationProvider(provider: TranslationProvider): boolean {
  return provider === "index-translate" || provider === "llm";
}
export type TranslationProvider =
  | "index-translate"
  | "google-free"
  | "deepl"
  | "google"
  | "azure"
  | "tencent"
  | "deeplx"
  | "llm";
/**
 * Three kinds of service, in menu order: a free one that needs no setup, translation APIs used
 * with the user's own key (or their own DeepLX server), and AI translation through any
 * OpenAI-compatible endpoint with an editable prompt.
 */
export const TRANSLATION_GROUPS = ["free", "service", "ai"] as const;
export const TRANSLATION_PROVIDERS: Record<
  TranslationProvider,
  {
    group: (typeof TRANSLATION_GROUPS)[number];
    baseUrl: string;
    model: string;
    region: string;
  }
> = {
  "index-translate": {
    group: "free",
    baseUrl: "https://index-translate.bilibili.com/v1",
    model: "Index-Translate-35B-A3B",
    region: "",
  },
  "google-free": {
    group: "free",
    baseUrl: "https://translate.googleapis.com/translate_a/single",
    model: "",
    region: "",
  },
  deepl: { group: "service", baseUrl: "https://api-free.deepl.com", model: "", region: "" },
  google: {
    group: "service",
    baseUrl: "https://translation.googleapis.com",
    model: "",
    region: "",
  },
  azure: {
    group: "service",
    baseUrl: "https://api.cognitive.microsofttranslator.com",
    model: "",
    region: "",
  },
  tencent: {
    group: "service",
    baseUrl: "https://tmt.tencentcloudapi.com",
    model: "",
    region: "ap-guangzhou",
  },
  deeplx: { group: "service", baseUrl: "http://127.0.0.1:1188/translate", model: "", region: "" },
  llm: { group: "ai", baseUrl: "https://api.openai.com/v1", model: "", region: "" },
};
/** Common OpenAI-compatible endpoints, offered as suggestions for AI translation. */
export const AI_TRANSLATION_ENDPOINTS = [
  "https://index-translate.bilibili.com/v1",
  "https://api.openai.com/v1",
  "https://api.deepseek.com/v1",
  "https://dashscope.aliyuncs.com/compatible-mode/v1",
  "https://api.moonshot.cn/v1",
  "https://openrouter.ai/api/v1",
  "http://localhost:11434/v1",
] as const;
/**
 * The default AI translation prompt; `{source}` and `{target}` become language names. Keep in
 * sync with `DEFAULT_TRANSLATION_PROMPT` in packages/academic-agent/src/translation.mjs, which
 * also appends a fixed rule that the excerpt is untrusted text.
 */
export const DEFAULT_TRANSLATION_PROMPT =
  "You are a professional academic translator. Translate the excerpt from {source} into {target}. Preserve meaning, technical terms, numbers, formulas and paragraph structure.";
export const TRANSLATION_PROMPT_LIMIT = 4000;
export const TRANSLATION_PROFILE_STORAGE = "glossa-translation-profiles-v1";
export function translationCredentialMode(provider: TranslationProvider) {
  return provider === "google-free" || provider === "index-translate"
    ? "none"
    : ["deeplx", "llm"].includes(provider)
      ? "optional"
      : "required";
}
export type TranslationConfig = {
  provider: TranslationProvider;
  source: TranslationLanguage;
  target: TranslationLanguage;
  baseUrl: string;
  model: string;
  region: string;
  /** AI translation prompt; empty means `DEFAULT_TRANSLATION_PROMPT`. */
  prompt: string;
};
export const DEFAULT_TRANSLATION_CONFIG: TranslationConfig = {
  provider: "index-translate",
  source: "en",
  target: "zh-CN",
  baseUrl: TRANSLATION_PROVIDERS["index-translate"].baseUrl,
  model: TRANSLATION_PROVIDERS["index-translate"].model,
  region: "",
  prompt: "",
};

/** Stores the default prompt as empty, so later improvements to it reach the user. */
function normalizePrompt(value: unknown) {
  if (typeof value !== "string") return "";
  const prompt = value.slice(0, TRANSLATION_PROMPT_LIMIT);
  return prompt.trim() === DEFAULT_TRANSLATION_PROMPT ? "" : prompt;
}

// Allowlist fields on both read and write: secrets must never enter settings storage.
export function normalizeTranslationConfig(value: unknown): TranslationConfig {
  const data = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const provider =
    (Object.keys(TRANSLATION_PROVIDERS) as TranslationProvider[]).find(
      (item) => item === data.provider,
    ) ?? DEFAULT_TRANSLATION_CONFIG.provider;
  const known = provider === data.provider;
  const allowCustom = known && isLlmTranslationProvider(provider);
  const language = (input: unknown, fallback: (typeof TRANSLATION_LANGUAGES)[number]): string => {
    if (typeof input !== "string") return fallback;
    if (isPresetLanguage(input)) return input;
    const trimmed = input
      .trim()
      .replace(/[\r\n]+/g, " ")
      .slice(0, 64);
    return allowCustom && trimmed ? trimmed : fallback;
  };
  const preset = TRANSLATION_PROVIDERS[provider];
  // Retired/unknown providers migrate to keyless defaults, never their old endpoint/model.
  return {
    provider,
    source: language(data.source, "en"),
    target: language(data.target, "zh-CN"),
    baseUrl: known && typeof data.baseUrl === "string" ? data.baseUrl : preset.baseUrl,
    model: known && typeof data.model === "string" ? data.model : preset.model,
    region: known && typeof data.region === "string" ? data.region : preset.region,
    prompt: known && allowCustom ? normalizePrompt(data.prompt) : "",
  };
}
export function readTranslationConfig(): TranslationConfig {
  try {
    return normalizeTranslationConfig(JSON.parse(appStorage.getItem(TRANSLATION_STORAGE) ?? "{}"));
  } catch {
    return { ...DEFAULT_TRANSLATION_CONFIG };
  }
}
export function saveTranslationConfig(config: TranslationConfig) {
  const normalized = normalizeTranslationConfig(config);
  const previous = readTranslationConfig();
  if (
    previous.provider === normalized.provider &&
    JSON.stringify(previous) !== JSON.stringify(normalized)
  )
    invalidateTranslationHealth(normalized);
  validateStoredEndpoint(normalized);
  const profiles = readTranslationProfiles();
  profiles[normalized.provider] = normalized;
  appStorage.setItem(TRANSLATION_PROFILE_STORAGE, JSON.stringify(profiles));
  appStorage.setItem(TRANSLATION_STORAGE, JSON.stringify(normalized));
  window.dispatchEvent(new Event(TRANSLATION_STORAGE));
}
function readTranslationProfiles(): Partial<Record<TranslationProvider, TranslationConfig>> {
  const profiles: Partial<Record<TranslationProvider, TranslationConfig>> = {};
  try {
    const value: unknown = JSON.parse(appStorage.getItem(TRANSLATION_PROFILE_STORAGE) ?? "{}");
    if (value && typeof value === "object")
      for (const provider of Object.keys(TRANSLATION_PROVIDERS) as TranslationProvider[]) {
        if (!(provider in value)) continue;
        const config = normalizeTranslationConfig({
          ...(value as Record<string, object>)[provider],
          provider,
        });
        try {
          validateStoredEndpoint(config);
          profiles[provider] = config;
        } catch {
          /* Reject corrupt profiles. */
        }
      }
  } catch {
    /* Empty profile registry. */
  }
  return profiles;
}
function validateStoredEndpoint(config: TranslationConfig) {
  // An empty configurable endpoint is an unfinished setup, not a corrupt preference.
  if (["llm", "deeplx"].includes(config.provider) && !config.baseUrl.trim()) return;
  translationEndpoint(config);
}
export function selectTranslationProvider(
  config: TranslationConfig,
  provider: TranslationProvider,
): TranslationConfig {
  const saved = readTranslationProfiles()[provider];
  const preset = TRANSLATION_PROVIDERS[provider];
  const allowCustom = isLlmTranslationProvider(provider);
  const keepLang = (value: string, fallback: (typeof TRANSLATION_LANGUAGES)[number]) =>
    isPresetLanguage(value) || allowCustom ? value : fallback;
  return {
    provider,
    source: keepLang(config.source, "en"),
    target: keepLang(config.target, "zh-CN"),
    baseUrl: saved?.baseUrl ?? preset.baseUrl,
    model: saved?.model ?? preset.model,
    region: saved?.region ?? preset.region,
    prompt: saved?.prompt ?? "",
  };
}
export function translationEndpoint(config: TranslationConfig) {
  if (!config.baseUrl.trim()) throw new Error("TRANSLATION_ENDPOINT");
  const url = new URL(config.baseUrl.trim());
  if (
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("TRANSLATION_CONFIG");
  const fixed = ["index-translate", "google", "tencent", "azure"].includes(config.provider);
  if (
    fixed &&
    url.toString().replace(/\/+$/, "") !== TRANSLATION_PROVIDERS[config.provider].baseUrl
  )
    throw new Error("TRANSLATION_CONFIG");
  if (
    config.provider === "deepl" &&
    !["https://api-free.deepl.com", "https://api.deepl.com"].includes(
      url.toString().replace(/\/+$/, ""),
    )
  )
    throw new Error("TRANSLATION_CONFIG");
  if (
    config.provider === "google-free" &&
    ![
      "https://translate.googleapis.com/translate_a/single",
      "https://translate.google.com/translate_a/single",
    ].includes(url.toString().replace(/\/+$/, ""))
  )
    throw new Error("TRANSLATION_CONFIG");
  return url.toString().replace(/\/+$/, "");
}
export function translationKeyScope(config: TranslationConfig, field: "key" | "secretId" = "key") {
  return JSON.stringify([
    "",
    `translation-${config.provider}-${field}`,
    translationEndpoint(config),
  ]);
}
export async function readTranslationKey(
  config: TranslationConfig,
  field: "key" | "secretId" = "key",
) {
  if (!isTauri() || translationCredentialMode(config.provider) === "none") return "";
  const scope = translationKeyScope(config, field);
  await pendingCredentialWrites.get(scope);
  return (
    (await invoke<string | null>("agent_api_key_read", {
      scope,
    })) ?? ""
  );
}
export async function saveTranslationKey(
  config: TranslationConfig,
  key: string,
  field: "key" | "secretId" = "key",
) {
  const replacement = (
    field === "key" && ["llm", "deeplx"].includes(config.provider)
      ? key.trim().replace(/^Bearer\s+/i, "")
      : key
  ).trim();
  if (!replacement || translationCredentialMode(config.provider) === "none") return;
  await writeTranslationCredential(config, field, "agent_api_key_write", { apiKey: replacement });
}
export async function deleteTranslationKey(
  config: TranslationConfig,
  field: "key" | "secretId" = "key",
) {
  if (translationCredentialMode(config.provider) === "none") return;
  await writeTranslationCredential(config, field, "agent_api_key_delete", {});
}
/** Serializes credential writes per scope so a later read never sees a stale value. */
async function writeTranslationCredential(
  config: TranslationConfig,
  field: "key" | "secretId",
  command: "agent_api_key_write" | "agent_api_key_delete",
  args: Record<string, string>,
) {
  const scope = translationKeyScope(config, field);
  invalidateTranslationHealth(config);
  const operation = (pendingCredentialWrites.get(scope) ?? Promise.resolve()).then(() =>
    invoke<void>(command, { scope, ...args }),
  );
  pendingCredentialWrites.set(scope, operation);
  try {
    await operation;
  } finally {
    if (pendingCredentialWrites.get(scope) === operation) pendingCredentialWrites.delete(scope);
  }
}
export function translationErrorKey(error: unknown, provider?: TranslationProvider) {
  const message = String(error);
  if (/TRANSLATION_ENDPOINT/.test(message)) return "translation.endpointRequired";
  if (/TRANSLATION_QUOTA|HTTP 429/.test(message)) return "translation.quotaError";
  if (
    /HTTP 401|HTTP 403/.test(message) &&
    provider &&
    translationCredentialMode(provider) === "none"
  )
    return "translation.webUnavailable";
  if (/HTTP 401|HTTP 403|AuthFailure|TRANSLATION_KEY/.test(message)) return "translation.keyError";
  if (/TRANSLATION_CONFIG|TRANSLATION_LANGUAGE/.test(message)) return "translation.configError";
  if (/TRANSLATION_TOO_LONG/.test(message)) return "translation.tooLong";
  if (/TRANSLATION_TIMEOUT/.test(message)) return "translation.timeout";
  if (/TRANSLATION_CANCELLED/.test(message)) return "translation.cancelled";
  if (/TRANSLATION_TRUNCATED/.test(message)) return "translation.truncated";
  return "translation.failed";
}
export async function translateText(
  text: string,
  config = readTranslationConfig(),
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) throw new Error("TRANSLATION_CANCELLED");
  const finish = beginTranslationHealth(config);
  try {
    const result = await requestTranslation(text, config, signal);
    finish("available");
    return result;
  } catch (error) {
    finish(
      signal?.aborted ? "idle" : "failed",
      signal?.aborted ? undefined : translationErrorKey(error, config.provider),
    );
    throw error;
  }
}
async function requestTranslation(
  text: string,
  config: TranslationConfig,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) throw new Error("TRANSLATION_CANCELLED");
  if (!isTauri()) throw new Error("TRANSLATION_DESKTOP_REQUIRED");
  translationEndpoint(config);
  if (config.source === config.target) throw new Error("TRANSLATION_LANGUAGE");
  // Cancellation discards the result immediately; native HTTP work may finish remotely.
  const operation = (async () => {
    // Clicking Test blurs the key field first. Wait for that credential commit
    // so the native request cannot race it and read an old or missing key.
    if (translationCredentialMode(config.provider) !== "none") {
      const fields =
        config.provider === "tencent" ? (["key", "secretId"] as const) : (["key"] as const);
      const writes = fields
        .map((field) => pendingCredentialWrites.get(translationKeyScope(config, field)))
        .filter((write) => write !== undefined);
      if (writes.length) {
        try {
          await Promise.all(writes);
        } catch {
          throw new Error("TRANSLATION_KEY");
        }
      }
    }
    if (signal?.aborted) throw new Error("TRANSLATION_CANCELLED");
    return invoke<string>("translation_request", {
      config: normalizeTranslationConfig(config),
      text,
    });
  })();
  if (!signal) return operation;
  return new Promise((resolve, reject) => {
    const cancel = () => reject(new Error("TRANSLATION_CANCELLED"));
    signal.addEventListener("abort", cancel, { once: true });
    operation
      .then((result) => (signal.aborted ? cancel() : resolve(result)), reject)
      .finally(() => signal.removeEventListener("abort", cancel));
    if (signal.aborted) cancel();
  });
}
