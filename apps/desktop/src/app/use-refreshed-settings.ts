import { useEffect } from "react";
import { MEMORY_CHANGED_EVENT } from "@/features/agent";
import { TRANSLATION_PROFILE_STORAGE, TRANSLATION_STORAGE } from "@/features/translation";
import { WRITING_CHECKS_EVENT } from "@/features/writing-checks";
import { onStorageRefreshed } from "@/lib/storage/app-storage";

const EVENTS: readonly (readonly [key: string, event: string])[] = [
  [TRANSLATION_STORAGE, TRANSLATION_STORAGE],
  [TRANSLATION_PROFILE_STORAGE, TRANSLATION_STORAGE],
  ["glossa-agent-memory-global-v1", MEMORY_CHANGED_EVENT],
  ["glossa-agent-memory-project-v1:", MEMORY_CHANGED_EVENT],
  ["glossa-writing-checks-v1", WRITING_CHECKS_EVENT],
  ["glossa-layout-parser-v1", "glossa-layout-parser-v1"],
];

/** Tells features that announce their own edits when Cloud Sync changed their settings. */
export function useRefreshedSettings() {
  useEffect(() => {
    const stops = EVENTS.map(([key, event]) =>
      onStorageRefreshed(key, () => window.dispatchEvent(new Event(event))),
    );
    return () => {
      for (const stop of stops) stop();
    };
  }, []);
}
