"use client";

import {
  ArrowCounterClockwiseIcon,
  ArrowLeftIcon,
  ArrowsClockwiseIcon,
  BooksIcon,
  BrainIcon,
  CloudArrowUpIcon,
  GearIcon,
  GitBranchIcon,
  HardDrivesIcon,
  KeyboardIcon,
  MagnifyingGlassIcon,
  PuzzlePieceIcon,
  SparkleIcon,
  TerminalIcon,
  TranslateIcon,
  XIcon,
} from "@phosphor-icons/react";
import { motion, useReducedMotion } from "framer-motion";
import { useTheme } from "next-themes";
import { Fragment, useEffect, useMemo, useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import {
  type AcademicAgentController,
  type AgentSelectionController,
  DEFAULT_ACADEMIC_CONFIG,
  type ExternalAgentController,
  MemorySettings,
  SkillsSettings,
} from "@/features/agent";
import {
  type CloudBackupController,
  CloudBackupSettings,
  CloudSyncSettings,
} from "@/features/backup";
import { CITATION_STYLES, isBuiltInStyle, storedStyle, storeStyle } from "@/features/export";
import { GitHubAuthSettings, type GitSyncController, GitSyncSettings } from "@/features/git";
import { useI18n } from "@/features/i18n";
import { DiscoveryApiSettings, SemanticSearchSettings } from "@/features/library";
import {
  QUICK_START_STEP_IDS,
  QUICK_START_STEPS,
} from "@/features/onboarding/lib/quick-start-state";
import { WritingChecksSettings } from "@/features/writing-checks";
import { INSTANT_TRANSITION } from "@/lib/layout";
import { onStorageRefreshed } from "@/lib/storage/app-storage";
import {
  DEFAULT_EDITOR_SETTINGS,
  defaultSettingsFor,
  type EditorSettings,
  GIT_AUTO_BACKUP_INTERVALS,
  type MinimapSettings,
  type SettingsResetScope,
} from "../lib/editor-settings";
import {
  normalizeSettingsQuery,
  type SettingsItem,
  type SettingsSection,
  searchSettings,
} from "../lib/settings-search";
import { THEMES, themeLabel } from "../lib/theme";
import { useEditorSettings } from "../lib/use-editor-settings";
import { AgentConnectionSettings } from "./agent-connection-settings";
import { AppUpdateSettings } from "./app-update-settings";
import { FontSettings } from "./font-settings";
import { KeyboardShortcutSettings } from "./keyboard-shortcut-settings";
import { LayoutParserSettings } from "./layout-parser-settings";
import {
  blockItem,
  CategoryHeading,
  NumberStepper,
  rowItem,
  SectionCard,
  selectItem,
} from "./settings-fields";
import { TerminalFontSettings } from "./terminal-font-settings";
import { ThemeGrid } from "./theme-grid";
import { TranslationSettings } from "./translation-settings";

export type SettingsTabId =
  | "general"
  /** Older links; editor settings live in "general". */
  | "editor"
  | "library"
  | "translation"
  | "terminal"
  | "sync"
  | "shortcuts"
  | "agent"
  | "memory"
  | "skills"
  | "updates";
type SettingsCategory = Exclude<SettingsTabId, "editor">;

export interface SettingsPageProps {
  cloudBackup?: CloudBackupController;
  gitSync?: GitSyncController;
  /** Where the folder dialog starts when a cloud project is downloaded. */
  projectsRoot?: string | null;
  onOpenProject?: (path: string) => void;
  quickStart?: {
    step: number;
    saveError: boolean;
    onNext: () => void;
    onBack: () => void;
    onClose: () => void;
  };
  onOpenTerminal?: () => void;
  onOpenQuickStart?: () => void;
  onClose?: () => void;
  editorSettings?: EditorSettings;
  onUpdateEditorSettings?: (updates: Partial<EditorSettings>) => void;
  initialTab?: SettingsTabId;
  academicAgent?: AcademicAgentController;
  agentSelection?: AgentSelectionController;
  externalAgent?: ExternalAgentController;
}

/** The Quick Start steps that happen inside Settings: the category and the card to show. */
const GUIDE: Partial<Record<number, { tab: SettingsCategory; tour: string; anchor?: string }>> = {
  4: { tab: "agent", tour: "ai" },
  5: { tab: "agent", tour: "layout", anchor: "layout" },
  6: { tab: "agent", tour: "search", anchor: "search" },
  7: { tab: "skills", tour: "skills" },
  8: { tab: "sync", tour: "github", anchor: "github" },
};

/** Sidebar groups, in display order. Agent and Skills appear only with the built-in agent. */
const NAV_GROUPS: readonly {
  id: "preferences" | "research" | "ai" | "system";
  items: readonly { id: SettingsCategory; icon: typeof GearIcon }[];
}[] = [
  {
    id: "preferences",
    items: [
      { id: "general", icon: GearIcon },
      { id: "terminal", icon: TerminalIcon },
      { id: "shortcuts", icon: KeyboardIcon },
    ],
  },
  {
    id: "research",
    items: [
      { id: "library", icon: BooksIcon },
      { id: "translation", icon: TranslateIcon },
    ],
  },
  {
    id: "ai",
    items: [
      { id: "agent", icon: SparkleIcon },
      { id: "memory", icon: BrainIcon },
      { id: "skills", icon: PuzzlePieceIcon },
    ],
  },
  {
    id: "system",
    items: [
      { id: "sync", icon: CloudArrowUpIcon },
      { id: "updates", icon: ArrowsClockwiseIcon },
    ],
  },
];

/** What "Restore defaults" resets on each category; categories without one hide it. */
const RESET_SCOPE: Partial<Record<SettingsCategory, SettingsResetScope | "agent">> = {
  general: "editor",
  terminal: "terminal",
  sync: "git",
  agent: "agent",
};
const RESET_COPY = {
  editor: ["settings.restoreEditorTitle", "settings.restoreEditorMessage"],
  terminal: ["settings.restoreTerminalTitle", "settings.restoreTerminalMessage"],
  git: ["settings.restoreGitTitle", "settings.restoreGitMessage"],
  agent: ["settings.restoreAgentTitle", "settings.restoreAgentMessage"],
} as const;

export function SettingsPage({
  gitSync,
  cloudBackup,
  projectsRoot,
  onOpenProject,
  quickStart,
  onOpenQuickStart,
  onClose,
  editorSettings: externalEditorSettings,
  onUpdateEditorSettings: externalUpdateEditorSettings,
  initialTab = "general",
  academicAgent,
  agentSelection,
  externalAgent,
}: SettingsPageProps) {
  const { t, locale, setLocale, locales } = useI18n();
  const { theme, setTheme } = useTheme();

  // Fall back to local state when the shell does not own the settings.
  const internalEditorSettings = useEditorSettings(!externalEditorSettings);
  const settings = externalEditorSettings ?? internalEditorSettings.settings;
  const update = externalUpdateEditorSettings ?? internalEditorSettings.updateSettings;

  const [activeTab, setActiveTab] = useState<SettingsCategory>(
    initialTab === "editor" ? "general" : initialTab,
  );
  const [syncSubTab, setSyncSubTab] = useState<"cloudSync" | "git" | "cloudBackup">("cloudSync");
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [citationStyle, setCitationStyle] = useState(storedStyle);
  useEffect(
    () => onStorageRefreshed("glossa-export-style-v1", () => setCitationStyle(storedStyle())),
    [],
  );
  const guide = quickStart ? GUIDE[quickStart.step] : undefined;
  const currentTab = guide?.tab ?? activeTab;
  const activeSyncSubTab = guide?.tab === "sync" && guide.anchor === "github" ? "git" : syncSubTab;
  const guideStep = quickStart ? QUICK_START_STEP_IDS[quickStart.step] : undefined;
  const searching = Boolean(normalizeSettingsQuery(searchQuery));

  useEffect(() => {
    if (!guide) return;
    setActiveTab(guide.tab);
    setSearchQuery("");
    const frame = requestAnimationFrame(() => {
      const container = document.querySelector<HTMLElement>('[data-settings-section="content"]');
      if (!container) return;
      const section = guide.anchor
        ? document.querySelector<HTMLElement>(`[data-settings-section="${guide.anchor}"]`)
        : null;
      container.scrollTop = section
        ? section.getBoundingClientRect().top -
          container.getBoundingClientRect().top +
          container.scrollTop -
          16
        : 0;
    });
    return () => cancelAnimationFrame(frame);
  }, [guide]);

  // Escape leaves Settings unless a field, menu or dialog handled it first.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !(
          event.target instanceof Element &&
          event.target.closest('[data-shortcut-recorder], [role="dialog"], [role="alertdialog"]')
        )
      ) {
        if (quickStart) quickStart.onClose();
        else onClose?.();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, quickStart]);

  const close = quickStart ? quickStart.onClose : onClose;
  const resetScope = searching ? undefined : RESET_SCOPE[currentTab];
  const restoreDefaults = () => {
    if (resetScope === "agent") academicAgent?.setConfig(DEFAULT_ACADEMIC_CONFIG);
    else if (resetScope) update(defaultSettingsFor(resetScope));
  };

  const navGroups = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        id: group.id,
        label: t(`settings.navGroups.${group.id}`),
        items: group.items
          .filter((item) => academicAgent || (item.id !== "agent" && item.id !== "skills"))
          .map((item) => ({
            ...item,
            label: t(`settings.categories.${item.id}`),
            desc: t(`settings.categories.${item.id}Desc`),
          })),
      })).filter((group) => group.items.length > 0),
    [t, academicAgent],
  );
  const navItems = navGroups.flatMap((group) => group.items);
  const reducedMotion = useReducedMotion();

  const saveState = academicAgent?.settingsSaveError
    ? "failed"
    : academicAgent && !academicAgent.settingsSaved
      ? "saving"
      : "saved";

  const minimap = (patch: Partial<MinimapSettings>) =>
    update({ minimap: { ...settings.minimap, ...patch } });
  const toggle = (
    id: string,
    label: string,
    description: string | undefined,
    checked: boolean,
    onChange: (value: boolean) => void,
    options: { nested?: boolean; data?: string } = {},
  ): SettingsItem =>
    rowItem(
      id,
      { label, description, nested: options.nested },
      <Switch
        aria-label={label}
        checked={checked}
        onCheckedChange={onChange}
        {...(options.data ? { [options.data]: true } : {})}
      />,
    );
  const fontTerms = (["uiFontFamily", "textFontFamily", "codeFontFamily"] as const).flatMap(
    (field) => [t(`settings.fonts.${field}`), t(`settings.fonts.${field}Desc`)],
  );

  const sections: SettingsSection<SettingsCategory>[] = [
    // General and editor
    {
      id: "language",
      tab: "general",
      title: t("settings.general.language"),
      items: [
        selectItem("language", {
          label: t("settings.general.interfaceLanguage"),
          description: t("settings.general.interfaceLanguageDesc"),
          value: locale,
          onChange: (value) => {
            const next = locales.find((entry) => entry.id === value);
            if (next) setLocale(next.id);
          },
          options: locales.map((entry) => ({ value: entry.id, label: entry.nativeName })),
        }),
      ],
    },
    {
      id: "appearance",
      tab: "general",
      title: t("settings.general.appearance"),
      description: t("settings.general.themeDesc"),
      items: [
        blockItem(
          "theme",
          [t("settings.general.theme"), ...THEMES.map((option) => themeLabel(option, t))],
          <ThemeGrid theme={theme} onSelect={setTheme} label={t("settings.general.theme")} />,
        ),
      ],
    },
    {
      id: "display",
      tab: "general",
      title: t("settings.display.title"),
      items: [
        {
          id: "fonts",
          terms: fontTerms,
          node: <FontSettings settings={settings} onChange={update} />,
        },
        rowItem(
          "fontSize",
          {
            label: t("settings.display.fontSize"),
            description: t("settings.display.fontSizeDesc"),
          },
          <NumberStepper
            value={settings.fontSize}
            onChange={(fontSize) => update({ fontSize })}
            min={8}
            max={32}
            unit="px"
            ariaLabel={t("settings.display.fontSize")}
          />,
        ),
        rowItem(
          "lineHeight",
          {
            label: t("settings.display.lineHeight"),
            description: t("settings.display.lineHeightDesc"),
          },
          <NumberStepper
            value={settings.lineHeight}
            onChange={(lineHeight) => update({ lineHeight })}
            min={1}
            max={3}
            step={0.1}
            ariaLabel={t("settings.display.lineHeight")}
          />,
        ),
        selectItem("lineNumbers", {
          label: t("settings.display.lineNumbers"),
          value: settings.lineNumbers,
          onChange: (value) => update({ lineNumbers: value as EditorSettings["lineNumbers"] }),
          options: [
            { value: "on", label: t("settings.options.on") },
            { value: "off", label: t("settings.options.off") },
            { value: "relative", label: t("settings.options.lineNumbersRelative") },
            { value: "interval", label: t("settings.options.lineNumbersInterval") },
          ],
        }),
        selectItem("renderWhitespace", {
          label: t("settings.display.renderWhitespace"),
          value: settings.renderWhitespace,
          onChange: (value) =>
            update({ renderWhitespace: value as EditorSettings["renderWhitespace"] }),
          options: [
            { value: "none", label: t("settings.options.never") },
            { value: "boundary", label: t("settings.options.whitespaceBoundary") },
            { value: "selection", label: t("settings.options.whitespaceSelection") },
            { value: "trailing", label: t("settings.options.whitespaceTrailing") },
            { value: "all", label: t("settings.options.whitespaceAll") },
          ],
        }),
        selectItem("cursorStyle", {
          label: t("settings.display.cursorStyle"),
          value: settings.cursorStyle,
          onChange: (value) => update({ cursorStyle: value as EditorSettings["cursorStyle"] }),
          options: [
            { value: "line", label: t("settings.options.cursorLine") },
            { value: "block", label: t("settings.options.cursorBlock") },
            { value: "underline", label: t("settings.options.cursorUnderline") },
            { value: "line-thin", label: t("settings.options.cursorThinLine") },
          ],
        }),
        toggle(
          "smoothScrolling",
          t("settings.display.smoothScrolling"),
          t("settings.display.smoothScrollingDesc"),
          settings.smoothScrolling,
          (smoothScrolling) => update({ smoothScrolling }),
        ),
        toggle(
          "focusMode",
          t("settings.display.focusMode"),
          t("settings.display.focusModeDesc"),
          settings.focusMode,
          (focusMode) => update({ focusMode }),
        ),
        ...(settings.focusMode
          ? [
              selectItem("focusUnit", {
                label: t("settings.display.focusUnit"),
                nested: true,
                value: settings.focusUnit,
                onChange: (value) =>
                  update({ focusUnit: value === "sentence" ? "sentence" : "paragraph" }),
                options: [
                  { value: "paragraph", label: t("settings.display.focusParagraph") },
                  { value: "sentence", label: t("settings.display.focusSentence") },
                ],
              }),
              toggle(
                "typewriterScrolling",
                t("settings.display.typewriterScrolling"),
                t("settings.display.typewriterScrollingDesc"),
                settings.typewriterScrolling,
                (typewriterScrolling) => update({ typewriterScrolling }),
                { nested: true },
              ),
            ]
          : []),
      ],
    },
    {
      id: "editing",
      tab: "general",
      title: t("settings.editing.title"),
      items: [
        selectItem("wordWrap", {
          label: t("settings.display.wordWrap"),
          value: settings.wordWrap,
          onChange: (value) => update({ wordWrap: value as EditorSettings["wordWrap"] }),
          options: [
            { value: "off", label: t("settings.options.off") },
            { value: "on", label: t("settings.options.wrapWindow") },
            {
              value: "wordWrapColumn",
              label: t("settings.options.wrapColumn", { column: settings.wordWrapColumn }),
            },
            {
              value: "bounded",
              label: t("settings.options.wrapBounded", { column: settings.wordWrapColumn }),
            },
          ],
        }),
        rowItem(
          "tabSize",
          { label: t("settings.editing.tabSize"), description: t("settings.editing.tabSizeDesc") },
          <NumberStepper
            value={settings.tabSize}
            onChange={(tabSize) => update({ tabSize })}
            min={1}
            max={8}
            ariaLabel={t("settings.editing.tabSize")}
          />,
        ),
        toggle(
          "insertSpaces",
          t("settings.editing.insertSpaces"),
          t("settings.editing.insertSpacesDesc"),
          settings.insertSpaces,
          (insertSpaces) => update({ insertSpaces }),
        ),
        selectItem("autoClosingBrackets", {
          label: t("settings.editing.autoClosingBrackets"),
          value: settings.autoClosingBrackets,
          onChange: (value) =>
            update({ autoClosingBrackets: value as EditorSettings["autoClosingBrackets"] }),
          options: [
            { value: "always", label: t("settings.options.always") },
            { value: "languageDefined", label: t("settings.options.languageDefault") },
            { value: "beforeWhitespace", label: t("settings.options.beforeWhitespace") },
            { value: "never", label: t("settings.options.never") },
          ],
        }),
        toggle(
          "formatOnSave",
          t("settings.editing.formatOnSave"),
          t("settings.editing.formatOnSaveDesc"),
          settings.formatOnSave,
          (formatOnSave) => update({ formatOnSave }),
        ),
        toggle(
          "vimMode",
          t("settings.editing.vimMode"),
          t("settings.editing.vimModeDesc"),
          settings.vimMode,
          (vimMode) => update({ vimMode }),
        ),
      ],
    },
    {
      id: "minimap",
      tab: "general",
      title: t("settings.minimap.title"),
      items: [
        toggle(
          "minimap",
          t("settings.minimap.enable"),
          t("settings.minimap.enableDesc"),
          settings.minimap.enabled,
          (enabled) => minimap({ enabled }),
        ),
        ...(settings.minimap.enabled
          ? [
              selectItem("minimapSide", {
                label: t("settings.minimap.side"),
                nested: true,
                value: settings.minimap.side,
                onChange: (value) => minimap({ side: value as MinimapSettings["side"] }),
                options: [
                  { value: "right", label: t("settings.options.right") },
                  { value: "left", label: t("settings.options.left") },
                ],
              }),
              selectItem("minimapSlider", {
                label: t("settings.minimap.showSlider"),
                nested: true,
                value: settings.minimap.showSlider,
                onChange: (value) =>
                  minimap({ showSlider: value as MinimapSettings["showSlider"] }),
                options: [
                  { value: "mouseover", label: t("settings.options.onHover") },
                  { value: "always", label: t("settings.options.always") },
                ],
              }),
              toggle(
                "minimapCharacters",
                t("settings.minimap.renderCharacters"),
                t("settings.minimap.renderCharactersDesc"),
                settings.minimap.renderCharacters,
                (renderCharacters) => minimap({ renderCharacters }),
                { nested: true },
              ),
              rowItem(
                "minimapScale",
                { label: t("settings.minimap.scale"), nested: true },
                <NumberStepper
                  value={settings.minimap.scale}
                  onChange={(scale) => minimap({ scale })}
                  min={1}
                  max={3}
                  unit="×"
                  ariaLabel={t("settings.minimap.scale")}
                />,
              ),
            ]
          : []),
      ],
    },
    {
      id: "writing",
      tab: "general",
      title: t("writing.title"),
      terms: [t("settings.keywords.writing")],
      render: () => <WritingChecksSettings />,
    },

    // Library
    {
      id: "citations",
      tab: "library",
      title: t("settings.citations.title"),
      items: [
        selectItem("citationStyle", {
          label: t("settings.citations.style"),
          description: t("settings.citations.styleDesc"),
          value: citationStyle,
          onChange: (value) => {
            if (!isBuiltInStyle(value)) return;
            storeStyle(value);
            setCitationStyle(value);
          },
          options: CITATION_STYLES.map((style) => ({ value: style.id, label: style.label })),
        }),
      ],
    },
    {
      id: "discoveryApi",
      tab: "library",
      title: t("library.discover.apiKeys.title"),
      terms: ["OpenAlex", "Semantic Scholar", "API Key", t("library.discover.title")],
      render: () => <DiscoveryApiSettings />,
    },
    {
      id: "semantic",
      tab: "library",
      title: t("library.semantic.title"),
      terms: [t("settings.keywords.semantic")],
      render: () => <SemanticSearchSettings />,
    },

    // Translation
    {
      id: "translation",
      tab: "translation",
      title: t("settings.categories.translation"),
      terms: [t("settings.keywords.translation")],
      render: () => <TranslationSettings />,
    },

    // Agent
    ...(academicAgent
      ? [
          {
            id: "agent",
            tab: "agent" as const,
            title: t("settings.categories.agent"),
            terms: [
              t("settings.categories.agentDesc"),
              t("agent.settings.personalPrompt"),
              t("agent.external.defaultAgent"),
              t("settings.keywords.agent"),
              t("settings.keywords.externalAgents"),
            ],
            render: () => (
              <AgentConnectionSettings agent={academicAgent} selection={agentSelection} />
            ),
          },
          {
            id: "skills",
            tab: "skills" as const,
            title: t("settings.categories.skills"),
            terms: [t("agent.skills.title"), t("settings.keywords.skills")],
            render: () => (
              <SkillsSettings
                agent={academicAgent}
                selection={agentSelection}
                externalAgent={externalAgent}
              />
            ),
          },
        ]
      : []),
    {
      id: "memory",
      tab: "memory",
      title: t("agent.memory.title"),
      terms: ["memory", "记忆", "background", "背景", t("agent.memory.title")],
      render: () => <MemorySettings projectPath={gitSync?.projectPath} />,
    },
    {
      id: "layout",
      tab: "agent",
      title: t("layoutParser.title"),
      terms: [t("settings.keywords.layoutParser")],
      anchor: "layout",
      render: () => <LayoutParserSettings />,
    },

    // Terminal
    {
      id: "terminal",
      tab: "terminal",
      title: t("settings.terminalSection.title"),
      items: [
        {
          id: "terminalFontFamily",
          terms: [
            t("settings.terminalSection.fontFamily"),
            t("settings.terminalSection.fontFamilyDesc"),
          ],
          node: (
            <TerminalFontSettings
              value={settings.terminalFontFamily}
              onChange={(terminalFontFamily) => update({ terminalFontFamily })}
            />
          ),
        },
        rowItem(
          "terminalFontSize",
          { label: t("settings.terminalSection.fontSize") },
          <NumberStepper
            value={settings.terminalFontSize}
            onChange={(terminalFontSize) => update({ terminalFontSize })}
            min={8}
            max={32}
            unit="px"
            ariaLabel={t("settings.terminalSection.fontSize")}
          />,
        ),
        rowItem(
          "terminalLineHeight",
          { label: t("settings.terminalSection.lineHeight") },
          <NumberStepper
            value={settings.terminalLineHeight}
            onChange={(terminalLineHeight) => update({ terminalLineHeight })}
            min={1}
            max={3}
            step={0.1}
            ariaLabel={t("settings.terminalSection.lineHeight")}
          />,
        ),
        selectItem("terminalShellMode", {
          label: t("settings.terminalSection.shellMode"),
          value: settings.terminalShellMode,
          onChange: (value) =>
            update({ terminalShellMode: value as EditorSettings["terminalShellMode"] }),
          options: [
            { value: "auto", label: t("settings.options.shellAuto") },
            { value: "custom", label: t("settings.options.shellCustom") },
          ],
        }),
        ...(settings.terminalShellMode === "custom"
          ? [
              rowItem(
                "terminalShellPath",
                {
                  label: t("settings.terminalSection.shellPath"),
                  description: t("settings.terminalSection.shellPathDesc"),
                  nested: true,
                },
                <ShellPathInput
                  value={settings.terminalShellPath}
                  onChange={(terminalShellPath) => update({ terminalShellPath })}
                  label={t("settings.terminalSection.shellPath")}
                  placeholder={t("settings.terminalSection.shellPathPlaceholder")}
                />,
              ),
            ]
          : []),
      ],
    },

    // Sync and backup
    {
      id: "cloudSync",
      tab: "sync",
      title: t("cloudSync.title"),
      terms: ["Cloudflare", "Worker", "D1", "R2", "E2EE", t("cloudSync.title")],
      render: () => (
        <CloudSyncSettings
          projectPath={gitSync?.projectPath}
          projectsRoot={projectsRoot}
          onOpenProject={onOpenProject}
        />
      ),
    },
    {
      id: "git",
      tab: "sync",
      title: t("settings.gitSection.title"),
      anchor: "github",
      items: [
        blockItem(
          "github",
          ["GitHub", t("settings.gitSection.login"), t("settings.gitSection.installCli")],
          <GitHubAuthSettings />,
        ),
        blockItem(
          "gitSync",
          [
            t("settings.gitSection.syncProject"),
            t("settings.gitSection.fetchNow"),
            t("settings.gitSection.pullNow"),
            t("settings.gitSection.backupNow"),
          ],
          <GitSyncSettings controller={gitSync} />,
        ),
        toggle(
          "gitAutoFetchEnabled",
          t("settings.gitSection.autoFetch"),
          t("settings.gitSection.autoFetchDesc"),
          settings.gitAutoFetchEnabled,
          (gitAutoFetchEnabled) => update({ gitAutoFetchEnabled }),
        ),
        ...(settings.gitAutoFetchEnabled
          ? [
              selectItem("gitAutoFetchInterval", {
                label: t("settings.gitSection.interval"),
                nested: true,
                value: settings.gitAutoFetchIntervalSeconds,
                onChange: (value) =>
                  update({
                    gitAutoFetchIntervalSeconds:
                      Number.parseInt(value, 10) ||
                      DEFAULT_EDITOR_SETTINGS.gitAutoFetchIntervalSeconds,
                  }),
                options: [
                  { value: 30, label: t("settings.units.seconds", { count: 30 }) },
                  ...[1, 2, 5, 10].map((minutes) => ({
                    value: minutes * 60,
                    label: t("settings.units.minutes", { count: minutes }),
                  })),
                ],
              }),
            ]
          : []),
        {
          ...toggle(
            "gitAutoBackupEnabled",
            t("settings.gitSection.autoBackup"),
            undefined,
            settings.gitAutoBackupEnabled,
            (gitAutoBackupEnabled) => update({ gitAutoBackupEnabled }),
            { data: "data-git-auto-backup" },
          ),
          terms: [t("settings.gitSection.autoBackup"), t("settings.gitSection.autoBackupDesc")],
        },
        ...(settings.gitAutoBackupEnabled
          ? [
              selectItem("gitAutoBackupInterval", {
                label: t("settings.gitSection.autoBackupInterval"),
                nested: true,
                value: settings.gitAutoBackupIntervalMinutes,
                onChange: (value) =>
                  update({
                    gitAutoBackupIntervalMinutes:
                      GIT_AUTO_BACKUP_INTERVALS.find((minutes) => String(minutes) === value) ??
                      DEFAULT_EDITOR_SETTINGS.gitAutoBackupIntervalMinutes,
                  }),
                options: GIT_AUTO_BACKUP_INTERVALS.map((minutes) => ({
                  value: minutes,
                  label: t("settings.units.minutes", { count: minutes }),
                })),
              }),
              toggle(
                "gitAutoBackupPush",
                t("settings.gitSection.autoBackupPush"),
                undefined,
                settings.gitAutoBackupPush,
                (gitAutoBackupPush) => update({ gitAutoBackupPush }),
                { nested: true, data: "data-git-auto-backup-push" },
              ),
            ]
          : []),
      ],
    },
    {
      id: "cloudBackup",
      tab: "sync",
      title: t("cloudBackup.title"),
      terms: [t("settings.categories.syncDesc"), "R2", "S3"],
      render: () => (
        <SectionCard
          title={t("cloudBackup.title")}
          description={t("settings.syncTabs.snapshotDesc")}
        >
          {cloudBackup ? (
            <div className="p-4">
              <CloudBackupSettings controller={cloudBackup} />
            </div>
          ) : (
            <p className="px-4 py-3 text-xs text-muted">{t("cloudBackup.desktopOnly")}</p>
          )}
        </SectionCard>
      ),
    },

    // Shortcuts and updates
    {
      id: "shortcuts",
      tab: "shortcuts",
      title: t("settings.categories.shortcuts"),
      filtersItself: true,
      render: (query) => (
        <KeyboardShortcutSettings
          query={query}
          heading={
            query ? (
              <h2 className="section-label">{t("settings.categories.shortcuts")}</h2>
            ) : undefined
          }
        />
      ),
    },
    {
      id: "updates",
      tab: "updates",
      title: t("settings.categories.updates"),
      terms: [t("settings.updates.automatic"), t("settings.keywords.updates")],
      render: () => <AppUpdateSettings />,
    },
  ];

  const renderSection = (section: SettingsSection<SettingsCategory>, query: string) =>
    section.render ? (
      section.anchor ? (
        <div data-settings-section={section.anchor}>{section.render(query)}</div>
      ) : (
        section.render(query)
      )
    ) : (
      <SectionCard title={section.title} description={section.description} anchor={section.anchor}>
        {section.items?.map((item) => (
          <Fragment key={item.id}>{item.node}</Fragment>
        ))}
      </SectionCard>
    );

  const results = searching ? searchSettings(sections, searchQuery) : [];
  const query = normalizeSettingsQuery(searchQuery);
  const current = navItems.find((item) => item.id === currentTab);

  const restoreButton = resetScope && (
    <Tooltip label={t(RESET_COPY[resetScope][0])}>
      <button
        type="button"
        onClick={() => setConfirmRestore(true)}
        disabled={Boolean(quickStart) || (resetScope === "agent" && academicAgent?.working)}
        aria-label={t("settings.restoreDefaults")}
        className="btn btn-sm"
      >
        <ArrowCounterClockwiseIcon className="size-3.5" aria-hidden="true" />
        <span>{t("settings.restoreDefaults")}</span>
      </button>
    </Tooltip>
  );

  return (
    <div
      data-settings-page
      className="fixed inset-0 z-50 flex h-screen w-screen overflow-hidden bg-background text-foreground"
    >
      <aside className="flex w-64 shrink-0 flex-col border-r border-border bg-surface">
        <div className="space-y-3 px-3 pt-3">
          <button
            type="button"
            onClick={close}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[13px] font-medium text-foreground-secondary transition-colors hover:bg-accent-hover hover:text-foreground"
          >
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            <span className="flex-1 text-left">{t("settings.back")}</span>
            <kbd className="kbd-quiet">Esc</kbd>
          </button>
          <div className="relative">
            <MagnifyingGlassIcon
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              disabled={Boolean(quickStart)}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              onKeyDown={(event) => {
                // The first Escape clears the search; the next one leaves Settings.
                if (event.key === "Escape" && searchQuery) {
                  event.preventDefault();
                  setSearchQuery("");
                }
              }}
              placeholder={t("settings.search")}
              className="settings-control settings-search-control w-full"
              aria-label={t("settings.search")}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-muted transition-colors hover:text-foreground"
                aria-label={t("common.clear")}
              >
                <XIcon className="size-3" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <nav
          aria-label={t("workbench.settings")}
          className="flex-1 select-none space-y-5 overflow-y-auto px-3 py-4"
        >
          {navGroups.map((group) => (
            <div key={group.id} className="space-y-0.5">
              <p className="section-label px-2 pb-1">{group.label}</p>
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = !searching && currentTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={Boolean(quickStart)}
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => {
                      setActiveTab(item.id);
                      setSearchQuery("");
                    }}
                    className={`relative flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-[13px] transition-colors duration-100 disabled:cursor-default ${
                      isActive
                        ? "font-medium text-foreground"
                        : "text-foreground-secondary hover:bg-accent-hover hover:text-foreground"
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="settings-nav-indicator"
                        transition={
                          reducedMotion
                            ? INSTANT_TRANSITION
                            : { type: "spring", stiffness: 520, damping: 42 }
                        }
                        className="absolute inset-0 rounded-md bg-accent/10"
                      />
                    )}
                    <Icon
                      aria-hidden="true"
                      weight={isActive ? "fill" : "regular"}
                      className={`relative size-4 shrink-0 ${isActive ? "text-accent" : "text-muted-foreground"}`}
                    />
                    <span className="relative truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3">
          <span
            role="status"
            className="inline-flex min-w-0 items-center gap-1.5 text-[11px] text-muted"
          >
            <span
              aria-hidden="true"
              className={`size-1.5 shrink-0 rounded-full ${
                saveState === "failed"
                  ? "bg-error"
                  : saveState === "saving"
                    ? "bg-border-dark"
                    : "bg-success"
              }`}
            />
            <span className="truncate">
              {t(`settings.${saveState === "failed" ? "saveFailed" : saveState}`)}
            </span>
          </span>
          {!quickStart && onOpenQuickStart && (
            <button
              type="button"
              onClick={onOpenQuickStart}
              className="shrink-0 text-[11px] text-muted transition-colors hover:text-foreground"
            >
              {t("onboarding.name")}
            </button>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {quickStart && guideStep && (
          <section
            data-quick-start
            data-tour-step={guide?.tour ?? "github"}
            aria-labelledby="settings-guide-heading"
            className="motion-fade shrink-0 border-b border-accent/25 bg-accent/5 px-8 py-4"
          >
            <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-accent">
                  {t("onboarding.progress", {
                    current: quickStart.step + 1,
                    total: QUICK_START_STEPS,
                  })}
                </p>
                <h2 id="settings-guide-heading" className="mt-1 text-sm font-semibold">
                  {t(`onboarding.steps.${guideStep}.title`)}
                </h2>
                <p className="mt-1 max-w-3xl text-xs leading-6 text-muted">
                  {t(`onboarding.steps.${guideStep}.body`)}
                </p>
                {quickStart.saveError && (
                  <p role="alert" className="mt-1 text-xs text-error">
                    {t("onboarding.storageError")}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {quickStart.step < QUICK_START_STEPS - 1 && (
                  <button
                    type="button"
                    className="px-2 text-xs text-muted transition-colors hover:text-foreground"
                    onClick={quickStart.onNext}
                  >
                    {t("onboarding.skip")}
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={quickStart.onBack}>
                  {t("onboarding.back")}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={quickStart.onNext}
                >
                  {t(
                    quickStart.step === QUICK_START_STEPS - 1
                      ? "onboarding.finish"
                      : "onboarding.next",
                  )}
                </button>
              </div>
            </div>
          </section>
        )}

        <main
          data-settings-section="content"
          className="min-h-0 flex-1 overflow-y-auto px-8 pb-16 pt-10"
        >
          <div className="mx-auto max-w-3xl space-y-8">
            {academicAgent?.settingsSaveError && (
              <p
                role="alert"
                className="select-text rounded-lg border border-error/30 bg-error/10 px-4 py-3 text-xs text-error"
              >
                {t("settings.saveFailed")}: {academicAgent.settingsSaveError}
              </p>
            )}
            {searching ? (
              <>
                <CategoryHeading
                  title={t("settings.searchResults")}
                  description={t("settings.searchResultsFor", { query: searchQuery.trim() })}
                />
                {/* Every child is conditional, so no match leaves this empty and reveals the hint below. */}
                <div data-settings-results className="peer space-y-8 empty:hidden">
                  {navItems.map((category) => {
                    const matches = results.filter(
                      (section) => section.tab === category.id && !section.filtersItself,
                    );
                    const selfFiltering = results.filter(
                      (section) => section.tab === category.id && section.filtersItself,
                    );
                    return (
                      <Fragment key={category.id}>
                        {matches.length > 0 && (
                          <div className="space-y-4">
                            <h2 className="section-label">{category.label}</h2>
                            {matches.map((section) => (
                              <Fragment key={section.id}>{renderSection(section, query)}</Fragment>
                            ))}
                          </div>
                        )}
                        {selfFiltering.map((section) => (
                          <Fragment key={section.id}>{renderSection(section, query)}</Fragment>
                        ))}
                      </Fragment>
                    );
                  })}
                </div>
                <p
                  data-settings-no-results
                  className="hidden rounded-xl border border-dashed border-border px-4 py-10 text-center text-[13px] leading-6 text-muted peer-empty:block"
                >
                  {t("settings.searchEmpty", { query: searchQuery.trim() })}
                </p>
              </>
            ) : (
              <div className="motion-fade space-y-8" key={currentTab}>
                {current && (
                  <CategoryHeading
                    title={current.label}
                    description={current.desc}
                    actions={restoreButton}
                  />
                )}
                {currentTab === "sync" && (
                  <div
                    role="tablist"
                    aria-label={t("settings.categories.sync")}
                    className="grid grid-cols-3 gap-1.5 rounded-xl border border-border bg-surface p-1"
                  >
                    {(
                      [
                        {
                          id: "cloudSync",
                          label: t("settings.syncTabs.cloud"),
                          tag: t("settings.syncTabs.cloudTag"),
                          icon: CloudArrowUpIcon,
                        },
                        {
                          id: "git",
                          label: t("settings.syncTabs.git"),
                          icon: GitBranchIcon,
                        },
                        {
                          id: "cloudBackup",
                          label: t("settings.syncTabs.snapshot"),
                          icon: HardDrivesIcon,
                        },
                      ] as const
                    ).map((tab) => {
                      const TabIcon = tab.icon;
                      const selected = activeSyncSubTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          onClick={() => setSyncSubTab(tab.id)}
                          className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                            selected
                              ? "bg-background text-foreground shadow-xs ring-1 ring-border"
                              : "text-foreground-secondary hover:bg-accent-hover hover:text-foreground"
                          }`}
                        >
                          <TabIcon
                            aria-hidden="true"
                            weight={selected ? "fill" : "regular"}
                            className={`size-3.5 shrink-0 ${selected ? "text-accent" : "text-muted-foreground"}`}
                          />
                          <span className="truncate">{tab.label}</span>
                          {"tag" in tab && (
                            <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-medium text-accent">
                              {tab.tag}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
                {sections
                  .filter((section) => section.tab === currentTab)
                  .map((section) =>
                    currentTab === "sync" ? (
                      <div
                        key={section.id}
                        role="tabpanel"
                        hidden={activeSyncSubTab !== section.id}
                      >
                        {renderSection(section, "")}
                      </div>
                    ) : (
                      <Fragment key={section.id}>{renderSection(section, "")}</Fragment>
                    ),
                  )}
              </div>
            )}
          </div>
        </main>
      </div>
      {confirmRestore && resetScope && (
        <ConfirmDialog
          title={t(RESET_COPY[resetScope][0])}
          message={t(RESET_COPY[resetScope][1])}
          confirmLabel={t("settings.restoreDefaults")}
          onConfirm={() => {
            setConfirmRestore(false);
            restoreDefaults();
          }}
          onCancel={() => setConfirmRestore(false)}
        />
      )}
    </div>
  );
}

/** Saves the shell path when editing ends, not on every keystroke. */
function ShellPathInput({
  value,
  onChange,
  label,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onChange(draft.trim());
    setDraft(null);
  };
  return (
    <input
      type="text"
      value={draft ?? value}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
      }}
      placeholder={placeholder}
      spellCheck={false}
      className="settings-control w-64 font-mono"
      aria-label={label}
    />
  );
}
