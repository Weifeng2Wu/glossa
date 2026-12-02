"use client";

import { FolderOpenIcon, FolderPlusIcon } from "@phosphor-icons/react";
import { Logo } from "@/components/logo";
import { useI18n } from "@/features/i18n";
import { RecentProjects } from "@/features/workspace/components/recent-projects";
import type { RecentProject } from "@/features/workspace/lib/recent-projects";
import { ActionCard } from "./action-card";

/** Shown while no project is open: open or create one, or pick a recent one. */
export function WelcomePage({
  openKeys,
  recent,
  onOpenFolder,
  onNewProject,
  onSelectRecent,
  onRemoveRecent,
  onClearRecent,
}: {
  openKeys?: string;
  recent: RecentProject[];
  onOpenFolder: () => void;
  onNewProject: () => void;
  onSelectRecent: (path: string) => void;
  onRemoveRecent: (path: string) => void;
  onClearRecent: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex h-full w-full justify-center overflow-y-auto px-8 py-[12vh]">
      <div className="motion-rise w-full max-w-xl">
        <Logo size="large" className="h-10 w-auto" />
        <p className="font-reading mt-4 text-lg leading-relaxed text-muted">
          {t("workbench.welcome")}
        </p>
        <div className="mt-10 grid gap-3 sm:grid-cols-2">
          <ActionCard
            primary
            tour="workspace"
            icon={<FolderOpenIcon className="size-4" aria-hidden="true" />}
            label={t("workbench.project.openFolder")}
            description={t("workbench.welcomeActions.openDesc")}
            keys={openKeys}
            onClick={onOpenFolder}
          />
          <ActionCard
            icon={<FolderPlusIcon className="size-4" aria-hidden="true" />}
            label={t("workbench.project.newProject")}
            description={t("workbench.welcomeActions.newDesc")}
            onClick={onNewProject}
          />
        </div>
        <RecentProjects
          projects={recent}
          onSelect={onSelectRecent}
          onRemove={onRemoveRecent}
          onClearAll={onClearRecent}
        />
      </div>
    </div>
  );
}
