import { expect, it } from "vitest";
import { projectsErrorKey } from "./projects-root";

it("maps projects folder errors to messages", () => {
  expect(projectsErrorKey("PROJECTS_NAME")).toBe("workbench.project.errors.name");
  expect(projectsErrorKey(new Error("PROJECTS_EXISTS"))).toBe("workbench.project.errors.exists");
  expect(projectsErrorKey("PROJECTS_ROOT")).toBe("workbench.project.errors.root");
  expect(projectsErrorKey("disk full")).toBe("workbench.project.errors.create");
});
