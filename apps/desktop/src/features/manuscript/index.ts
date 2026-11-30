// Manuscript feature — pre-submission checks, the figure and table inventory, writing progress.

export {
  type FullCheckRequest,
  ManuscriptDialog,
  type ManuscriptTab,
} from "./components/manuscript-dialog";
export { VersionsDialog } from "./components/versions-dialog";
export { checkManuscript } from "./lib/checks";
export {
  MANUSCRIPT_EVENT,
  manuscriptSettings,
  recordWords,
  writtenToday,
} from "./lib/progress";
