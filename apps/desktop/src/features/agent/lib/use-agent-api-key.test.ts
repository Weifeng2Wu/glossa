// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { announceCredentialsChanged } from "@/lib/storage/credentials";
import { useAgentApiKey } from "./use-agent-api-key";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), isTauri: () => true }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("picks up a key that Cloud Sync brought in, and ignores one that did not change", async () => {
  let saved: string | null = null;
  vi.mocked(invoke).mockImplementation(async () => saved);
  const seen: string[] = [];
  function Probe() {
    const state = useAgentApiKey({
      protocol: "openai",
      provider: "",
      baseUrl: "https://llm.example/v1",
    });
    seen.push(`${state.apiKey}|${state.apiKeyLoading}`);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Probe)));
  expect(seen.at(-1)).toBe("|false");

  saved = "sk-synced";
  await act(async () => announceCredentialsChanged());
  expect(seen.at(-1)).toBe("sk-synced|false");

  seen.length = 0;
  await act(async () => announceCredentialsChanged());
  // No reload in between: that would disconnect a running agent.
  expect(seen.every((state) => state === "sk-synced|false")).toBe(true);
  await act(async () => root.unmount());
});
