import { DesktopTowerIcon, KeyIcon, PlusIcon, SignOutIcon } from "@phosphor-icons/react";
import { type FormEvent, useId, useState } from "react";
import { Button, IconButton } from "../../components/button";
import { CopyField } from "../../components/copy-field";
import { Dialog, useConfirm } from "../../components/dialog";
import { Badge, EmptyState } from "../../components/states";
import { useToast } from "../../components/toast";
import { useI18n } from "../../i18n";
import { api, type IssuedToken } from "../../lib/api";
import { errorText } from "../../lib/errors";
import { formatAgo, formatDate } from "../../lib/format";
import { userSession } from "../../lib/session";
import { useAccount } from "./context";
import { PageHead } from "./page-head";

function IssuedTokenDialog({
  issued,
  onClose,
}: {
  issued: IssuedToken | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  return (
    <Dialog open={issued !== null} onClose={onClose} labelledBy={titleId}>
      {issued && (
        <div className="dialog-body">
          <div className="dialog-head">
            <span className="dialog-icon ok" aria-hidden="true">
              <KeyIcon size={18} weight="bold" />
            </span>
            <h2 id={titleId}>{t("tokenIssuedTitle", { label: issued.label })}</h2>
          </div>
          <p className="dialog-text">{t("tokenIssuedDesc")}</p>
          <CopyField value={issued.token} label={t("tokenLabel")} secret />
          <div className="dialog-actions">
            <Button variant="primary" onClick={onClose}>
              {t("tokenIssuedDone")}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function DevicesPage() {
  const { t, lang } = useI18n();
  const { data, token, reload, signOut } = useAccount();
  const confirm = useConfirm();
  const toast = useToast();
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [issued, setIssued] = useState<IssuedToken | null>(null);
  const labelId = useId();

  if (data.mode !== "multi") {
    return (
      <>
        <PageHead title={t("devicesTitle")} />
        <EmptyState icon={<KeyIcon size={22} />} title={t("singleTokensTitle")}>
          {t("singleTokensDesc")}
        </EmptyState>
      </>
    );
  }

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api.createToken(token, label.trim() || t("newTokenPlaceholder"));
      setIssued(result);
      setLabel("");
      reload();
    } catch (failure) {
      setError(errorText(t, failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHead title={t("devicesTitle")} desc={t("devicesDesc")} />

      <form className="panel inline-form" onSubmit={create}>
        <div className="field grow">
          <label htmlFor={labelId}>{t("newTokenLabel")}</label>
          <input
            id={labelId}
            className="input"
            value={label}
            maxLength={64}
            placeholder={t("newTokenPlaceholder")}
            onChange={(event) => setLabel(event.target.value)}
          />
        </div>
        <Button
          type="submit"
          variant="primary"
          icon={<PlusIcon size={15} weight="bold" aria-hidden="true" />}
          busy={busy}
        >
          {t("createToken")}
        </Button>
        {error && (
          <p className="form-error full" role="alert">
            {error}
          </p>
        )}
      </form>

      {data.tokens.length ? (
        <ul className="list list-boxed">
          {data.tokens.map((device) => (
            <li key={device.id} className="list-row">
              <span className="row-icon" aria-hidden="true">
                <DesktopTowerIcon size={18} />
              </span>
              <div className="row-main">
                <span className="row-title">
                  {device.label}
                  {device.current && <Badge tone="accent">{t("deviceCurrent")}</Badge>}
                </span>
                <span className="row-meta">
                  <span data-tip={formatDate(device.lastUsedAt, lang)}>
                    {t("deviceLastUsed", { time: formatAgo(device.lastUsedAt, lang) })}
                  </span>
                  <span>{t("deviceCreated", { time: formatDate(device.createdAt, lang) })}</span>
                </span>
              </div>
              <IconButton
                label={t("revokeDevice", { label: device.label })}
                className="row-action danger"
                onClick={() =>
                  confirm({
                    title: t("revokeTitle", { label: device.label }),
                    body: device.current ? t("revokeCurrentBody") : t("revokeBody"),
                    confirmLabel: t("revoke"),
                    danger: true,
                    action: async () => {
                      await api.revokeToken(token, device.id);
                      if (device.current) {
                        userSession.set(null);
                        signOut();
                        return;
                      }
                      toast.ok(t("revoked", { label: device.label }));
                      reload();
                    },
                  })
                }
              >
                <SignOutIcon size={16} aria-hidden="true" />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={<DesktopTowerIcon size={22} />} title={t("noTokensTitle")}>
          {t("noTokensDesc")}
        </EmptyState>
      )}

      <IssuedTokenDialog issued={issued} onClose={() => setIssued(null)} />
    </>
  );
}
