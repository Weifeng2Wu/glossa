import { ArrowRightIcon, CheckIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { SkipLink, TopBar } from "../components/chrome";
import { CopyField } from "../components/copy-field";
import { type MessageKey, useI18n } from "../i18n";
import { Link, useRouter } from "../lib/router";
import { userSession } from "../lib/session";

type Result =
  | { kind: "desktop"; login: string; token: string }
  | { kind: "account" }
  | { kind: "error"; reason: MessageKey };

const ERRORS: Record<string, MessageKey> = {
  STATE: "authErrState",
  GITHUB: "authErrGithub",
  DISABLED: "authErrDisabled",
};

/**
 * The worker redirects here after GitHub sign-in with the result in the URL fragment, which
 * browsers never send to a server. The fragment is cleared as soon as it has been read.
 */
function readResult(): Result {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const error = params.get("error");
  if (error) return { kind: "error", reason: ERRORS[error] ?? "authErrGithub" };
  const token = params.get("token");
  const login = params.get("login");
  if (!token || !login) return { kind: "error", reason: "authErrMissing" };
  if (params.get("next") === "account") {
    userSession.set(token);
    return { kind: "account" };
  }
  return { kind: "desktop", login, token };
}

export function AuthDonePage() {
  const { t } = useI18n();
  const { navigate } = useRouter();
  const [result] = useState(readResult);

  useEffect(() => {
    window.history.replaceState(null, "", window.location.pathname);
    if (result.kind === "account") navigate("/account", { replace: true });
  }, [result, navigate]);

  return (
    <div className="desk">
      <SkipLink />
      <TopBar />
      <main id="main" className="center-stage">
        <section className="paper auth-card motion-rise" aria-live="polite">
          {result.kind === "account" && <p className="muted">{t("authRedirecting")}</p>}

          {result.kind === "error" && (
            <>
              <span className="auth-icon danger" aria-hidden="true">
                <WarningCircleIcon size={22} />
              </span>
              <h1>{t("authFailedTitle")}</h1>
              <p className="muted">{t(result.reason)}</p>
              <Link to="/" className="btn btn-primary btn-md">
                {t("authRestart")}
              </Link>
            </>
          )}

          {result.kind === "desktop" && (
            <>
              <span className="auth-icon ok" aria-hidden="true">
                <CheckIcon size={22} weight="bold" />
              </span>
              <h1>{t("authSignedIn", { login: result.login })}</h1>
              <p className="muted">{t("authLead")}</p>
              <CopyField value={result.token} label={t("tokenLabel")} secret />
              <ol className="howto compact">
                <li>{t("authStep1")}</li>
                <li>{t("authStep2")}</li>
                <li>{t("authStep3")}</li>
              </ol>
              <CopyField value={window.location.origin} label={t("connect2")} />
              <Link to="/" className="text-link">
                {t("authOpenAccount")}
                <ArrowRightIcon size={13} aria-hidden="true" />
              </Link>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
