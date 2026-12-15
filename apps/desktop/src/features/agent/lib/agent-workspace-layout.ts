export const AGENT_EXPANDED_STORAGE_KEY = "glossa-agent-expanded-v1";

export type AgentWorkspaceLayoutState = {
  showAgent: boolean;
  agentExpanded: boolean;
  focusMode: boolean;
};

/** Whether the agent panel currently occupies the main workspace area. */
export function isAgentWorkspaceExpanded(
  state: Pick<AgentWorkspaceLayoutState, "showAgent" | "agentExpanded">,
): boolean {
  return state.showAgent && state.agentExpanded;
}

/** Toggle showing or hiding the agent panel; hiding always exits expanded mode. */
export function applyToggleAgent(state: AgentWorkspaceLayoutState): AgentWorkspaceLayoutState {
  const showAgent = !state.showAgent;
  return {
    ...state,
    showAgent,
    agentExpanded: showAgent ? state.agentExpanded : false,
  };
}

/** Toggle expanding the agent panel to fill the workspace; mutually exclusive with focus mode. */
export function applyToggleAgentExpand(
  state: AgentWorkspaceLayoutState,
): AgentWorkspaceLayoutState {
  if (state.showAgent && state.agentExpanded) {
    return { ...state, agentExpanded: false };
  }
  return {
    showAgent: true,
    agentExpanded: true,
    focusMode: false,
  };
}

/** Toggle focus mode; enabling focus mode exits agent expanded mode. */
export function applyToggleFocusMode(state: AgentWorkspaceLayoutState): AgentWorkspaceLayoutState {
  const focusMode = !state.focusMode;
  return {
    ...state,
    focusMode,
    agentExpanded: focusMode ? false : state.agentExpanded,
  };
}

/** Opening any file exits expanded mode so the editor sheet becomes visible again. */
export function applyOpenFileInLayout(state: AgentWorkspaceLayoutState): AgentWorkspaceLayoutState {
  return state.agentExpanded ? { ...state, agentExpanded: false } : state;
}

/** Narrow windows auto-hide the side agent panel, except when expanded into the main workspace. */
export function applyCompactWidthCollapse(
  state: AgentWorkspaceLayoutState,
  isCompact: boolean,
): AgentWorkspaceLayoutState {
  if (!isCompact || isAgentWorkspaceExpanded(state)) return state;
  return state.showAgent ? { ...state, showAgent: false } : state;
}

export function readStoredAgentExpanded(storage: Pick<Storage, "getItem">): boolean {
  try {
    return storage.getItem(AGENT_EXPANDED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeStoredAgentExpanded(
  storage: Pick<Storage, "setItem">,
  expanded: boolean,
): void {
  try {
    storage.setItem(AGENT_EXPANDED_STORAGE_KEY, expanded ? "1" : "0");
  } catch {}
}
