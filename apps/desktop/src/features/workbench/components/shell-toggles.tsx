"use client";

import {
  GearIcon,
  GraphIcon,
  LightbulbIcon,
  SidebarSimpleIcon,
  SparkleIcon,
  TerminalWindowIcon,
} from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/features/i18n";

export type ShellToggle = { active: boolean; keys?: string; onToggle: () => void };

function ToggleButton({
  label,
  toggle,
  tour,
  children,
}: {
  label: string;
  toggle: ShellToggle;
  tour?: string;
  children: ReactNode;
}) {
  return (
    <Tooltip label={label} keys={toggle.keys}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={toggle.active}
        data-tour={tour}
        onClick={toggle.onToggle}
        className="toolbar-icon-button"
      >
        {children}
      </button>
    </Tooltip>
  );
}

/** Shows or hides the sidebar; sits at the start of the header. */
export function SidebarToggle({ toggle }: { toggle: ShellToggle }) {
  const { t } = useI18n();
  return (
    <ToggleButton label={t("shortcuts.actions.sidebar")} toggle={toggle}>
      <SidebarSimpleIcon className="size-4" aria-hidden="true" />
    </ToggleButton>
  );
}

/** The panels that open beside the document, at the end of the header. */
export function PanelToggles({
  capture,
  graph,
  terminal,
  agent,
  settings,
}: {
  /** Opens the quick-capture box for an idea. */
  capture?: ShellToggle;
  graph: ShellToggle;
  terminal: ShellToggle;
  agent: ShellToggle;
  settings: ShellToggle;
}) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-0.5">
      {capture && (
        <ToggleButton label={t("ideas.actions.capture")} toggle={capture}>
          <LightbulbIcon className="size-4" aria-hidden="true" />
        </ToggleButton>
      )}
      <ToggleButton label={t("workbench.graph")} toggle={graph}>
        <GraphIcon className="size-4" aria-hidden="true" />
      </ToggleButton>
      <ToggleButton label={t("workbench.terminal")} toggle={terminal}>
        <TerminalWindowIcon className="size-4" aria-hidden="true" />
      </ToggleButton>
      <ToggleButton label={t("workbench.agent")} toggle={agent}>
        <SparkleIcon className="size-4" aria-hidden="true" />
      </ToggleButton>
      <ToggleButton label={t("workbench.settings")} toggle={settings} tour="settings">
        <GearIcon className="size-4" aria-hidden="true" />
      </ToggleButton>
    </div>
  );
}
