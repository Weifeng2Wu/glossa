"use client";

import {
  ArrowSquareOutIcon,
  BrainIcon,
  CaretDownIcon,
  CaretRightIcon,
  CheckIcon,
  FilePdfIcon,
  PlusIcon,
} from "@phosphor-icons/react";
import { createContext, type ReactNode, useContext, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { useI18n } from "@/features/i18n";
import type { LibraryItem } from "@/features/library";
import { EMPTY_METADATA, type PaperMetadata } from "@/features/library/lib/bibtex";
import { applyMemoryAction, type MemoryAction, parseMemoryActions } from "../lib/memory";

export type ChatPaperCandidate = {
  id: string;
  metadata: PaperMetadata;
  pdfUrl?: string;
  abstract?: string;
};

export type AgentChatActions = {
  projectPath: string | null;
  libraryItems: readonly LibraryItem[];
  libraryBusy: boolean;
  onAddPapers: (
    papers: readonly { metadata: PaperMetadata; pdfUrl?: string }[],
  ) => Promise<boolean>;
  onOpenMemory?: () => void;
  expanded?: boolean;
  onToggleExpand?: () => void;
  reviewCount?: number;
  onOpenReview?: () => void;
};

const AgentChatActionsContext = createContext<AgentChatActions | null>(null);

export function useAgentChatActions(): AgentChatActions | null {
  return useContext(AgentChatActionsContext);
}

export function AgentChatActionsProvider({
  value,
  children,
}: {
  value: AgentChatActions;
  children: ReactNode;
}) {
  return (
    <AgentChatActionsContext.Provider value={value}>{children}</AgentChatActionsContext.Provider>
  );
}

export type InteractiveSegment =
  | { type: "markdown"; content: string; offset: number }
  | { type: "papers"; raw: string; offset: number }
  | { type: "memory"; raw: string; offset: number };

const BLOCK_RE = /```(glossa-papers|glossa-memory)[ \t]*\r?\n([\s\S]*?)```/g;

/** Splits assistant markdown into prose segments and interactive `glossa-papers` / `glossa-memory` blocks. */
export function parseInteractiveSegments(text: string): InteractiveSegment[] {
  const segments: InteractiveSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(BLOCK_RE)) {
    const start = match.index ?? 0;
    if (start > cursor) {
      segments.push({ type: "markdown", content: text.slice(cursor, start), offset: cursor });
    }
    const kind = match[1] === "glossa-papers" ? "papers" : "memory";
    segments.push({ type: kind, raw: (match[2] ?? "").trim(), offset: start });
    cursor = start + match[0].length;
  }
  if (cursor < text.length) {
    segments.push({ type: "markdown", content: text.slice(cursor), offset: cursor });
  }
  return segments;
}

