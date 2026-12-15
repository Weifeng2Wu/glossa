import { FolderSimpleIcon, LockSimpleIcon, LockSimpleOpenIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useI18n } from "../../i18n";
import type { Project } from "../../lib/api";
import { formatAgo, formatBytes, formatDate, formatNumber } from "../../lib/format";

export function ProjectRow({ project, action }: { project: Project; action?: ReactNode }) {
  const { t, lang } = useI18n();
  return (
    <li className="list-row project-row">
      <span className="row-icon" aria-hidden="true">
        <FolderSimpleIcon size={18} />
      </span>
      <div className="row-main">
        <span className="row-title reading">{project.name || project.projectId}</span>
        <span className="row-meta">
          <span>{t("projectFiles", { n: formatNumber(project.fileCount, lang) })}</span>
          <span>{formatBytes(project.totalBytes, lang)}</span>
          <time
            dateTime={new Date(project.updatedAt).toISOString()}
            data-tip={formatDate(project.updatedAt, lang)}
          >
            {t("projectSynced", { time: formatAgo(project.updatedAt, lang) })}
          </time>
        </span>
      </div>
      <span
        className={project.encrypted ? "lock lock-on" : "lock"}
        aria-label={project.encrypted ? t("encrypted") : t("notEncrypted")}
        data-tip={project.encrypted ? t("encrypted") : t("notEncrypted")}
        role="img"
      >
        {project.encrypted ? (
          <LockSimpleIcon size={15} weight="fill" aria-hidden="true" />
        ) : (
          <LockSimpleOpenIcon size={15} aria-hidden="true" />
        )}
      </span>
      {action}
    </li>
  );
}
