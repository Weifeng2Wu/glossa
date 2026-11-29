import {
  ArrowSquareOutIcon,
  BooksIcon,
  CopyIcon,
  FolderSimpleIcon,
  GraphIcon,
  NotebookIcon,
  NotePencilIcon,
  PaperclipIcon,
  PencilSimpleIcon,
  QuotesIcon,
  SquareSplitHorizontalIcon,
  TagIcon,
  TrashIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react";
import type { ContextMenuItem } from "@/components/ui/context-menu";
import { pdfNotesPath } from "@/features/editor/lib/pdf-notes";
import {
  type LibraryItem,
  READING_STATUSES,
  type ReadingStatus,
  referenceLinks,
} from "../lib/library";

type Handlers = {
  t: (key: string, params?: Record<string, string | number>) => string;
  onCite: (item: LibraryItem) => void;
  onOpenBeside: (path: string) => void;
  onStatus: (item: LibraryItem, status: ReadingStatus) => void;
  onLiteratureNote: (item: LibraryItem) => void;
  onEditEntry: (item: LibraryItem) => void;
  /** Actions that need the library panel's dialogs; left out where there are none. */
  onAttach?: (item: LibraryItem) => void;
  onEditTags?: (item: LibraryItem) => void;
  onEditCollections?: (item: LibraryItem) => void;
  onCitationNetwork?: (item: LibraryItem) => void;
  onRemove?: (item: LibraryItem) => void;
  /** Cross-links between the two views of a paper. */
  onRevealFile?: (path: string) => void;
  onShowInLibrary?: (item: LibraryItem) => void;
};

/** The entry when its handler exists, else nothing. */
function when<Handler>(handler: Handler | undefined, entry: (handler: Handler) => ContextMenuItem) {
  return handler ? [entry(handler)] : [];
}

/** Asks for PDFs with the system file dialog; resolves to their absolute paths. */
export async function choosePdfs(multiple: boolean): Promise<string[]> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const selected = await open({ multiple, filters: [{ name: "PDF", extensions: ["pdf"] }] });
  return selected ? [selected].flat() : [];
}

/** Asks for a reference manager export (BibTeX, RIS, CSL JSON, MEDLINE). */
export async function chooseBibliographyExport(): Promise<string | null> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const selected = await open({
    multiple: false,
    filters: [
      { name: "BibTeX, RIS, CSL JSON, MEDLINE", extensions: ["bib", "ris", "json", "nbib", "txt"] },
    ],
  });
  return typeof selected === "string" ? selected : null;
}

/** Everything that can be done with one reference, for its context menu. */
export function libraryMenuItems(item: LibraryItem, handlers: Handlers): ContextMenuItem[] {
  const { t } = handlers;
  const { file } = item;
  const link = referenceLinks(item)[0];
  return [
    {
      label: t("library.cite"),
      icon: <QuotesIcon size={16} />,
      onClick: () => handlers.onCite(item),
    },
    {
      label: t("library.copyKey"),
      icon: <CopyIcon size={16} />,
      onClick: () => void navigator.clipboard.writeText(item.key),
    },
    ...(file
      ? [
          {
            label: t("library.openBeside"),
            icon: <SquareSplitHorizontalIcon size={16} />,
            onClick: () => handlers.onOpenBeside(file),
          },
          {
            label: t("library.openNotes"),
            icon: <NotebookIcon size={16} />,
            onClick: () => handlers.onOpenBeside(pdfNotesPath(file)),
          },
          ...when(handlers.onRevealFile, (reveal) => ({
            label: t("library.revealInTree"),
            icon: <TreeStructureIcon size={16} />,
            onClick: () => reveal(file),
          })),
        ]
      : when(handlers.onAttach, (attach) => ({
          label: t("library.attachPdf"),
          icon: <PaperclipIcon size={16} />,
          onClick: () => attach(item),
        }))),
    ...when(handlers.onShowInLibrary, (show) => ({
      label: t("library.showInLibrary"),
      icon: <BooksIcon size={16} />,
      onClick: () => show(item),
    })),
    ...READING_STATUSES.filter((value) => value !== item.status).map((value, index) => ({
      label: t("library.markAs", { status: t(`library.status.${value}`) }),
      separator: index === 0,
      onClick: () => handlers.onStatus(item, value),
    })),
    ...when(handlers.onEditTags, (edit) => ({
      label: t("library.editTags"),
      icon: <TagIcon size={16} />,
      onClick: () => edit(item),
    })),
    ...when(handlers.onEditCollections, (edit) => ({
      label: t("library.editCollections"),
      icon: <FolderSimpleIcon size={16} />,
      onClick: () => edit(item),
    })),
    {
      label: t("library.literatureNote"),
      icon: <NotePencilIcon size={16} />,
      separator: true,
      onClick: () => handlers.onLiteratureNote(item),
    },
    ...(item.doi || item.arxiv
      ? when(handlers.onCitationNetwork, (open) => ({
          label: t("library.network.open"),
          icon: <GraphIcon size={16} />,
          onClick: () => open(item),
        }))
      : []),
    ...when(link, (target) => ({
      label: t("library.openLink"),
      icon: <ArrowSquareOutIcon size={16} />,
      onClick: () => void import("@tauri-apps/plugin-shell").then(({ open }) => open(target.url)),
    })),
    {
      label: t("library.editBibtex"),
      icon: <PencilSimpleIcon size={16} />,
      onClick: () => handlers.onEditEntry(item),
    },
    ...when(handlers.onRemove, (remove) => ({
      label: t("common.remove"),
      icon: <TrashIcon size={16} />,
      danger: true,
      onClick: () => remove(item),
    })),
  ];
}