function cleanStr(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

/** Parses a `glossa-papers` JSON array into library-ready paper candidates. */
export function parseChatPapers(raw: string): ChatPaperCandidate[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.flatMap((entry, index): ChatPaperCandidate[] => {
      if (!entry || typeof entry !== "object") return [];
      const obj = entry as Record<string, unknown>;
      const title = cleanStr(obj.title);
      if (!title) return [];
      const authors = Array.isArray(obj.authors)
        ? obj.authors.map(cleanStr).filter(Boolean)
        : cleanStr(obj.authors)
          ? cleanStr(obj.authors)
              .split(/[;,]/)
              .map((a) => a.trim())
              .filter(Boolean)
          : [];
      const doi = cleanStr(obj.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
      const arxiv = cleanStr(obj.arxiv).replace(/^arxiv:/i, "");
      const year = typeof obj.year === "number" ? String(obj.year) : cleanStr(obj.year).slice(0, 4);
      const venue = cleanStr(obj.venue);
      const url =
        cleanStr(obj.url) ||
        (doi ? `https://doi.org/${doi}` : arxiv ? `https://arxiv.org/abs/${arxiv}` : "");
      const rawPdf = cleanStr(obj.pdfUrl);
      const pdfUrl = rawPdf.startsWith("https://")
        ? rawPdf
        : arxiv
          ? `https://arxiv.org/pdf/${arxiv}.pdf`
          : undefined;
      const abstract = cleanStr(obj.abstract) || undefined;
      return [
        {
          id: `${doi || arxiv || title.toLowerCase()}-${index}`,
          metadata: {
            ...EMPTY_METADATA,
            type: venue ? "inproceedings" : "misc",
            title,
            authors,
            year,
            venue,
            doi,
            arxiv,
            url,
          },
          pdfUrl,
          abstract,
        },
      ];
    });
  } catch {
    return [];
  }
}

function isInLibrary(items: readonly LibraryItem[], metadata: PaperMetadata): boolean {
  const doi = metadata.doi.trim().toLowerCase();
  const arxiv = metadata.arxiv.trim().toLowerCase();
  const title = metadata.title.trim().toLowerCase();
  return items.some(
    (item) =>
      (doi && item.doi.trim().toLowerCase() === doi) ||
      (arxiv && item.arxiv.trim().toLowerCase() === arxiv) ||
      (title && item.title.trim().toLowerCase() === title),
  );
}

/** Interactive selectable paper list rendered inline inside Glossa Agent and ACP chat messages. */
export function ChatPaperCards({ raw }: { raw: string }) {
  const { t } = useI18n();
  const actions = useContext(AgentChatActionsContext);
  const papers = parseChatPapers(raw);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [adding, setAdding] = useState(false);

  if (!papers.length) return null;

  const libraryItems = actions?.libraryItems ?? [];
  const addable = papers.filter((paper) => !isInLibrary(libraryItems, paper.metadata));
  const selectedAddable = addable.filter((paper) => selected.has(paper.id));

  const toggle = (setter: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>, id: string) =>
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () => {
    if (selectedAddable.length === addable.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(addable.map((paper) => paper.id)));
    }
  };

  const addSelected = async () => {
    if (!actions || !selectedAddable.length) return;
    setAdding(true);
    try {
      await actions.onAddPapers(
        selectedAddable.map((paper) => ({ metadata: paper.metadata, pdfUrl: paper.pdfUrl })),
      );
      setSelected(new Set());
    } finally {
      setAdding(false);
    }
  };

  const openExternal = (url: string) => {
    if (!url) return;
    void import("@tauri-apps/plugin-shell").then(({ open }) => open(url));
  };

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-border bg-surface-secondary/40">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <span className="text-xs font-medium text-foreground">
          {t("agent.chatCards.papersTitle", { count: papers.length })}
        </span>
        {actions && addable.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="text-[11px] text-muted hover:text-foreground"
              onClick={toggleAll}
            >
              {selectedAddable.length === addable.length
                ? t("agent.chatCards.deselectAll")
                : t("agent.chatCards.selectAll")}
            </button>
            <button
              type="button"
              disabled={adding || actions.libraryBusy || selectedAddable.length === 0}
              className="btn btn-sm btn-primary flex items-center gap-1 disabled:opacity-50"
              onClick={() => void addSelected()}
            >
              {adding ? (
                <Spinner className="size-3" />
              ) : (
                <PlusIcon aria-hidden="true" className="size-3" />
              )}
              {t("library.discover.addSelected", { count: selectedAddable.length })}
            </button>
          </div>
        )}
      </div>

      <ul className="divide-y divide-border">
        {papers.map((paper) => {
          const existing = isInLibrary(libraryItems, paper.metadata);
          const isOpen = expanded.has(paper.id);
          return (
            <li key={paper.id} className="px-3 py-2">
              <div className="flex items-start gap-2">
                {actions && (
                  <input
                    type="checkbox"
                    disabled={existing || adding || actions.libraryBusy}
                    checked={!existing && selected.has(paper.id)}
                    aria-label={t("library.discover.selectPaper", { title: paper.metadata.title })}
                    onChange={() => toggle(setSelected, paper.id)}
                    className="mt-1 size-3.5 flex-shrink-0 cursor-pointer accent-accent disabled:opacity-30"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-0.5">
                  {paper.abstract ? (
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      className="flex w-full items-start gap-1 text-left"
                      onClick={() => toggle(setExpanded, paper.id)}
                    >
                      {isOpen ? (
                        <CaretDownIcon
                          aria-hidden="true"
                          className="mt-1 size-3 flex-shrink-0 text-muted"
                        />
                      ) : (
                        <CaretRightIcon
                          aria-hidden="true"
                          className="mt-1 size-3 flex-shrink-0 text-muted"
                        />
                      )}
                      <span className="font-reading text-[13px] leading-snug text-foreground">
                        {paper.metadata.title}
                      </span>
                    </button>
                  ) : (
                    <p className="font-reading text-[13px] leading-snug text-foreground">
                      {paper.metadata.title}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                    {paper.metadata.venue && (
                      <span className="rounded bg-background px-1.5 py-px text-foreground">
                        {paper.metadata.venue}
                      </span>
                    )}
                    {paper.metadata.year && <span>{paper.metadata.year}</span>}
                    {paper.metadata.authors.length > 0 && (
                      <span className="truncate">
                        {paper.metadata.authors.slice(0, 3).join("; ")}
                        {paper.metadata.authors.length > 3 ? " …" : ""}
                      </span>
                    )}
                    {paper.pdfUrl && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-accent-hover px-1 py-px text-[10px] font-medium text-accent">
                        <FilePdfIcon aria-hidden="true" className="size-3" />
                        PDF
                      </span>
                    )}
                  </div>
                  {isOpen && paper.abstract && (
                    <p className="mt-1 rounded bg-background/80 px-2.5 py-1.5 text-[11px] leading-relaxed text-muted">
                      {paper.abstract}
                    </p>
                  )}
                </div>
                <div className="flex flex-shrink-0 items-center gap-1">
                  {paper.metadata.url && (
                    <button
                      type="button"
                      aria-label={t("library.openLink")}
                      className="rounded p-1 text-muted hover:bg-background hover:text-foreground"
                      onClick={() => openExternal(paper.metadata.url)}
                    >
                      <ArrowSquareOutIcon aria-hidden="true" className="size-3.5" />
                    </button>
                  )}
                  {existing && (
                    <span className="inline-flex items-center gap-0.5 text-[11px] text-muted">
                      <CheckIcon aria-hidden="true" className="size-3" />
                      {t("library.inLibrary")}
                    </span>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Interactive memory CRUD proposal card rendered inline inside Glossa Agent and ACP chat messages. */
export function ChatMemoryCards({ raw }: { raw: string }) {
  const { t } = useI18n();
  const actions = useContext(AgentChatActionsContext);
  const proposals: MemoryAction[] = parseMemoryActions(raw);
  const [applied, setApplied] = useState(false);

  if (!proposals.length) return null;

  const applyAll = () => {
    for (const proposal of proposals) {
      applyMemoryAction(proposal, actions?.projectPath);
    }
    setApplied(true);
  };

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-border bg-surface-secondary/40">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
          <BrainIcon aria-hidden="true" className="size-3.5 text-accent" />
          {t("agent.memory.proposalTitle")}
        </span>
        {applied ? (
          <span className="inline-flex items-center gap-1 text-[11px] text-success">
            <CheckIcon aria-hidden="true" className="size-3.5" />
            {t("agent.memory.applied")}
          </span>
        ) : (
          <button type="button" className="btn btn-sm btn-primary" onClick={applyAll}>
            {t("agent.memory.apply")}
          </button>
        )}
      </div>
      <ul className="divide-y divide-border">
        {proposals.map((proposal) => {
          const proposalId = "id" in proposal ? proposal.id : undefined;
          const proposalKey = `${proposal.op}-${proposal.scope}-${proposalId ?? proposal.title ?? ""}`;
          return (
            <li key={proposalKey} className="px-3 py-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span
                  className={`rounded px-1.5 py-px font-medium ${
                    proposal.op === "delete"
                      ? "bg-error/10 text-error"
                      : "bg-accent-hover text-accent"
                  }`}
                >
                  {t(`agent.memory.ops.${proposal.op}`)}
                </span>
                <span className="rounded bg-background px-1.5 py-px text-muted">
                  {t(`agent.memory.scopes.${proposal.scope}`)}
                </span>
                {"category" in proposal && proposal.category && (
                  <span className="rounded bg-background px-1.5 py-px text-muted">
                    {t(`agent.memory.categories.${proposal.category}`)}
                  </span>
                )}
                {proposal.title && (
                  <span className="font-medium text-foreground">{proposal.title}</span>
                )}
              </div>
              {"content" in proposal && proposal.content && (
                <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-muted">
                  {proposal.content}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
