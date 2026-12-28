// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import { CLOUD_SYNC_STORAGE_KEY, OFFICIAL_SYNC_URL } from "../lib/cloud-sync";
import { CloudSyncSettings } from "./cloud-sync-settings";

const { stored, refresh } = vi.hoisted(() => ({
  stored: new Map<string, string>(),
  refresh: vi.fn(async () => []),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@/features/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: "en" }),
  formatDateTime: () => "today",
}));
vi.mock("@/lib/storage/app-storage", () => ({
  appStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  },
  flushAppStorage: vi.fn(async () => {}),
  refreshAppStorage: refresh,
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const project = (projectId: string, name: string) => ({
  projectId,
  name,
  fileCount: 2,
  totalBytes: 10,
  updatedAt: 1,
});

async function render(answers: Record<string, () => unknown>) {
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command !== "cloud_sync_request") return null;
    const { request } = args as { request: { type: string } };
    return answers[request.type]?.();
  });
  const onOpenProject = vi.fn();
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(CloudSyncSettings, {
        projectPath: "/open",
        projectsRoot: "/projects",
        onOpenProject,
      }),
    ),
  );
  const click = (label: string) =>
    act(async () => {
      const button = [...container.querySelectorAll("button")].find(
        (node) => node.textContent === label,
      );
      if (!button) throw new Error(`No button ${label}`);
      button.click();
    });
  return { container, click, onOpenProject, unmount: () => act(async () => root.unmount()) };
}

beforeEach(() => {
  stored.clear();
  refresh.mockClear();
  stored.set(
    CLOUD_SYNC_STORAGE_KEY,
    JSON.stringify({ mode: "official", workerUrl: OFFICIAL_SYNC_URL, syncProject: false }),
  );
});

it("says when project files are off, before and after a sync, and shows pulled settings", async () => {
  const view = await render({
    sync_all: () => ({ ok: true, settings: { pushed: 0, pulled: 1 }, project: null }),
  });
  expect(view.container.textContent).toContain("cloudSync.projectOffHint");
  await view.click("cloudSync.syncNow");
  expect(view.container.querySelector('[role="status"]')?.textContent).toContain(
    "cloudSync.projectOffSummary",
  );
  expect(refresh).toHaveBeenCalledOnce();
  await view.unmount();
});

it("reloads settings even when the project part of a sync fails", async () => {
  const view = await render({
    sync_all: () => {
      throw new Error("SYNC_NETWORK");
    },
  });
  await view.click("cloudSync.syncNow");
  expect(view.container.textContent).toContain("cloudSync.errors.network");
  expect(refresh).toHaveBeenCalledOnce();
  await view.unmount();
});

it("syncs API keys by default and says when a password is missing", async () => {
  const requests: Record<string, unknown>[] = [];
  const announced = vi.fn();
  window.addEventListener("glossa-credentials-changed", announced);
  const view = await render({
    sync_all: () => {
      const last = vi.mocked(invoke).mock.lastCall?.[1] as { request: Record<string, unknown> };
      requests.push(last.request);
      return {
        ok: true,
        settings: { pushed: 0, pulled: 0 },
        secrets: { pushed: 0, pulled: 0, skipped: 0, passwordRequired: true },
        project: null,
      };
    },
  });
  expect(view.container.textContent).toContain("cloudSync.secretsPasswordHint");
  await view.click("cloudSync.syncNow");
  expect(requests[0]?.syncSecrets).toBe(true);
  expect(view.container.querySelector('[role="status"]')?.textContent).toContain(
    "cloudSync.secretsPasswordSummary",
  );
  expect(announced).toHaveBeenCalledOnce();
  window.removeEventListener("glossa-credentials-changed", announced);
  await view.unmount();
});

it("lists cloud projects, downloads one and opens it", async () => {
  const view = await render({
    list_projects: () => ({
      projects: [project("proj_open", "open"), project("proj_b", "thesis")],
      currentProjectId: "proj_open",
    }),
    download_project: () => ({
      ok: true,
      project: { downloaded: 2, path: "/projects/thesis" },
    }),
  });
  await view.click("cloudSync.projects.show");
  const rows = [...view.container.querySelectorAll("li")];
  expect(rows).toHaveLength(2);
  expect(rows[0]?.querySelector("button")).toBeNull();
  await view.click("cloudSync.projects.download");
  expect(invoke).toHaveBeenCalledWith("cloud_sync_request", {
    request: {
      type: "download_project",
      workerUrl: OFFICIAL_SYNC_URL,
      projectId: "proj_b",
      defaultDirectory: "/projects",
    },
  });
  await view.click("cloudSync.projects.open");
  expect(view.onOpenProject).toHaveBeenCalledWith("/projects/thesis");
  await view.unmount();
});
