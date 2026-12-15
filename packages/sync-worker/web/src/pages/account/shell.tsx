import {
  ArrowClockwiseIcon,
  DevicesIcon,
  FolderSimpleIcon,
  ShieldCheckIcon,
  SignOutIcon,
  SquaresFourIcon,
} from "@phosphor-icons/react";
import { type ReactNode, useCallback, useEffect, useMemo } from "react";
import { IconButton } from "../../components/button";
import { Avatar, SkipLink, TopBar } from "../../components/chrome";
import { ErrorState, Skeleton } from "../../components/states";
import { type MessageKey, useI18n } from "../../i18n";
import { api } from "../../lib/api";
import { isUnauthorized } from "../../lib/errors";
import { Link, useRouter } from "../../lib/router";
import { userSession } from "../../lib/session";
import { useAsync } from "../../lib/use-async";
import { AccountContext } from "./context";
import { DevicesPage } from "./devices";
import { OverviewPage } from "./overview";
import { PrivacyPage } from "./privacy";
import { ProjectsPage } from "./projects";

const NAV: { path: string; label: MessageKey; icon: ReactNode }[] = [
  {
    path: "/account",
    label: "navOverview",
    icon: <SquaresFourIcon size={17} aria-hidden="true" />,
  },
  {
    path: "/account/projects",
    label: "navProjects",
    icon: <FolderSimpleIcon size={17} aria-hidden="true" />,
  },
  {
    path: "/account/devices",
    label: "navDevices",
    icon: <DevicesIcon size={17} aria-hidden="true" />,
  },
  {
    path: "/account/privacy",
    label: "navPrivacy",
    icon: <ShieldCheckIcon size={17} aria-hidden="true" />,
  },
];

function PageFor({ path }: { path: string }) {
  switch (path) {
    case "/account/projects":
      return <ProjectsPage />;
    case "/account/devices":
      return <DevicesPage />;
    case "/account/privacy":
      return <PrivacyPage />;
    default:
      return <OverviewPage />;
  }
}

function LoadingSheet() {
  return (
    <div className="sheet-loading" aria-busy="true">
      <Skeleton width="40%" height={28} />
      <Skeleton width="65%" />
      <div className="stat-grid">
        {["a", "b", "c", "d"].map((key) => (
          <div key={key} className="stat">
            <Skeleton width="50%" />
            <Skeleton width="70%" height={26} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function AccountApp() {
  const { t } = useI18n();
  const { path, navigate } = useRouter();
  const token = userSession.get();
  const overview = useAsync(
    (signal) => {
      if (!token) return Promise.reject(new Error("NO_TOKEN"));
      return api.overview(token, signal);
    },
    [token],
  );

  const signOut = useCallback(() => {
    userSession.set(null);
    navigate("/", { replace: true });
  }, [navigate]);

  // No token, or the server no longer accepts it: back to sign-in.
  useEffect(() => {
    if (!token || (overview.status === "error" && isUnauthorized(overview.error))) signOut();
  }, [token, overview.status, overview.error, signOut]);

  const data = overview.data;
  const value = useMemo(
    () =>
      token && data
        ? {
            token,
            data,
            reload: overview.reload,
            refreshing: overview.status === "loading",
            signOut,
          }
        : null,
    [token, data, overview.reload, overview.status, signOut],
  );

  const known = NAV.some((item) => item.path === path);
  useEffect(() => {
    if (!known) navigate("/account", { replace: true });
  }, [known, navigate]);

  return (
    <div className="desk app">
      <SkipLink />
      <TopBar>
        {data && (
          <div className="user-chip">
            <Avatar name={data.login} src={data.avatarUrl} size={26} />
            <div className="user-chip-text">
              <span className="user-chip-name">
                {data.mode === "multi" ? `@${data.login}` : t("personalServer")}
              </span>
              <span className="user-chip-sub">
                {data.mode === "multi" ? t("githubAccount") : "SYNC_TOKEN"}
              </span>
            </div>
          </div>
        )}
        <IconButton label={t("signOut")} onClick={signOut}>
          <SignOutIcon size={17} aria-hidden="true" />
        </IconButton>
      </TopBar>

      <div className="app-body">
        <nav className="sidenav" aria-label={t("accountPortal")}>
          {NAV.map((item) => (
            <Link
              key={item.path}
              to={item.path}
              className="sidenav-link"
              aria-current={path === item.path ? "page" : undefined}
            >
              {item.icon}
              <span>{t(item.label)}</span>
            </Link>
          ))}
          <div className="sidenav-foot">
            <IconButton
              label={t("refresh")}
              onClick={overview.reload}
              disabled={overview.status === "loading"}
              className={overview.status === "loading" ? "spinning" : undefined}
            >
              <ArrowClockwiseIcon size={16} aria-hidden="true" />
            </IconButton>
          </div>
        </nav>

        <main id="main" className="paper sheet">
          {value ? (
            <AccountContext.Provider value={value}>
              <div key={path} className="motion-rise">
                <PageFor path={path} />
              </div>
            </AccountContext.Provider>
          ) : overview.status === "error" && !isUnauthorized(overview.error) ? (
            <ErrorState error={overview.error} onRetry={overview.reload} />
          ) : (
            <LoadingSheet />
          )}
        </main>
      </div>
    </div>
  );
}
