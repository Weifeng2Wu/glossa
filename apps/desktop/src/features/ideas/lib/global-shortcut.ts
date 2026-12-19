"use client";

import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useRef } from "react";
import { setGlobalShortcutStatus } from "@/features/settings";

/**
 * Registers `binding` (app notation, e.g. `Mod+Alt+I`) with the system so it opens the
 * capture box from anywhere, and calls `onCapture` when it is pressed. When another program
 * holds the combination, the shortcut still works inside Glossa.
 */
export function useGlobalCaptureShortcut(binding: string, onCapture: () => void) {
  const callback = useRef(onCapture);
  callback.current = onCapture;

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    invoke("quick_capture_set_shortcut", { binding })
      .then(() => active && setGlobalShortcutStatus(binding ? "active" : "off"))
      .catch((error: unknown) => {
        if (!active) return;
        console.warn("Quick capture shortcut not registered:", error);
        setGlobalShortcutStatus("unavailable");
      });
    return () => {
      active = false;
    };
  }, [binding]);

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen("quick-capture", () => callback.current()).then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      }),
    );
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
}
