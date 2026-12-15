"use client";

import {
  ArrowsInSimpleIcon,
  ArrowsOutSimpleIcon,
  BrainIcon,
  ClockCounterClockwiseIcon,
  PlusIcon,
} from "@phosphor-icons/react";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/features/i18n";
import { shortcutLabel, useKeyboardShortcuts } from "@/features/settings";
import { useAgentChatActions } from "./chat-interactive-blocks";

export function ConversationActions({
  disabled,
  onNew,
  onHistory,
}: {
  disabled: boolean;
  onNew: () => Promise<unknown>;
  onHistory: () => void;
}) {
  const { t } = useI18n();
  const { bindings } = useKeyboardShortcuts();
  const chatActions = useAgentChatActions();
  const expanded = Boolean(chatActions?.expanded);
  const expandLabel = t(expanded ? "agent.collapseWorkspace" : "agent.expandWorkspace");
  const expandKeys = shortcutLabel(bindings.toggleAgentExpand);
  return (
    <div className="ml-auto flex items-center gap-1">
      {expanded &&
        chatActions?.reviewCount &&
        chatActions.reviewCount > 0 &&
        chatActions.onOpenReview && (
          <button type="button" className="btn btn-sm mr-1" onClick={chatActions.onOpenReview}>
            {t("workbench.reviewSuggestions", { count: chatActions.reviewCount })}
          </button>
        )}
      {chatActions?.onOpenMemory && (
        <Tooltip label={t("agent.memory.title")}>
          <button
            type="button"
            className="toolbar-icon-button"
            aria-label={t("agent.memory.title")}
            onClick={chatActions.onOpenMemory}
          >
            <BrainIcon size={16} aria-hidden="true" />
          </button>
        </Tooltip>
      )}
      <Tooltip label={t("agent.newConversation")}>
        <button
          type="button"
          className="toolbar-icon-button"
          disabled={disabled}
          aria-label={t("agent.newConversation")}
          onClick={() => void onNew()}
        >
          <PlusIcon size={16} aria-hidden="true" />
        </button>
      </Tooltip>
      <Tooltip label={t("agent.history.title")}>
        <button
          type="button"
          className="toolbar-icon-button"
          disabled={disabled}
          aria-label={t("agent.history.title")}
          onClick={onHistory}
        >
          <ClockCounterClockwiseIcon size={16} aria-hidden="true" />
        </button>
      </Tooltip>
      {chatActions?.onToggleExpand && (
        <Tooltip label={expandLabel} keys={expandKeys || undefined}>
          <button
            type="button"
            className="toolbar-icon-button"
            aria-pressed={expanded}
            aria-label={expandLabel}
            onClick={chatActions.onToggleExpand}
          >
            {expanded ? (
              <ArrowsInSimpleIcon size={16} aria-hidden="true" />
            ) : (
              <ArrowsOutSimpleIcon size={16} aria-hidden="true" />
            )}
          </button>
        </Tooltip>
      )}
    </div>
  );
}
