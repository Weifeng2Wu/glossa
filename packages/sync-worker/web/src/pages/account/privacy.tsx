import { DatabaseIcon, FileIcon, ListBulletsIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { Button } from "../../components/button";
import { useConfirm } from "../../components/dialog";
import { useToast } from "../../components/toast";
import { useI18n } from "../../i18n";
import { api } from "../../lib/api";
import { formatBytes, formatNumber } from "../../lib/format";
import { useAccount } from "./context";
import { PageHead } from "./page-head";

export function PrivacyPage() {
  const { t, lang } = useI18n();
  const { data, token, reload, signOut } = useAccount();
  const confirm = useConfirm();
  const toast = useToast();
  const size = formatBytes(data.quota.usedBytes, lang);
  const confirmWord = data.mode === "multi" ? data.login : "DELETE";

  return (
    <>
      <PageHead title={t("privacyTitle")} desc={t("privacyDesc")} />

      <section className="panel" aria-labelledby="stored-title">
        <div className="panel-head">
          <h2 id="stored-title">{t("storedTitle")}</h2>
        </div>
        <ul className="list">
          <li className="list-row">
            <span className="row-icon" aria-hidden="true">
              <ListBulletsIcon size={18} />
            </span>
            <div className="row-main">
              <span className="row-title">{t("storedProjects")}</span>
              <span className="row-meta">
                {t("storedProjectsDesc", { n: formatNumber(data.projects.length, lang) })}
              </span>
            </div>
          </li>
          <li className="list-row">
            <span className="row-icon" aria-hidden="true">
              <FileIcon size={18} />
            </span>
            <div className="row-main">
              <span className="row-title">{t("storedFiles")}</span>
              <span className="row-meta">{t("storedFilesDesc", { size })}</span>
            </div>
          </li>
          <li className="list-row">
            <span className="row-icon" aria-hidden="true">
              <DatabaseIcon size={18} />
            </span>
            <div className="row-main">
              <span className="row-title">{t("storedSettings")}</span>
              <span className="row-meta">
                {t("storedSettingsDesc", {
                  n: formatNumber(data.kv.total, lang),
                  enc: formatNumber(data.kv.encrypted, lang),
                })}
              </span>
            </div>
          </li>
        </ul>
        <p className="note">
          <ShieldCheckIcon size={16} aria-hidden="true" />
          <span>{t("storedNote")}</span>
        </p>
      </section>

      <section className="panel danger-zone" aria-labelledby="danger-title">
        <div className="panel-head">
          <div>
            <h2 id="danger-title">{t("dangerTitle")}</h2>
            <p className="panel-desc">{t("dangerDesc")}</p>
          </div>
        </div>
        <div className="danger-row">
          <div>
            <h3>{t("wipeTitle")}</h3>
            <p>{t("wipeDesc")}</p>
          </div>
          <Button
            variant="secondary"
            disabled={data.kv.total === 0}
            onClick={() =>
              confirm({
                title: t("wipeConfirmTitle"),
                body: t("wipeConfirmBody", { n: formatNumber(data.kv.total, lang) }),
                confirmLabel: t("wipeAction"),
                danger: true,
                action: async () => {
                  await api.wipeSettings(token);
                  toast.ok(t("wiped"));
                  reload();
                },
              })
            }
          >
            {t("wipeAction")}
          </Button>
        </div>
        <div className="danger-row">
          <div>
            <h3>{t("deleteTitle")}</h3>
            <p>{t("deleteDesc")}</p>
          </div>
          <Button
            variant="danger"
            onClick={() =>
              confirm({
                title: t("deleteConfirmTitle"),
                body: t("deleteConfirmBody", {
                  projects: formatNumber(data.projects.length, lang),
                  size,
                  settings: formatNumber(data.kv.total, lang),
                }),
                confirmLabel: t("deleteAction"),
                danger: true,
                requireText: confirmWord,
                action: async () => {
                  await api.deleteAccount(token);
                  toast.ok(t("deleted"));
                  signOut();
                },
              })
            }
          >
            {t("deleteAction")}
          </Button>
        </div>
      </section>
    </>
  );
}
