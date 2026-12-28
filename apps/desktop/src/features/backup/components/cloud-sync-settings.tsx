"use client";

import {
  ArrowClockwiseIcon,
  ArrowSquareOutIcon,
  CheckCircleIcon,
  CheckIcon,
  CloudCheckIcon,
  CopyIcon,
  EyeIcon,
  EyeSlashIcon,
  PlugIcon,
} from "@phosphor-icons/react";
import { useEffect, useId, useState } from "react";
import { SettingsSection } from "@/components/ui/settings-section";
import { Spinner } from "@/components/ui/spinner";
import { formatDateTime, type TranslationKey, useI18n } from "@/features/i18n";
import {
  type CloudProjectList,
  type CloudSyncConfig,
  type CloudSyncProgress,
  type CloudSyncServerMode,
  clearSyncPassphrase,
  clearSyncToken,
  DEPLOY_WORKER_URL,
  downloadCloudProject,
  effectiveWorkerUrl,
  listCloudProjects,
  OFFICIAL_SYNC_URL,
  readCloudSyncConfig,
  readSyncCredentialsStatus,
  readSyncPassphrase,
  readSyncToken,
  runCloudSyncNow,
  saveCloudSyncConfig,
  saveSyncPassphrase,
  saveSyncToken,
  testCloudSync,
} from "../lib/cloud-sync";

