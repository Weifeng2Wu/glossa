"use client";

import type { ComponentProps } from "react";
import { MarkdownContent } from "@/components/markdown/markdown-content";
import {
  ChatMemoryCards,
  ChatPaperCards,
  parseInteractiveSegments,
} from "./chat-interactive-blocks";

type Props = ComponentProps<typeof MarkdownContent>;

/**
 * Chat markdown renderer shared by Glossa Agent and ACP panels.
 * Renders `glossa-papers` and `glossa-memory` fenced blocks as interactive cards.
 */
export function MarkdownText(props: Props) {
  const { text } = props;
  if (!text.includes("```glossa-papers") && !text.includes("```glossa-memory")) {
    return <MarkdownContent {...props} />;
  }
  const segments = parseInteractiveSegments(text);
  return (
    <>
      {segments.map((segment) => {
        if (segment.type === "papers") {
          return <ChatPaperCards key={`papers-${segment.offset}`} raw={segment.raw} />;
        }
        if (segment.type === "memory") {
          return <ChatMemoryCards key={`memory-${segment.offset}`} raw={segment.raw} />;
        }
        return segment.content.trim() ? (
          <MarkdownContent key={`md-${segment.offset}`} {...props} text={segment.content} />
        ) : null;
      })}
    </>
  );
}
