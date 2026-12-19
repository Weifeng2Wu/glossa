"use client";

import { useSyncExternalStore } from "react";

/** Whether the quick-capture shortcut also works while Glossa is in the background. */
export type GlobalShortcutStatus = "off" | "active" | "unavailable";

let status: GlobalShortcutStatus = "off";
const listeners = new Set<() => void>();

export function setGlobalShortcutStatus(next: GlobalShortcutStatus) {
  if (next === status) return;
  status = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useGlobalShortcutStatus(): GlobalShortcutStatus {
  return useSyncExternalStore(
    subscribe,
    () => status,
    () => "off",
  );
}
