import {
  ArrowRightIcon,
  DatabaseIcon,
  DevicesIcon,
  FolderSimpleIcon,
  HardDrivesIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { CopyField } from "../../components/copy-field";
import { Meter } from "../../components/states";
import { useI18n } from "../../i18n";
import { formatAgo, formatBytes, formatNumber, formatPercent } from "../../lib/format";
import { Link } from "../../lib/router";
import { useAccount } from "./context";
import { PageHead } from "./page-head";
import { ProjectRow } from "./project-row";

function Stat({
  icon,
  label,
  value,
  sub,
  children,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  sub?: string;
  children?: ReactNode;
}) {
  return (
    <div className="stat">
      <span className="stat-label">
        {icon}
        {label}
      </span>
      <span className="stat-value">{value}</span>
      {children}
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

export function OverviewPage() {
  const { t, lang } = useI18n();
  const { data } = useAccount();
  const multi = data.mode === "multi";
  const files = data.projects.reduce((sum, project) => sum + project.fileCount, 0);
  const { usedBytes, maxBytes } = data.quota;
  const nearlyFull = Boolean(maxBytes && usedBytes / maxBytes >= 0.9);
  const lastActive = Math.max(
    data.kv.lastUpdatedAt,
    ...data.projects.map((project) => project.updatedAt),
    ...data.tokens.map((token) => token.lastUsedAt),
  );
  const origin = window.location.origin;

  return (
    <>
      <PageHead
        title={multi ? t("greeting", { name: data.login }) : t("greetingOwner")}
        desc={t("overviewDesc")}
      />

      {nearlyFull && (
        <div className="notice notice-warn" role="status">
          <WarningIcon size={16} aria-hidden="true" />
          <span>{t("storageHigh")}</span>
        </div>
      )}

      <div className="stat-grid">
        <Stat
          icon={<HardDrivesIcon size={15} aria-hidden="true" />}
          label={t("statStorage")}
          value={formatBytes(usedBytes, lang)}
          sub={
            maxBytes
              ? t("storageOf", {
                  used: formatBytes(usedBytes, lang),
                  max: formatBytes(maxBytes, lang),
                })
              : t("storageNoLimit", { used: formatBytes(usedBytes, lang) })
          }
        >
          {maxBytes ? <Meter value={usedBytes} max={maxBytes} label={t("statStorage")} /> : null}
        </Stat>
        <Stat
          icon={<FolderSimpleIcon size={15} aria-hidden="true" />}
          label={t("statProjects")}
          value={formatNumber(data.projects.length, lang)}
          sub={t("statFiles", { n: formatNumber(files, lang) })}
        />
        <Stat
          icon={<DevicesIcon size={15} aria-hidden="true" />}
          label={t("statDevices")}
          value={multi ? formatNumber(data.tokens.length, lang) : "1"}
          sub={
            lastActive
              ? t("statLastActivity", { time: formatAgo(lastActive, lang) })
              : multi
                ? t("statNothingYet")
                : t("statDevicesSingle")
          }
        />
        <Stat
          icon={<DatabaseIcon size={15} aria-hidden="true" />}
          label={t("statSettings")}
          value={formatNumber(data.kv.total, lang)}
          sub={
            data.kv.total
              ? t("statEncryptedShare", {
                  pct: formatPercent(data.kv.encrypted, data.kv.total, lang),
                })
              : t("statNothingYet")
          }
        />
      </div>

      <div className="split">
        <section className="panel" aria-labelledby="recent-title">
          <div className="panel-head">
            <h2 id="recent-title">{t("recentProjects")}</h2>
            {data.projects.length > 0 && (
              <Link to="/account/projects" className="text-link">
                {t("viewAll")}
                <ArrowRightIcon size={13} aria-hidden="true" />
              </Link>
            )}
          </div>
          {data.projects.length ? (
            <ul className="list">
              {data.projects.slice(0, 5).map((project) => (
                <ProjectRow key={project.projectId} project={project} />
              ))}
            </ul>
          ) : (
            <p className="panel-empty">{t("noProjectsDesc")}</p>
          )}
        </section>

        <section className="panel" aria-labelledby="connect-title">
          <div className="panel-head">
            <h2 id="connect-title">{t("connectTitle")}</h2>
          </div>
          <ol className="howto">
            <li>{t("connect1")}</li>
            <li>
              {t("connect2")}
              <CopyField value={origin} label={t("connect2")} />
            </li>
            <li>
              {multi ? t("connect3") : t("connect3Single")}
              {multi && (
                <Link to="/account/devices" className="text-link">
                  {t("goToDevices")}
                  <ArrowRightIcon size={13} aria-hidden="true" />
                </Link>
              )}
            </li>
            <li>{t("connect4")}</li>
          </ol>
        </section>
      </div>
    </>
  );
}
