import {
  ArrowRightIcon,
  ArrowSquareOutIcon,
  ArrowsClockwiseIcon,
  BookOpenTextIcon,
  CloudArrowUpIcon,
  EyeIcon,
  EyeSlashIcon,
  GithubLogoIcon,
  GitMergeIcon,
  LockKeyIcon,
} from "@phosphor-icons/react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { Button } from "../components/button";
import { DEPLOY_URL, DOCS_URL, SkipLink, SOURCE_URL, TopBar } from "../components/chrome";
import { type MessageKey, useI18n } from "../i18n";
import { ApiError, api, type Health, type ServerMode } from "../lib/api";
import { errorText } from "../lib/errors";
import { formatBytes } from "../lib/format";
import { Link, useRouter } from "../lib/router";
import { userSession } from "../lib/session";
import { useAsync } from "../lib/use-async";

export const MODE_LABEL: Record<ServerMode, MessageKey> = {
  single: "modeSingle",
  multi: "modeMulti",
  hybrid: "modeHybrid",
  unconfigured: "modeUnconfigured",
};

function ServerStatus({ health, loading }: { health?: Health; loading: boolean }) {
  const { t } = useI18n();
  const state = loading ? "checking" : health?.ok ? "online" : "offline";
  return (
    <p className={`status-pill status-${state}`}>
      <span className="status-dot" aria-hidden="true" />
      {state === "checking"
        ? t("checking")
        : state === "online"
          ? t("online", { version: health?.version ?? "" })
          : t("offline")}
    </p>
  );
}

function SignInCard({ health, loading }: { health?: Health; loading: boolean }) {
  const { t, lang } = useI18n();
  const { navigate } = useRouter();
  const [token, setToken] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tokenId = useId();
  const errorId = useId();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = token.trim();
    if (!value) {
      setError(t("tokenRequired"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.me(value);
      userSession.set(value);
      navigate("/account");
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.status === 401
          ? t("tokenInvalid")
          : errorText(t, failure),
      );
    } finally {
      setBusy(false);
    }
  };

  const unconfigured = health?.mode === "unconfigured";

  return (
    <section className="paper signin" aria-labelledby="signin-title">
      <div className="signin-head">
        <h2 id="signin-title">{t("signInTitle")}</h2>
        <ServerStatus health={health} loading={loading} />
      </div>
      <p className="muted">{t("signInDesc")}</p>

      {unconfigured ? (
        <div className="notice notice-warn">
          <strong>{t("notConfiguredTitle")}</strong>
          <span>{t("notConfiguredDesc")}</span>
        </div>
      ) : (
        <>
          {health?.githubOAuth && (
            <>
              <a
                className="btn btn-primary btn-lg btn-block"
                href="/v1/auth/github/start?next=account"
              >
                <GithubLogoIcon size={18} weight="fill" aria-hidden="true" />
                {t("githubLogin")}
              </a>
              <p className="fine">{t("githubScope")}</p>
              <div className="divider">
                <span>{t("orToken")}</span>
              </div>
            </>
          )}
          <form onSubmit={submit} noValidate>
            <div className="field">
              <label htmlFor={tokenId}>{t("tokenLabel")}</label>
              <div className="input-group">
                <input
                  id={tokenId}
                  className="input mono"
                  type={visible ? "text" : "password"}
                  value={token}
                  placeholder={t("tokenPlaceholder")}
                  autoComplete="current-password"
                  spellCheck={false}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? errorId : undefined}
                  onChange={(event) => {
                    setToken(event.target.value);
                    setError("");
                  }}
                />
                <button
                  type="button"
                  className="input-addon"
                  aria-label={visible ? t("hideToken") : t("showToken")}
                  aria-pressed={visible}
                  onClick={() => setVisible((value) => !value)}
                >
                  {visible ? (
                    <EyeSlashIcon size={16} aria-hidden="true" />
                  ) : (
                    <EyeIcon size={16} aria-hidden="true" />
                  )}
                </button>
              </div>
              {error && (
                <p id={errorId} className="form-error" role="alert">
                  {error}
                </p>
              )}
            </div>
            <Button
              type="submit"
              variant={health?.githubOAuth ? "secondary" : "primary"}
              size="lg"
              className="btn-block"
              busy={busy}
            >
              {t("signIn")}
            </Button>
          </form>
        </>
      )}

      {health && (
        <dl className="facts">
          <div>
            <dt>{t("serverMode")}</dt>
            <dd>{t(MODE_LABEL[health.mode])}</dd>
          </div>
          <div>
            <dt>{t("serverQuota")}</dt>
            <dd>
              {health.limits?.maxUserBytes
                ? formatBytes(health.limits.maxUserBytes, lang)
                : t("unlimited")}
            </dd>
          </div>
        </dl>
      )}
    </section>
  );
}

