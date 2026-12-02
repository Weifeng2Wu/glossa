// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/features/i18n";
import { DEFAULT_EDITOR_SETTINGS } from "../lib/editor-settings";
import { SettingsPage } from "./settings-page";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(() => Promise.reject(new Error("not in tests"))),
  isTauri: () => false,
}));
vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "light", resolvedTheme: "light", setTheme: vi.fn() }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
const onClose = vi.fn();

beforeEach(async () => {
  onClose.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      createElement(
        I18nProvider,
        null,
        createElement(SettingsPage, {
          onClose,
          editorSettings: DEFAULT_EDITOR_SETTINGS,
          onUpdateEditorSettings: vi.fn(),
        }),
      ),
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

function search() {
  const input = host.querySelector<HTMLInputElement>('input[aria-label="Search settings"]');
  if (!input) throw new Error("Missing search");
  return input;
}
async function type(text: string) {
  const input = search();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function pressEscape() {
  await act(async () =>
    search().dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    ),
  );
}
const results = () => host.querySelector("[data-settings-results]");

describe("settings search", () => {
  it("finds a single editor row that the old search missed", async () => {
    await type("tab size");
    expect(results()?.textContent).toContain("Tab size");
    expect(results()?.textContent).not.toContain("Format on save");
  });

  it("finds terminal rows by combining the section and the row", async () => {
    await type("terminal line height");
    const text = results()?.textContent ?? "";
    expect(text).toContain("Terminal");
    expect(text).toContain("Line height");
    // Neither the editor's line height nor other terminal rows match every word.
    expect(text).not.toContain("Display");
    expect(text).not.toContain("Font size");
  });

  it("clears the search on the first Escape and closes Settings on the second", async () => {
    await type("minimap");
    await pressEscape();
    expect(search().value).toBe("");
    expect(onClose).not.toHaveBeenCalled();
    await pressEscape();
    expect(onClose).toHaveBeenCalledOnce();
  });
});
