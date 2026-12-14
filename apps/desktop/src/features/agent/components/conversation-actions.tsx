"use client";

import { BrainIcon, ClockCounterClockwiseIcon, PlusIcon } from "@phosphor-icons/react";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/features/i18n";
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
  const chatActions = useAgentChatActions();
  return (
    <div className="ml-auto flex items-center gap-1">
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
    </div>
  );
}
