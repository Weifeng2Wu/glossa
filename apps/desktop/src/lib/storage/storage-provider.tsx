"use client";

import { ArrowClockwiseIcon, CheckIcon, CopyIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import {
  appStorage,
  desktopStorage,
  discardPendingStorage,
  flushAppStorage,
  initializeAppStorage,
  onStorageRefreshed,
} from "./app-storage";

type StorageCopy = {
  initTitle: string;
  initDesc: string;
  saveTitle: string;
  saveDesc: string;
  details: string;
  retry: string;
  retrying: string;
  dismiss: string;
  copy: string;
  copied: string;
};

const COPY: Record<"en" | "zh" | "ko", StorageCopy> = {
  en: {
    initTitle: "Could not open local storage",
    initDesc: "Glossa needs its local database to load your preferences and recent projects.",
    saveTitle: "Could not save settings",
    saveDesc: "Your latest preference change could not be written to local storage.",
    details: "Error details",
    retry: "Retry",
    retrying: "Retrying…",
    dismiss: "Continue anyway",
    copy: "Copy details",
    copied: "Copied",
  },
  zh: {
    initTitle: "无法加载本地存储",
    initDesc: "Glossa 需要访问本地数据库来读取你的偏好设置与最近项目。",
    saveTitle: "无法保存应用设置",
    saveDesc: "刚刚的偏好设置未能写入本地存储，你可以重试或先忽略并继续工作。",
    details: "错误详情",
    retry: "重试",
    retrying: "正在重试…",
    dismiss: "忽略并继续",
    copy: "复制错误",
    copied: "已复制",
  },
  ko: {
    initTitle: "로컬 저장소를 열 수 없습니다",
    initDesc: "Glossa의 환경 설정과 최근 프로젝트를 불러오려면 로컬 데이터베이스가 필요합니다.",
    saveTitle: "설정을 저장할 수 없습니다",
    saveDesc:
      "방금 변경한 설정을 로컬 저장소에 기록하지 못했습니다. 다시 시도하거나 계속 진행할 수 있습니다.",
    details: "오류 상세",
    retry: "다시 시도",
    retrying: "다시 시도 중…",
    dismiss: "무시하고 계속",
    copy: "오류 복사",
    copied: "복사됨",
  },
};

function resolveLocale(): "en" | "zh" | "ko" {
  try {
    const saved = appStorage.getItem("glossa-locale");
    if (saved === "zh" || saved === "ko" || saved === "en") return saved;
  } catch {
    // Storage may not be ready yet; fall back to browser language.
  }
  if (typeof navigator !== "undefined") {
    const lang = (navigator.language || "").toLowerCase();
    if (lang.startsWith("zh")) return "zh";
    if (lang.startsWith("ko")) return "ko";
  }
  return "en";
}

export function StorageThemeSync() {
  const { theme, setTheme } = useTheme();
  const loaded = useRef(false);
  const [themeReady, setThemeReady] = useState(false);
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    const saved = appStorage.getItem("theme");
    if (saved) setTheme(saved);
    setThemeReady(true);
  }, [setTheme]);
  useEffect(() => {
    if (themeReady && theme) appStorage.setItem("theme", theme);
  }, [theme, themeReady]);
  useEffect(
    () =>
      onStorageRefreshed("theme", () => {
        const saved = appStorage.getItem("theme");
        if (saved) setTheme(saved);
      }),
    [setTheme],
  );
  return null;
}

async function savePending() {
  const tasks: Promise<unknown>[] = [];
  window.dispatchEvent(new CustomEvent("glossa-before-close", { detail: tasks }));
  await Promise.all(tasks);
  await flushAppStorage();
}

export function StorageProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    void initializeAppStorage()
      .then(() => {
        if (active) setReady(true);
      })
      .catch((failure: unknown) => {
        if (active) setError(String(failure));
      });
    const report = (event: Event) => setError((event as CustomEvent<string>).detail);
    window.addEventListener("glossa-storage-error", report);
    const flush = () => {
      void flushAppStorage().catch((failure: unknown) => setError(String(failure)));
    };
    window.addEventListener("pagehide", flush);
    let unlisten: (() => void) | undefined;
    if (desktopStorage()) {
      void import("@tauri-apps/api/window")
        .then(({ getCurrentWindow }) =>
          getCurrentWindow().onCloseRequested(async (event) => {
            event.preventDefault();
            try {
              await savePending();
              await getCurrentWindow().destroy();
            } catch (failure) {
              setError(String(failure));
            }
          }),
        )
        .then((dispose) => {
          if (active) unlisten = dispose;
          else dispose();
        })
        .catch((failure: unknown) => {
          if (active) setError(String(failure));
        });
    }
    return () => {
      active = false;
      unlisten?.();
      window.removeEventListener("glossa-storage-error", report);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

  useEffect(() => {
    if (attempt === 0) return;
    setRetrying(true);
    void (ready ? savePending() : initializeAppStorage())
      .then(() => {
        setReady(true);
        setError(null);
      })
      .catch((failure: unknown) => setError(String(failure)))
      .finally(() => setRetrying(false));
  }, [attempt, ready]);

  const copy = COPY[resolveLocale()];

  const copyDetails = () => {
    if (!error) return;
    void navigator.clipboard.writeText(error).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  const dismiss = () => {
    discardPendingStorage();
    setError(null);
  };

  return (
    <>
      {ready && children}
      {!ready && !error && (
        <main
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-surface text-foreground"
          role="status"
        >
          <Spinner className="size-5 text-muted" />
          <p className="text-xs text-muted">Glossa…</p>
        </main>
      )}
      {error && (
        <div
          className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
            ready ? "bg-black/45" : "bg-surface"
          }`}
          role="alertdialog"
          aria-modal="true"
        >
          <div className="motion-pop w-full max-w-md rounded-xl border border-border bg-background p-5 text-foreground shadow-2xl">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex size-8 flex-shrink-0 items-center justify-center rounded-lg bg-error/10 text-error">
                <WarningCircleIcon aria-hidden="true" className="size-4.5" />
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <h2 className="text-sm font-semibold text-foreground">
                  {ready ? copy.saveTitle : copy.initTitle}
                </h2>
                <p className="text-xs leading-relaxed text-muted">
                  {ready ? copy.saveDesc : copy.initDesc}
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-muted-foreground">
                  {copy.details}
                </span>
                <button
                  type="button"
                  onClick={copyDetails}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted transition-colors duration-150 hover:bg-surface-secondary hover:text-foreground"
                >
                  {copied ? (
                    <CheckIcon aria-hidden="true" className="size-3 text-success" />
                  ) : (
                    <CopyIcon aria-hidden="true" className="size-3" />
                  )}
                  {copied ? copy.copied : copy.copy}
                </button>
              </div>
              <pre className="max-h-28 overflow-auto whitespace-pre-wrap break-all rounded-md border border-border bg-surface-secondary px-3 py-2 font-mono text-[11px] leading-relaxed text-muted">
                {error}
              </pre>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              {ready && (
                <button type="button" className="btn btn-sm btn-secondary" onClick={dismiss}>
                  {copy.dismiss}
                </button>
              )}
              <button
                type="button"
                disabled={retrying}
                className="btn btn-sm btn-primary flex items-center gap-1.5 disabled:opacity-60"
                onClick={() => setAttempt((value) => value + 1)}
              >
                {retrying ? (
                  <Spinner className="size-3.5" />
                ) : (
                  <ArrowClockwiseIcon aria-hidden="true" className="size-3.5" />
                )}
                {retrying ? copy.retrying : copy.retry}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