type Props = {
  projectPath?: string | null;
  /** Where the folder dialog starts; the user still picks the parent folder. */
  projectsRoot?: string | null;
  onOpenProject?: (path: string) => void;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

const SYNC_ERRORS: Record<string, TranslationKey> = {
  SYNC_PASSPHRASE_REQUIRED: "cloudSync.errors.passphraseRequired",
  SYNC_WRONG_PASSPHRASE: "cloudSync.errors.wrongPassphrase",
  SYNC_UNAUTHORIZED: "cloudSync.errors.unauthorized",
  SYNC_QUOTA_EXCEEDED: "cloudSync.errors.quotaExceeded",
  SYNC_NETWORK: "cloudSync.errors.network",
  SYNC_TOO_MANY_FILES: "cloudSync.errors.tooManyFiles",
  SYNC_BUSY: "cloudSync.errors.busy",
  SYNC_BUSY_PROJECT: "cloudSync.errors.busyProject",
  SYNC_FILE_CHANGED: "cloudSync.errors.fileChanged",
  SYNC_CORRUPT_BLOB: "cloudSync.errors.corruptBlob",
  SYNC_FOLDER_EXISTS: "cloudSync.errors.folderExists",
  SYNC_PROJECT_MISSING: "cloudSync.errors.projectMissing",
  SYNC_LOCAL: "cloudSync.errors.local",
};

/** Cloudflare Workers + D1 + R2 sync settings supporting both Self-hosted and Official hosted servers, with optional E2EE. */
export function CloudSyncSettings({ projectPath, projectsRoot, onOpenProject }: Props) {
  const { t, locale } = useI18n();
  const syncErrorText = (error: unknown) => {
    const code = /SYNC_[A-Z_]+/.exec(String(error))?.[0];
    const known = code ? SYNC_ERRORS[code] : undefined;
    return known ? t(known) : t("cloudSync.failed", { error: String(error) });
  };
  const id = useId();
  const [config, setConfig] = useState<CloudSyncConfig>(() => readCloudSyncConfig());
  const [tokenDraft, setTokenDraft] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [passwordDraft, setPasswordDraft] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [revealedPassword, setRevealedPassword] = useState<string | null>(null);
  const [creds, setCreds] = useState({ hasToken: false, hasPassphrase: false });
  const [busy, setBusy] = useState<"test" | "sync" | "list" | "download" | null>(null);
  const [cloud, setCloud] = useState<CloudProjectList | null>(null);
  const [downloadedPath, setDownloadedPath] = useState<string | null>(null);
  const [progress, setProgress] = useState<CloudSyncProgress | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const workerUrl = effectiveWorkerUrl(config);

  useEffect(() => {
    setCloud(null);
    setShowToken(false);
    setRevealedToken(null);
    setShowPassword(false);
    setRevealedPassword(null);
    if (!workerUrl) {
      setCreds({ hasToken: false, hasPassphrase: false });
      return;
    }
    void readSyncCredentialsStatus(workerUrl).then(setCreds);
  }, [workerUrl]);

  const toggleRevealPassword = async () => {
    if (showPassword) {
      setShowPassword(false);
      setRevealedPassword(null);
      return;
    }
    if (!passwordDraft && creds.hasPassphrase && workerUrl) {
      const saved = await readSyncPassphrase(workerUrl);
      setRevealedPassword(saved);
    }
    setShowPassword(true);
  };

  const toggleRevealToken = async () => {
    if (showToken) {
      setShowToken(false);
      setRevealedToken(null);
      return;
    }
    if (!tokenDraft && creds.hasToken && workerUrl) {
      const saved = await readSyncToken(workerUrl);
      setRevealedToken(saved);
    }
    setShowToken(true);
  };

  const handleCopyToken = async () => {
    const value =
      tokenDraft.trim() || revealedToken || (workerUrl ? await readSyncToken(workerUrl) : null);
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
    } catch {}
  };

  const update = (patch: Partial<CloudSyncConfig>) => {
    const next = { ...config, ...patch };
    setConfig(next);
    saveCloudSyncConfig(next);
  };

  const switchMode = (mode: CloudSyncServerMode) => {
    setStatus(null);
    update({
      mode,
      workerUrl:
        mode === "official"
          ? config.workerUrl || OFFICIAL_SYNC_URL
          : config.workerUrl === OFFICIAL_SYNC_URL
            ? ""
            : config.workerUrl,
      ...(mode === "official" ? { syncProject: false } : {}),
    });
  };

  const openExternal = (url: string) => {
    void import("@tauri-apps/plugin-shell").then(({ open }) => open(url));
  };

  const saveCredentials = async () => {
    if (!workerUrl) {
      setStatus({ ok: false, text: t("cloudSync.urlRequired") });
      return;
    }
    setStatus(null);
    try {
      if (tokenDraft.trim()) {
        await saveSyncToken(workerUrl, tokenDraft.trim());
        setTokenDraft("");
      }
      if (passwordDraft) {
        await saveSyncPassphrase(workerUrl, passwordDraft);
        setPasswordDraft("");
        setShowPassword(false);
        setRevealedPassword(null);
      }
      setCreds(await readSyncCredentialsStatus(workerUrl));
      setStatus({ ok: true, text: t("cloudSync.saved") });
    } catch (error) {
      setStatus({ ok: false, text: String(error) });
    }
  };

  const handleTest = async () => {
    if (!workerUrl) {
      setStatus({ ok: false, text: t("cloudSync.urlRequired") });
      return;
    }
    setBusy("test");
    setStatus(null);
    try {
      if (tokenDraft.trim()) {
        await saveSyncToken(workerUrl, tokenDraft.trim());
        setTokenDraft("");
        setCreds(await readSyncCredentialsStatus(workerUrl));
      }
      const res = await testCloudSync(workerUrl);
      const user = res.me?.login ?? res.health?.mode ?? "ok";
      const quota = res.me?.quota
        ? ` (${formatBytes(res.me.quota.usedBytes)} / ${
            res.me.quota.maxBytes ? formatBytes(res.me.quota.maxBytes) : t("cloudSync.unlimited")
          })`
        : "";
      setStatus({
        ok: true,
        text: t("cloudSync.connected", { user: `${user}${quota}` }),
      });
    } catch (error) {
      setStatus({ ok: false, text: syncErrorText(error) });
    } finally {
      setBusy(null);
    }
  };

  const followProgress = async () => {
    const { listen } = await import("@tauri-apps/api/event");
    return listen<CloudSyncProgress>("cloud-sync-progress", (event) => {
      if (event.payload && typeof event.payload.percent === "number") {
        setProgress(event.payload);
      }
    });
  };

  const handleListProjects = async () => {
    setBusy("list");
    setStatus(null);
    try {
      if (tokenDraft.trim()) {
        await saveSyncToken(workerUrl, tokenDraft.trim());
        setTokenDraft("");
        setCreds(await readSyncCredentialsStatus(workerUrl));
      }
      setCloud(await listCloudProjects(workerUrl, projectPath));
    } catch (error) {
      setStatus({ ok: false, text: syncErrorText(error) });
    } finally {
      setBusy(null);
    }
  };

  const handleDownload = async (projectId: string) => {
    setBusy("download");
    setStatus(null);
    setDownloadedPath(null);
    let unlisten: (() => void) | null = null;
    try {
      unlisten = await followProgress();
      const res = await downloadCloudProject(workerUrl, projectId, projectsRoot);
      if (!res?.project?.path) return;
      const parts = [
        t("cloudSync.projects.downloaded", {
          count: res.project.downloaded,
          path: res.project.path,
        }),
      ];
      if (res.project.undecryptable) {
        parts.push(t("cloudSync.skippedSummary", { count: res.project.undecryptable }));
      }
      setDownloadedPath(res.project.path);
      setStatus({ ok: true, text: parts.join(" · ") });
    } catch (error) {
      setStatus({ ok: false, text: syncErrorText(error) });
    } finally {
      unlisten?.();
      setBusy(null);
      setProgress(null);
    }
  };

  const handleSyncNow = async () => {
    if (!workerUrl) {
      setStatus({ ok: false, text: t("cloudSync.urlRequired") });
      return;
    }
    setBusy("sync");
    setProgress({ stage: "settings", current: 0, total: 1, percent: 2 });
    setStatus(null);
    setDownloadedPath(null);
    let unlisten: (() => void) | null = null;
    try {
      unlisten = await followProgress();
      if (tokenDraft.trim()) {
        await saveSyncToken(workerUrl, tokenDraft.trim());
        setTokenDraft("");
      }
      if (passwordDraft) {
        await saveSyncPassphrase(workerUrl, passwordDraft);
        setPasswordDraft("");
        setShowPassword(false);
        setRevealedPassword(null);
      }
      setCreds(await readSyncCredentialsStatus(workerUrl));
      const res = await runCloudSyncNow({
        workerUrl,
        projectPath,
        syncSettings: config.syncSettings,
        syncSecrets: config.syncSecrets,
        syncProject: config.syncProject,
        syncPdfs: config.syncPdfs,
        maxFileSizeMb: config.maxFileSizeMb,
      });
      setProgress({ stage: "done", current: 1, total: 1, percent: 100 });
      update({ lastSyncedAt: Date.now() });
      const parts: string[] = [];
      if (res.settings) {
        parts.push(
          t("cloudSync.settingsSummary", {
            pushed: res.settings.pushed,
            pulled: res.settings.pulled,
          }),
        );
      }
      if (res.secrets) {
        parts.push(
          res.secrets.passwordRequired
            ? t("cloudSync.secretsPasswordSummary")
            : t("cloudSync.secretsSummary", {
                pushed: res.secrets.pushed,
                pulled: res.secrets.pulled,
              }),
        );
      }
      if (res.project) {
        parts.push(
          t("cloudSync.projectSummary", {
            uploaded: res.project.uploaded,
            downloaded: res.project.downloaded,
          }),
        );
        if (res.project.created) parts.push(t("cloudSync.createdSummary"));
        if (res.project.deleted) {
          parts.push(t("cloudSync.deletedSummary", { count: res.project.deleted }));
        }
        if (res.project.conflicts) {
          parts.push(t("cloudSync.conflictsSummary", { count: res.project.conflicts }));
        }
      }
      if (!config.syncProject) parts.push(t("cloudSync.projectOffSummary"));
      const skipped =
        (res.settings?.skipped ?? 0) +
        (res.secrets?.skipped ?? 0) +
        (res.project?.undecryptable ?? 0);
      if (skipped) parts.push(t("cloudSync.skippedSummary", { count: skipped }));
      setStatus({
        ok: true,
        text: parts.length ? parts.join(" · ") : t("cloudSync.synced"),
      });
    } catch (error) {
      setStatus({ ok: false, text: syncErrorText(error) });
    } finally {
      unlisten?.();
      setBusy(null);
      setProgress(null);
    }
  };

  return (
    <SettingsSection title={t("cloudSync.title")} description={t("cloudSync.description")}>
      <div className="space-y-3.5">
        {/* Server mode: Self-hosted vs Official */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <fieldset
            aria-label={t("cloudSync.serverMode")}
            className="flex rounded-md bg-surface-secondary p-0.5"
          >
            {(["self-hosted", "official"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={config.mode === mode}
                className={`rounded px-2.5 py-1 text-xs transition-colors duration-150 ${
                  config.mode === mode
                    ? "bg-background font-medium text-foreground shadow-sm"
                    : "text-muted hover:text-foreground"
                }`}
                onClick={() => switchMode(mode)}
              >
                {t(`cloudSync.modes.${mode}`)}
              </button>
            ))}
          </fieldset>

          <div className="flex items-center gap-3">
            {workerUrl && (
              <button
                type="button"
                className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
                onClick={() => openExternal(`${workerUrl}/account`)}
              >
                {t("cloudSync.openPortal")}
                <ArrowSquareOutIcon aria-hidden="true" className="size-3" />
              </button>
            )}
            {config.mode === "self-hosted" && (
              <button
                type="button"
                className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
                onClick={() => openExternal(DEPLOY_WORKER_URL)}
              >
                {t("cloudSync.deployButton")}
                <ArrowSquareOutIcon aria-hidden="true" className="size-3" />
              </button>
            )}
          </div>
        </div>

        {config.mode === "official" && (
          <p className="text-[11px] leading-relaxed text-muted">
            {t("cloudSync.officialQuotaNote")}
          </p>
        )}

        {/* Worker URL */}
        <div className="space-y-1">
          <label htmlFor={`${id}-url`} className="text-xs font-medium">
            {t("cloudSync.workerUrl")}
          </label>
          <input
            id={`${id}-url`}
            type="url"
            value={config.workerUrl}
            onChange={(event) => update({ workerUrl: event.target.value })}
            placeholder={
              config.mode === "official"
                ? OFFICIAL_SYNC_URL
                : "https://glossa-sync.<your-subdomain>.workers.dev"
            }
            className="settings-control w-full text-xs"
          />
        </div>

        {/* Sync Token + GitHub OAuth sign-in button */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={`${id}-token`} className="text-xs font-medium">
              {t("cloudSync.token")}
            </label>
            {workerUrl && (
              <button
                type="button"
                className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
                onClick={() => openExternal(`${workerUrl}/v1/auth/github/start`)}
              >
                {t("cloudSync.githubSignIn")}
                <ArrowSquareOutIcon aria-hidden="true" className="size-3" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <input
                id={`${id}-token`}
                type={showToken ? "text" : "password"}
                autoComplete="off"
                value={tokenDraft || (showToken && revealedToken ? revealedToken : "")}
                onChange={(event) => {
                  setRevealedToken(null);
                  setTokenDraft(event.target.value);
                }}
                placeholder={
                  creds.hasToken ? t("library.zotero.keySaved") : t("cloudSync.tokenPlaceholder")
                }
                className="settings-control w-full pr-14 text-xs"
              />
              {(tokenDraft.trim() || creds.hasToken) && (
                <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
                  <button
                    type="button"
                    aria-label={t(showToken ? "cloudSync.hideToken" : "cloudSync.showToken")}
                    title={t(showToken ? "cloudSync.hideToken" : "cloudSync.showToken")}
                    className="rounded p-1 text-muted transition-colors hover:bg-accent-hover hover:text-foreground"
                    onClick={() => void toggleRevealToken()}
                  >
                    {showToken ? (
                      <EyeSlashIcon aria-hidden="true" className="size-3.5" />
                    ) : (
                      <EyeIcon aria-hidden="true" className="size-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={t(copiedToken ? "cloudSync.tokenCopied" : "cloudSync.copyToken")}
                    title={t(copiedToken ? "cloudSync.tokenCopied" : "cloudSync.copyToken")}
                    className="rounded p-1 text-muted transition-colors hover:bg-accent-hover hover:text-foreground"
                    onClick={() => void handleCopyToken()}
                  >
                    {copiedToken ? (
                      <CheckIcon aria-hidden="true" className="size-3.5 text-success" />
                    ) : (
                      <CopyIcon aria-hidden="true" className="size-3.5" />
                    )}
                  </button>
                </div>
              )}
            </div>
            {creds.hasToken && (
              <button
                type="button"
                className="btn btn-sm btn-secondary shrink-0"
                onClick={() => {
                  if (!workerUrl) return;
                  void clearSyncToken(workerUrl).then(async () => {
                    setShowToken(false);
                    setRevealedToken(null);
                    setCreds(await readSyncCredentialsStatus(workerUrl));
                    setStatus({ ok: true, text: t("cloudSync.cleared") });
                  });
                }}
              >
                {t("library.discover.apiKeys.clear")}
              </button>
            )}
          </div>
        </div>

        {/* Memorable Sync Password for multi-device E2EE */}
        <div className="space-y-1">
          <label htmlFor={`${id}-sync-password`} className="text-xs font-medium">
            {t("cloudSync.syncPassword")}
          </label>
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <input
                id={`${id}-sync-password`}
                type={showPassword ? "text" : "password"}
                autoComplete="off"
                value={passwordDraft || (showPassword && revealedPassword ? revealedPassword : "")}
                onChange={(event) => {
                  setRevealedPassword(null);
                  setPasswordDraft(event.target.value);
                }}
                placeholder={
                  creds.hasPassphrase
                    ? t("cloudSync.syncPasswordSaved")
                    : t("cloudSync.syncPasswordPlaceholder")
                }
                className="settings-control w-full pr-9 text-xs"
              />
              {(passwordDraft || creds.hasPassphrase) && (
                <button
                  type="button"
                  aria-label={t(
                    showPassword ? "cloudSync.hideSyncPassword" : "cloudSync.showSyncPassword",
                  )}
                  title={t(
                    showPassword ? "cloudSync.hideSyncPassword" : "cloudSync.showSyncPassword",
                  )}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted transition-colors hover:bg-accent-hover hover:text-foreground"
                  onClick={() => void toggleRevealPassword()}
                >
                  {showPassword ? (
                    <EyeSlashIcon aria-hidden="true" className="size-3.5" />
                  ) : (
                    <EyeIcon aria-hidden="true" className="size-3.5" />
                  )}
                </button>
              )}
            </div>
            {creds.hasPassphrase && (
              <button
                type="button"
                className="btn btn-sm btn-secondary shrink-0"
                onClick={() => {
                  if (!workerUrl) return;
                  void clearSyncPassphrase(workerUrl).then(async () => {
                    setShowPassword(false);
                    setRevealedPassword(null);
                    setCreds(await readSyncCredentialsStatus(workerUrl));
                    setStatus({ ok: true, text: t("cloudSync.cleared") });
                  });
                }}
              >
                {t("library.discover.apiKeys.clear")}
              </button>
            )}
          </div>
        </div>

        {/* Independent sync scopes */}
        <div className="space-y-2 pt-0.5 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
              <input
                type="checkbox"
                checked={config.syncSettings}
                onChange={(event) => update({ syncSettings: event.target.checked })}
                className="accent-accent"
              />
              {t("cloudSync.syncSettings")}
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
              <input
                type="checkbox"
                checked={config.syncSecrets}
                onChange={(event) => update({ syncSecrets: event.target.checked })}
                className="accent-accent"
              />
              {t("cloudSync.syncSecrets")}
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
              <input
                type="checkbox"
                checked={config.syncProject}
                onChange={(event) => update({ syncProject: event.target.checked })}
                className="accent-accent"
              />
              {t("cloudSync.syncProject")}
            </label>
          </div>

          {config.syncSecrets &&
            (creds.hasPassphrase || passwordDraft ? (
              <p className="text-[11px] leading-relaxed text-muted">{t("cloudSync.secretsHint")}</p>
            ) : (
              <p className="text-[11px] leading-relaxed text-warning">
                {t("cloudSync.secretsPasswordHint")}
              </p>
            ))}
          {!config.syncProject && (
            <p className="text-[11px] leading-relaxed text-warning">
              {t("cloudSync.projectOffHint")}
            </p>
          )}
          {config.syncProject && !projectPath && (
            <p className="text-[11px] leading-relaxed text-muted">{t("cloudSync.noProjectHint")}</p>
          )}

          {config.syncProject && (
            <div className="space-y-1.5 rounded-md border border-border bg-surface-secondary/50 px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
                  <input
                    type="checkbox"
                    checked={config.syncPdfs}
                    onChange={(event) => update({ syncPdfs: event.target.checked })}
                    className="accent-accent"
                  />
                  {t("cloudSync.syncPdfs")}
                </label>
                <div className="flex items-center gap-1.5">
                  <label htmlFor={`${id}-max-file`} className="text-[11px] text-muted">
                    {t("cloudSync.maxFileSize")}
                  </label>
                  <select
                    id={`${id}-max-file`}
                    value={String(config.maxFileSizeMb)}
                    onChange={(event) =>
                      update({ maxFileSizeMb: Number.parseInt(event.target.value, 10) || 0 })
                    }
                    className="settings-control h-7 py-0 pl-2 pr-6 text-[11px]"
                  >
                    <option value="10">10 MB</option>
                    <option value="25">25 MB</option>
                    <option value="50">50 MB</option>
                    <option value="100">100 MB</option>
                    <option value="0">{t("cloudSync.unlimited")}</option>
                  </select>
                </div>
              </div>
              <p className="text-[11px] text-muted">{t("cloudSync.maxFileSizeHint")}</p>
            </div>
          )}
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {(tokenDraft.trim() || passwordDraft) && (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => void saveCredentials()}
            >
              {t("common.save")}
            </button>
          )}
          <button
            type="button"
            disabled={busy !== null || !workerUrl}
            className="btn btn-sm btn-secondary flex items-center gap-1.5 disabled:opacity-50"
            onClick={() => void handleTest()}
          >
            {busy === "test" ? (
              <Spinner className="size-3.5" />
            ) : (
              <PlugIcon aria-hidden="true" className="size-3.5" />
            )}
            {t("cloudSync.test")}
          </button>
          <button
            type="button"
            disabled={
              busy !== null ||
              !workerUrl ||
              (!config.syncSettings && !config.syncSecrets && !config.syncProject)
            }
            className="btn btn-sm btn-primary flex items-center gap-1.5 disabled:opacity-50"
            onClick={() => void handleSyncNow()}
          >
            {busy === "sync" ? (
              <Spinner className="size-3.5" />
            ) : (
              <ArrowClockwiseIcon aria-hidden="true" className="size-3.5" />
            )}
            {t("cloudSync.syncNow")}
          </button>
          {config.lastSyncedAt && (
            <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted-foreground">
              <CloudCheckIcon aria-hidden="true" className="size-3.5" />
              {new Date(config.lastSyncedAt).toLocaleTimeString()}
            </span>
          )}
        </div>

        {(busy === "sync" || busy === "download") && progress && (
          <div
            className="space-y-1.5 pt-1"
            role="progressbar"
            aria-valuenow={progress.percent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span>
                {t(`cloudSync.progress.${progress.stage}`)}
                {(progress.stage === "prepare" ||
                  progress.stage === "upload" ||
                  progress.stage === "download") &&
                  progress.total > 0 &&
                  ` (${progress.current} / ${progress.total})`}
              </span>
              <span className="tabular-nums font-medium text-foreground">{progress.percent}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
              <div
                className="h-full rounded-full bg-accent transition-all duration-200"
                style={{ width: `${Math.max(4, Math.min(100, progress.percent))}%` }}
              />
            </div>
          </div>
        )}

        {status && (
          <p
            role="status"
            className={`flex items-center gap-1.5 text-xs ${
              status.ok ? "text-success" : "text-error"
            }`}
          >
            {status.ok && <CheckCircleIcon aria-hidden="true" className="size-3.5 shrink-0" />}
            <span className="min-w-0 break-words">{status.text}</span>
          </p>
        )}
        {downloadedPath && onOpenProject && (
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => onOpenProject(downloadedPath)}
          >
            {t("cloudSync.projects.open")}
          </button>
        )}

        {/* Projects stored in the account, for downloading to this device */}
        <div className="space-y-2 border-t border-border pt-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-xs font-medium">{t("cloudSync.projects.title")}</h3>
              <p className="text-[11px] leading-relaxed text-muted">
                {t("cloudSync.projects.hint")}
              </p>
            </div>
            <button
              type="button"
              disabled={busy !== null || !workerUrl}
              className="btn btn-sm btn-secondary flex shrink-0 items-center gap-1.5 disabled:opacity-50"
              onClick={() => void handleListProjects()}
            >
              {busy === "list" && <Spinner className="size-3.5" />}
              {t(cloud ? "cloudSync.projects.refresh" : "cloudSync.projects.show")}
            </button>
          </div>
          {cloud?.projects.length === 0 && (
            <p className="text-xs text-muted">{t("cloudSync.projects.empty")}</p>
          )}
          {cloud && cloud.projects.length > 0 && (
            <ul className="max-h-72 divide-y divide-border overflow-y-auto">
              {cloud.projects.map((item) => (
                <li key={item.projectId} className="flex min-h-12 items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium">{item.name}</p>
                    <p className="text-[11px] text-muted">
                      {t("cloudSync.projects.details", {
                        count: item.fileCount,
                        size: formatBytes(item.totalBytes),
                        date: formatDateTime(item.updatedAt, locale),
                      })}
                    </p>
                  </div>
                  {item.projectId === cloud.currentProjectId ? (
                    <span className="badge shrink-0">{t("cloudBackup.currentProject")}</span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy !== null}
                      aria-label={t("cloudSync.projects.downloadNamed", { name: item.name })}
                      className="btn btn-sm shrink-0 disabled:opacity-50"
                      onClick={() => void handleDownload(item.projectId)}
                    >
                      {t("cloudSync.projects.download")}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </SettingsSection>
  );
}