const FEATURES = [
  {
    icon: <LockKeyIcon size={20} aria-hidden="true" />,
    title: "featureE2eeTitle",
    desc: "featureE2eeDesc",
  },
  {
    icon: <CloudArrowUpIcon size={20} aria-hidden="true" />,
    title: "featureDeltaTitle",
    desc: "featureDeltaDesc",
  },
  {
    icon: <GitMergeIcon size={20} aria-hidden="true" />,
    title: "featureMergeTitle",
    desc: "featureMergeDesc",
  },
] as const;

const STEPS = [
  { title: "step1Title", desc: "step1Desc" },
  { title: "step2Title", desc: "step2Desc" },
  { title: "step3Title", desc: "step3Desc" },
] as const;

export function LandingPage() {
  const { t } = useI18n();
  const { navigate } = useRouter();
  const health = useAsync((signal) => api.health(signal), []);

  // Already signed in: go straight to the account.
  useEffect(() => {
    if (userSession.get()) navigate("/account", { replace: true });
  }, [navigate]);

  return (
    <div className="desk">
      <SkipLink />
      <TopBar>
        <a className="chrome-link" href={SOURCE_URL} target="_blank" rel="noreferrer">
          {t("sourceCode")}
        </a>
        <Link className="chrome-link" to="/admin">
          {t("adminConsole")}
        </Link>
      </TopBar>

      <main id="main" className="landing">
        <section className="hero motion-rise">
          <div className="hero-copy">
            <h1 className="display">
              {t("heroTitle")} <em>{t("heroTitleEm")}</em>
            </h1>
            <p className="lead">{t("heroLead")}</p>
            <ul className="features">
              {FEATURES.map((feature) => (
                <li key={feature.title}>
                  <span className="feature-icon">{feature.icon}</span>
                  <div>
                    <h3>{t(feature.title)}</h3>
                    <p>{t(feature.desc)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <SignInCard health={health.data} loading={health.status === "loading" && !health.data} />
        </section>

        <section className="steps motion-rise" aria-labelledby="steps-title">
          <h2 id="steps-title" className="section-title">
            {t("stepsTitle")}
          </h2>
          <ol>
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <span className="step-num" aria-hidden="true">
                  {index + 1}
                </span>
                <h3>{t(step.title)}</h3>
                <p>{t(step.desc)}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="selfhost paper motion-rise" aria-labelledby="self-title">
          <span className="selfhost-icon" aria-hidden="true">
            <ArrowsClockwiseIcon size={22} />
          </span>
          <div className="selfhost-copy">
            <h2 id="self-title">{t("selfTitle")}</h2>
            <p>{t("selfDesc")}</p>
          </div>
          <div className="selfhost-actions">
            <a
              className="btn btn-primary btn-md"
              href={DEPLOY_URL}
              target="_blank"
              rel="noreferrer"
            >
              {t("selfDeploy")}
              <ArrowSquareOutIcon size={15} aria-hidden="true" />
            </a>
            <a className="btn btn-ghost btn-md" href={DOCS_URL} target="_blank" rel="noreferrer">
              <BookOpenTextIcon size={15} aria-hidden="true" />
              {t("selfDocs")}
            </a>
          </div>
        </section>
      </main>

      <footer className="footer">
        <span>Glossa Sync</span>
        <a href={SOURCE_URL} target="_blank" rel="noreferrer">
          {t("sourceCode")}
          <ArrowRightIcon size={12} aria-hidden="true" />
        </a>
      </footer>
    </div>
  );
}
