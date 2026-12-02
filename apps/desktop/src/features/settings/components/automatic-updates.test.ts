// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/features/i18n";
import type { UpdateState } from "../lib/app-updater";
import { AutomaticUpdates } from "./automatic-updates";

const updater = vi.hoisted(() => ({
  state: {
    version: "1.0.2",
    enabled: true,
    ready: true,
    automatic: true,
    phase: "downloaded",
    release: { version: "1.0.7" },
    error: "",
  } as UpdateState,
  listeners: new Set<() => void>(),
}));
vi.mock("../lib/app-updater", () => ({
  checkForUpdates: vi.fn(),
  initializeUpdates: vi.fn(() => Promise.resolve()),
  installUpdate: vi.fn(),
  restartAfterUpdate: vi.fn(),
  getUpdateState: () => updater.state,
  getServerUpdateState: () => updater.state,
  subscribeUpdates: (listener: () => void) => {
    updater.listeners.add(listener);
    return () => updater.listeners.delete(listener);
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
beforeEach(async () => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(createElement(I18nProvider, null, createElement(AutomaticUpdates))),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
function publish(change: Partial<UpdateState>) {
  updater.state = { ...updater.state, ...change };
  for (const listener of updater.listeners) listener();
}

describe("automatic update notice", () => {
  it("can be put off until a newer version or a new phase arrives", async () => {
    expect(host.textContent).toContain("1.0.7");
    const later = [...host.querySelectorAll("button")].find(
      (button) => button.textContent === "Later",
    );
    await act(async () => later?.click());
    expect(host.textContent).toBe("");
    await act(async () => publish({ release: { version: "1.0.8" } }));
    expect(host.textContent).toContain("1.0.8");
  });
});
