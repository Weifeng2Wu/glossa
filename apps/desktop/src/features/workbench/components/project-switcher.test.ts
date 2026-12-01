// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProjectSwitcher } from "./project-switcher";

vi.mock("@/features/i18n", () => ({
  useI18n: () => ({
    t: (key: string, values?: Record<string, string>) =>
      values ? `${key}:${Object.values(values).join(",")}` : key,
  }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const handlers = () => ({
  onOpenFolder: vi.fn(),
  onSelect: vi.fn(),
  onMenuOpen: vi.fn(),
  onNewProject: vi.fn(),
  onChooseProjectsRoot: vi.fn(),
});
const render = (props: Partial<Parameters<typeof ProjectSwitcher>[0]>) =>
  act(async () =>
    root.render(
      createElement(ProjectSwitcher, {
        projectPath: null,
        recent: [],
        projectsRoot: null,
        folders: [],
        disabled: false,
        ...handlers(),
        ...props,
      }),
    ),
  );
const items = () => [...container.querySelectorAll('[role="menuitem"]')];
const click = (element: Element | undefined) =>
  act(async () => (element as HTMLElement | undefined)?.click());

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it("lists the projects folder without repeating the open or recent projects", async () => {
  const props = {
    ...handlers(),
    projectPath: "/research/thesis",
    recent: [
      { path: "/research/thesis", name: "thesis" },
      { path: "/research/paper", name: "paper" },
    ],
    projectsRoot: "/research",
    folders: [
      { path: "/research/paper", name: "paper" },
      { path: "/research/review", name: "review" },
      { path: "/research/thesis", name: "thesis" },
    ],
  };
  await render(props);
  await click(container.querySelector("button") ?? undefined);
  expect(props.onMenuOpen).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("workbench.project.folder:research");
  expect(items().map((item) => item.textContent)).toEqual([
    "paper/research",
    "review",
    "workbench.project.openFolder",
    "workbench.project.newProject",
    "workbench.project.chooseRoot",
  ]);
  await click(items()[1]);
  expect(props.onSelect).toHaveBeenCalledWith("/research/review");
  expect(container.querySelector('[role="menu"]')).toBeNull();
});

it("offers choosing a projects folder before one is set", async () => {
  const props = handlers();
  await render(props);
  await click(container.querySelector("button") ?? undefined);
  expect(items().map((item) => item.textContent)).toEqual([
    "workbench.project.openFolder",
    "workbench.project.chooseRoot",
  ]);
  await click(items()[1]);
  expect(props.onChooseProjectsRoot).toHaveBeenCalledOnce();
});
