import { CompassIcon } from "@phosphor-icons/react";
import { SkipLink, TopBar } from "../components/chrome";
import { useI18n } from "../i18n";
import { Link } from "../lib/router";

export function NotFoundPage() {
  const { t } = useI18n();
  return (
    <div className="desk">
      <SkipLink />
      <TopBar />
      <main id="main" className="center-stage">
        <section className="paper auth-card motion-rise">
          <span className="auth-icon" aria-hidden="true">
            <CompassIcon size={22} />
          </span>
          <h1>{t("notFoundTitle")}</h1>
          <p className="muted">{t("notFoundDesc")}</p>
          <Link to="/" className="btn btn-primary btn-md">
            {t("backHome")}
          </Link>
        </section>
      </main>
    </div>
  );
}
