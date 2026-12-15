// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AI_TRANSLATION_ENDPOINTS,
  DEFAULT_TRANSLATION_CONFIG,
  DEFAULT_TRANSLATION_PROMPT,
  invalidateTranslationHealth,
  selectTranslationProvider,
  TRANSLATION_PROVIDERS,
  TRANSLATION_STORAGE,
  type TranslationProvider,
} from "@/features/translation";
import { TranslationSettings } from "./translation-settings";

const mock = vi.hoisted(() => ({ invoke: vi.fn(), storage: new Map<string, string>() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke, isTauri: () => true }));
vi.mock("@/features/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/lib/storage/app-storage", () => ({
  appStorage: {
    getItem: (key: string) => mock.storage.get(key) ?? null,
    setItem: (key: string, value: string) => mock.storage.set(key, value),
  },
  flushAppStorage: async () => {},
}));
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mock.storage.clear();
  vi.useFakeTimers();
  mock.invoke.mockReset();
  for (const provider of Object.keys(TRANSLATION_PROVIDERS) as TranslationProvider[])
    invalidateTranslationHealth(selectTranslationProvider(DEFAULT_TRANSLATION_CONFIG, provider));
  HTMLElement.prototype.scrollIntoView = vi.fn();
  mock.invoke.mockImplementation(async (command: string) =>
    command === "agent_api_key_read" ? null : "你好",
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});
const render = async () => {
  await act(async () => root.render(createElement(TranslationSettings)));
};
async function advance(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
function storedCredentials() {
  mock.invoke.mockImplementation(async (command: string) =>
    command === "agent_api_key_read" ? "test-only-stored-credential" : "你好",
  );
}
async function change(input: HTMLSelectElement | HTMLInputElement, value: string) {
  await act(async () => {
    const prototype =
      input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(
      new Event(input instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
    );
  });
}
function provider() {
  const select = host.querySelector<HTMLButtonElement>("[data-translation-provider]");
  if (!select) throw new Error("Missing provider");
  return select;
}
async function openChannels() {
  await act(async () =>
    provider().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })),
  );
}
async function chooseChannel(channel: TranslationProvider) {
  await openChannels();
  const option = document.querySelector<HTMLElement>(`[data-translation-option="${channel}"]`);
  if (!option) throw new Error(`Missing channel ${channel}`);
  await act(async () =>
    option.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
  );
}
function credential() {
  const input = host.querySelector<HTMLInputElement>('input[type="password"]');
  if (!input) throw new Error("Missing credential");
  return input;
}
describe("translation settings UI", () => {
  it("automatically checks channels on opening, skips missing credentials, and removes explanatory text", async () => {
    await render();
    expect(provider().textContent).toContain("translation.providers.index-translate");
    expect(host.querySelector('input[type="password"]')).toBeNull();
    await advance();
    const calls = mock.invoke.mock.calls.filter(([command]) => command === "translation_request");
    // Every keyless channel is checked; keyed and billed ones are not.
    expect(calls.map(([, args]) => args.config.provider).sort()).toEqual([
      "deeplx",
      "google-free",
      "index-translate",
    ]);
    for (const [, args] of calls) expect(args.text).toBe("Hello world.");
    expect(host.textContent).not.toContain("你好");
    for (const key of ["description", "statusHint", "noKeyHint", "byokHint", "webHint", "privacy"])
      expect(host.textContent).not.toContain(`translation.${key}`);
    await openChannels();
    expect(document.querySelectorAll('[role="group"]')).toHaveLength(3);
    const options = document.querySelectorAll("[data-translation-option]");
    expect(options).toHaveLength(Object.keys(TRANSLATION_PROVIDERS).length);
    for (const option of options) {
      const lamp = option.querySelector("[data-translation-status]");
      expect(["available", "unconfigured"]).toContain(
        lamp?.getAttribute("data-translation-status"),
      );
      expect(lamp?.getAttribute("aria-label")).toMatch(/^translation.status\./);
    }
    const selected = document.querySelector<HTMLElement>('[data-translation-option="google-free"]');
    await act(async () =>
      selected?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
    );
    expect(host.querySelector('select[aria-label="translation.endpoint"]')).not.toBeNull();
    const test = [...host.querySelectorAll("button")].find(
      (button) => button.textContent === "translation.test",
    );
    if (!test) throw new Error("Missing test button");
    await act(async () => test.click());
    await advance();
    expect(mock.invoke).toHaveBeenCalledWith(
      "translation_request",
      expect.objectContaining({ text: "Hello world." }),
    );
    expect(
      mock.invoke.mock.calls.filter(([command]) => command === "translation_request"),
    ).toHaveLength(4);
    expect(provider().querySelector('[data-translation-status="available"]')).not.toBeNull();
  });
  it("masks stored credentials and treats empty focus/blur as no replacement", async () => {
    storedCredentials();
    await render();
    await chooseChannel("google");
    expect(credential().value).toBe("test***tial");
    expect(host.innerHTML).not.toContain("test-only-stored-credential");
    await act(async () => credential().focus());
    expect(credential().value).toBe("");
    await act(async () => credential().blur());
    expect(
      mock.invoke.mock.calls.filter(([command]) => command === "agent_api_key_write"),
    ).toHaveLength(0);
  });
  it("saves a replacement through the dedicated scope, never preference storage", async () => {
    storedCredentials();
    await render();
    await chooseChannel("google");
    await act(async () => credential().focus());
    await change(credential(), "replacement-test-key");
    await act(async () => credential().blur());
    expect(mock.invoke).toHaveBeenCalledWith("agent_api_key_write", {
      scope: JSON.stringify(["", "translation-google-key", "https://translation.googleapis.com"]),
      apiKey: "replacement-test-key",
    });
    expect([...mock.storage.values()].join(" ")).not.toContain("replacement-test-key");
    await advance();
    expect(provider().querySelector('[data-translation-status="available"]')).not.toBeNull();
  });
  it("the free service has no key field while Tencent has separate credentials", async () => {
    await render();
    await chooseChannel("deepl");
    await chooseChannel("google-free");
    expect(host.querySelector('input[type="password"]')).toBeNull();
    await chooseChannel("tencent");
    expect(host.querySelectorAll('input[type="password"]')).toHaveLength(2);
    expect(host.textContent).toContain("SecretId");
    expect(host.textContent).toContain("SecretKey");
  });
  it("shows testing and failure lamps, then invalidates the result after editing the endpoint", async () => {
    mock.storage.set(
      TRANSLATION_STORAGE,
      JSON.stringify(selectTranslationProvider(DEFAULT_TRANSLATION_CONFIG, "google-free")),
    );
    let reject: ((reason: Error) => void) | undefined;
    mock.invoke.mockImplementation((command: string, args: { config?: { provider: string } }) =>
      command === "translation_request" && args.config?.provider === "google-free"
        ? new Promise<string>((_, fail) => {
            reject = fail;
          })
        : Promise.resolve(command === "agent_api_key_read" ? null : "你好"),
    );
    await render();
    await advance();
    expect(provider().querySelector('[data-translation-status="testing"]')).not.toBeNull();
    await act(async () => reject?.(new Error("TRANSLATION_HTTP 429")));
    expect(provider().querySelector('[data-translation-status="failed"]')).not.toBeNull();
    expect(provider().querySelector('[role="img"]')?.getAttribute("aria-label")).toContain(
      "translation.quotaError",
    );
    expect(host.querySelector('[role="status"]')).toBeNull();
    const endpoint = host.querySelector<HTMLSelectElement>(
      'select[aria-label="translation.endpoint"]',
    );
    if (!endpoint) throw new Error("Missing endpoint");
    await change(endpoint, "https://translate.google.com/translate_a/single");
    expect(provider().querySelector('[data-translation-status="idle"]')).not.toBeNull();
    await advance(400);
    expect(provider().querySelector('[data-translation-status="testing"]')).not.toBeNull();
    expect(mock.invoke).toHaveBeenCalledWith(
      "translation_request",
      expect.objectContaining({
        config: expect.objectContaining({
          baseUrl: "https://translate.google.com/translate_a/single",
        }),
      }),
    );
  });
  it("AI translation offers endpoint suggestions and an editable prompt that is not re-checked", async () => {
    await render();
    await chooseChannel("llm");
    const toggle = [...host.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")].find(
      (button) => button.textContent === "translation.prompt",
    );
    if (!toggle) throw new Error("Missing prompt toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await act(async () => toggle.click());
    const endpoint = host.querySelector<HTMLInputElement>(
      'input[aria-label="translation.endpoint"]',
    );
    const suggestions = endpoint?.list?.querySelectorAll("option") ?? [];
    expect([...suggestions].map((option) => option.value)).toEqual([...AI_TRANSLATION_ENDPOINTS]);
    const prompt = host.querySelector<HTMLTextAreaElement>("textarea");
    if (!prompt) throw new Error("Missing prompt");
    expect(prompt.value).toBe(DEFAULT_TRANSLATION_PROMPT);
    expect(host.textContent).toContain("translation.promptHint");
    const test = [...host.querySelectorAll("button")].find(
      (button) => button.textContent === "translation.test",
    );
    await act(async () => test?.click());
    await advance(400);
    // No model yet: nothing is sent.
    expect(provider().querySelector('[data-translation-status="unconfigured"]')).not.toBeNull();
    const aiRequests = () =>
      mock.invoke.mock.calls.filter(
        ([command, args]) => command === "translation_request" && args.config.provider === "llm",
      );
    expect(aiRequests()).toHaveLength(0);

    const setText = async (value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
          prompt,
          value,
        );
        prompt.dispatchEvent(new Event("input", { bubbles: true }));
      });
    await setText("");
    expect(prompt.value).toBe("");
    await setText("Translate {source} into {target} for reviewers.");
    await advance(400);
    expect(aiRequests()).toHaveLength(0);
    expect(JSON.parse(mock.storage.get(TRANSLATION_STORAGE) ?? "{}").prompt).toBe(
      "Translate {source} into {target} for reviewers.",
    );
    const reset = [...host.querySelectorAll("button")].find(
      (button) => button.textContent === "translation.promptReset",
    );
    await act(async () => reset?.click());
    expect(prompt.value).toBe(DEFAULT_TRANSLATION_PROMPT);
    expect(JSON.parse(mock.storage.get(TRANSLATION_STORAGE) ?? "{}").prompt).toBe("");
  });
  it("never sends a billed AI translation check unless the user presses Test", async () => {
    storedCredentials();
    mock.storage.set(
      TRANSLATION_STORAGE,
      JSON.stringify({
        ...selectTranslationProvider(DEFAULT_TRANSLATION_CONFIG, "llm"),
        baseUrl: "https://models.example/v1",
        model: "translator",
      }),
    );
    const aiRequests = () =>
      mock.invoke.mock.calls.filter(
        ([command, args]) => command === "translation_request" && args.config.provider === "llm",
      );
    await render();
    await advance(400);
    expect(aiRequests()).toHaveLength(0);
    expect(host.textContent).toContain("translation.modelTestHint");
    const model = host.querySelector<HTMLInputElement>('input[aria-label="translation.model"]');
    if (!model) throw new Error("Missing model");
    await change(model, "translator-2");
    await act(async () => model.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    await advance(400);
    expect(aiRequests()).toHaveLength(0);
    const test = [...host.querySelectorAll("button")].find(
      (button) => button.textContent === "translation.test",
    );
    await act(async () => test?.click());
    await advance();
    expect(aiRequests()).toHaveLength(1);
    expect(aiRequests()[0]?.[1].config.model).toBe("translator-2");
  });
  it("does not send duplicate initial probes under StrictMode", async () => {
    await act(async () =>
      root.render(createElement(StrictMode, null, createElement(TranslationSettings))),
    );
    await advance();
    expect(
      mock.invoke.mock.calls.filter(([command]) => command === "translation_request"),
    ).toHaveLength(3);
  });
  it("does not let a late automatic response relight a closed settings panel", async () => {
    const resolve: ((text: string) => void)[] = [];
    mock.invoke.mockImplementation((command: string) =>
      command === "translation_request"
        ? new Promise<string>((finish) => resolve.push(finish))
        : Promise.resolve(null),
    );
    await render();
    await advance();
    await act(async () => root.render(null));
    await act(async () => {
      for (const finish of resolve) finish("late");
    });
    expect(host.textContent).toBe("");
    expect(
      mock.invoke.mock.calls.filter(([command]) => command === "translation_request"),
    ).toHaveLength(2);
  });
});
