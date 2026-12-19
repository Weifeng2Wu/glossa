"use client";

import { useSyncExternalStore } from "react";
import { appStorage } from "@/lib/storage/app-storage";

/** Ideas captured while no project was open, kept on this device until moved into one. */
export const APP_INBOX_KEY = "glossa-ideas-inbox-v1";
const CHANGED = "glossa-ideas-inbox-changed";

export type InboxIdea = { id: string; created: string; text: string };

export function parseInbox(raw: string | null): InboxIdea[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is InboxIdea =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as InboxIdea).id === "string" &&
        typeof (item as InboxIdea).created === "string" &&
        typeof (item as InboxIdea).text === "string",
    );
  } catch {
    return [];
  }
}

let cachedRaw: string | null | undefined;
let cached: InboxIdea[] = [];
const EMPTY: InboxIdea[] = [];

function snapshot(): InboxIdea[] {
  try {
    const raw = appStorage.getItem(APP_INBOX_KEY);
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      cached = parseInbox(raw);
    }
  } catch {
    return cached;
  }
  return cached;
}

function subscribe(notify: () => void) {
  window.addEventListener(CHANGED, notify);
  return () => window.removeEventListener(CHANGED, notify);
}

function save(items: InboxIdea[]) {
  if (items.length) appStorage.setItem(APP_INBOX_KEY, JSON.stringify(items));
  else appStorage.removeItem(APP_INBOX_KEY);
  window.dispatchEvent(new Event(CHANGED));
}

export function addToAppInbox(text: string, created: Date) {
  save([...snapshot(), { id: crypto.randomUUID(), created: created.toISOString(), text }]);
}

export function removeFromAppInbox(ids: ReadonlySet<string>) {
  save(snapshot().filter((item) => !ids.has(item.id)));
}

export function useAppInbox(): InboxIdea[] {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}

// The text being typed survives closing the box with Esc, until it is saved.
let draft = "";
export function captureDraft() {
  return draft;
}
export function setCaptureDraft(text: string) {
  draft = text;
}
