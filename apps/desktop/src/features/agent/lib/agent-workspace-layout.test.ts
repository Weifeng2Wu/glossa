import { describe, expect, it } from "vitest";
import {
  AGENT_EXPANDED_STORAGE_KEY,
  applyCompactWidthCollapse,
  applyOpenFileInLayout,
  applyToggleAgent,
  applyToggleAgentExpand,
  applyToggleFocusMode,
  isAgentWorkspaceExpanded,
  readStoredAgentExpanded,
  writeStoredAgentExpanded,
} from "./agent-workspace-layout";

describe("agent-workspace-layout", () => {
  it("resets agentExpanded when hiding the agent panel", () => {
    const next = applyToggleAgent({ showAgent: true, agentExpanded: true, focusMode: false });
    expect(next).toEqual({ showAgent: false, agentExpanded: false, focusMode: false });
  });

  it("opens agent and exits focus mode when expanding", () => {
    const expanded = applyToggleAgentExpand({
      showAgent: false,
      agentExpanded: false,
      focusMode: true,
    });
    expect(expanded).toEqual({ showAgent: true, agentExpanded: true, focusMode: false });
    expect(isAgentWorkspaceExpanded(expanded)).toBe(true);

    const collapsed = applyToggleAgentExpand(expanded);
    expect(collapsed).toEqual({ showAgent: true, agentExpanded: false, focusMode: false });
    expect(isAgentWorkspaceExpanded(collapsed)).toBe(false);
  });

  it("exits agentExpanded when enabling focus mode", () => {
    const next = applyToggleFocusMode({ showAgent: true, agentExpanded: true, focusMode: false });
    expect(next).toEqual({ showAgent: true, agentExpanded: false, focusMode: true });
  });

  it("exits agentExpanded when opening a file", () => {
    const next = applyOpenFileInLayout({ showAgent: true, agentExpanded: true, focusMode: false });
    expect(next).toEqual({ showAgent: true, agentExpanded: false, focusMode: false });
  });

  it("does not auto-hide agent on compact widths while expanded", () => {
    const expanded = { showAgent: true, agentExpanded: true, focusMode: false };
    expect(applyCompactWidthCollapse(expanded, true)).toEqual(expanded);

    const side = { showAgent: true, agentExpanded: false, focusMode: false };
    expect(applyCompactWidthCollapse(side, true)).toEqual({
      showAgent: false,
      agentExpanded: false,
      focusMode: false,
    });
  });

  it("persists expanded state safely", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    };
    expect(readStoredAgentExpanded(storage)).toBe(false);
    writeStoredAgentExpanded(storage, true);
    expect(map.get(AGENT_EXPANDED_STORAGE_KEY)).toBe("1");
    expect(readStoredAgentExpanded(storage)).toBe(true);
    writeStoredAgentExpanded(storage, false);
    expect(readStoredAgentExpanded(storage)).toBe(false);
  });
});
