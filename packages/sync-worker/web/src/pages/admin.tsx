import {
  ArrowClockwiseIcon,
  CaretDownIcon,
  CaretUpIcon,
  DatabaseIcon,
  FilesIcon,
  FolderSimpleIcon,
  HardDrivesIcon,
  KeyIcon,
  MagnifyingGlassIcon,
  ShieldCheckIcon,
  SignOutIcon,
  TrashIcon,
  UsersIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
} from "react";
import { Button, IconButton } from "../components/button";
import { SkipLink, TopBar } from "../components/chrome";
import { CopyField } from "../components/copy-field";
import { useConfirm } from "../components/dialog";
import { Badge, EmptyState, ErrorState, Skeleton } from "../components/states";
import { useToast } from "../components/toast";
import { type MessageKey, useI18n } from "../i18n";
import { type AdminOverview, type AdminToken, type AdminUser, ApiError, api } from "../lib/api";
import { errorText, isUnauthorized } from "../lib/errors";
import { formatAgo, formatBytes, formatDate, formatNumber, formatPercent } from "../lib/format";
import { Link } from "../lib/router";
import { adminSession } from "../lib/session";
import { useAsync } from "../lib/use-async";
import { MODE_LABEL } from "./landing";

function AdminSignIn({ onSignedIn }: { onSignedIn: (token: string) => void }) {
  const { t } = useI18n();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputId = useId();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = token.trim();
    if (!value) {
      setError(t("adminTokenRequired"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.admin.overview(value);
      adminSession.set(value);
      onSignedIn(value);
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.status === 401
          ? t("adminTokenInvalid")
          : errorText(t, failure),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main id="main" className="center-stage">
      <form className="paper auth-card motion-rise" onSubmit={submit} noValidate>
        <span className="auth-icon" aria-hidden="true">
          <ShieldCheckIcon size={22} />
        </span>
        <h1>{t("adminSignInTitle")}</h1>
        <p className="muted">{t("adminSignInDesc")}</p>
        <div className="field">
          <label htmlFor={inputId}>{t("adminTokenLabel")}</label>
          <input
            id={inputId}
            className="input mono"
            type="password"
            autoComplete="current-password"
            spellCheck={false}
            value={token}
            aria-invalid={Boolean(error)}
            onChange={(event) => {
              setToken(event.target.value);
              setError("");
            }}
          />
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <Button type="submit" variant="primary" size="lg" className="btn-block" busy={busy}>
          {t("signIn")}
        </Button>
      </form>
    </main>
  );
}

function Kpi({
  icon,
  label,
  value,
  sub,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="stat">
      <span className="stat-label">
        {icon}
        {label}
      </span>
      <span className="stat-value">{value}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

type UserSort = "login" | "project_count" | "kv_count" | "used_bytes" | "updated_at";

function SortHeader({
  column,
  label,
  sort,
  onSort,
  numeric = false,
}: {
  column: UserSort;
  label: string;
  sort: { column: UserSort; desc: boolean };
  onSort: (column: UserSort) => void;
  numeric?: boolean;
}) {
  const active = sort.column === column;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"}
      className={numeric ? "num" : undefined}
    >
      <button type="button" className="th-sort" onClick={() => onSort(column)}>
        {label}
        {active &&
          (sort.desc ? (
            <CaretDownIcon size={12} weight="bold" aria-hidden="true" />
          ) : (
            <CaretUpIcon size={12} weight="bold" aria-hidden="true" />
          ))}
      </button>
    </th>
  );
}

function UsersTable({
  data,
  token,
  reload,
}: {
  data: AdminOverview;
  token: string;
  reload: () => void;
}) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ column: UserSort; desc: boolean }>({
    column: "used_bytes",
    desc: true,
  });
  const filterId = useId();

  const rows = useMemo(() => {
    const all: (AdminUser & { owner?: boolean })[] = [
      ...(data.owner ? [{ ...data.owner, owner: true }] : []),
      ...data.users,
    ];
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? all.filter((user) => `${user.login} ${user.id}`.toLowerCase().includes(needle))
      : all;
    const collator = new Intl.Collator(lang);
    return filtered.sort((a, b) => {
      const order =
        sort.column === "login"
          ? collator.compare(a.login, b.login)
          : Number(a[sort.column] ?? 0) - Number(b[sort.column] ?? 0);
      return sort.desc ? -order : order;
    });
  }, [data, query, sort, lang]);

  const onSort = (column: UserSort) =>
    setSort((current) =>
      current.column === column
        ? { column, desc: !current.desc }
        : { column, desc: column !== "login" },
    );

  return (
    <section className="panel" aria-labelledby="users-title">
      <div className="panel-head">
        <div>
          <h2 id="users-title">{t("usersTitle")}</h2>
          <p className="panel-desc">{t("usersDesc")}</p>
        </div>
        <label className="search compact" htmlFor={filterId}>
          <MagnifyingGlassIcon size={14} aria-hidden="true" />
          <span className="sr-only">{t("filterAccounts")}</span>
          <input
            id={filterId}
            type="search"
            className="input"
            placeholder={t("filterAccounts")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      </div>
      {data.users.length === 0 && !data.owner ? (
        <EmptyState icon={<UsersIcon size={22} />} title={t("noAccountsTitle")}>
          {t("noAccountsDesc")}
        </EmptyState>
      ) : rows.length === 0 ? (
        <p className="panel-empty">{t("noFilterMatch")}</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <SortHeader column="login" label={t("colAccount")} sort={sort} onSort={onSort} />
                <SortHeader
                  column="project_count"
                  label={t("colProjects")}
                  sort={sort}
                  onSort={onSort}
                  numeric
                />
                <SortHeader
                  column="kv_count"
                  label={t("colSettings")}
                  sort={sort}
                  onSort={onSort}
                  numeric
                />
                <SortHeader
                  column="used_bytes"
                  label={t("colStorage")}
                  sort={sort}
                  onSort={onSort}
                  numeric
                />
                <SortHeader
                  column="updated_at"
                  label={t("colLastSeen")}
                  sort={sort}
                  onSort={onSort}
                />
                <th scope="col" className="actions">
                  <span className="sr-only">{t("colActions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((user) => (
                <tr key={user.id}>
                  <td>
                    <span className="cell-title">
                      {user.owner ? t("serverOwner") : `@${user.login}`}
                    </span>
                    <span className="cell-sub mono">{user.owner ? "SYNC_TOKEN" : user.id}</span>
                  </td>
                  <td className="num">{formatNumber(user.project_count, lang)}</td>
                  <td className="num">{formatNumber(user.kv_count, lang)}</td>
                  <td className="num">{formatBytes(user.used_bytes, lang)}</td>
                  <td>
                    <span data-tip={formatDate(user.updated_at, lang)}>
                      {formatAgo(user.updated_at, lang)}
                    </span>
                  </td>
                  <td className="actions">
                    {!user.owner && (
                      <IconButton
                        label={t("adminDeleteLabel", { user: `@${user.login}` })}
                        className="row-action danger"
                        onClick={() =>
                          confirm({
                            title: t("adminDeleteTitle", { user: `@${user.login}` }),
                            body: t("adminDeleteBody"),
                            confirmLabel: t("adminDelete"),
                            danger: true,
                            requireText: user.login,
                            action: async () => {
                              await api.admin.deleteUser(token, user.id);
                              toast.ok(t("adminDeleted"));
                              reload();
                            },
                          })
                        }
                      >
                        <TrashIcon size={16} aria-hidden="true" />
                      </IconButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

type TokenFilter = "active" | "revoked" | "all";
const TOKEN_FILTERS: { id: TokenFilter; label: MessageKey }[] = [
  { id: "active", label: "statusActive" },
  { id: "revoked", label: "statusRevoked" },
  { id: "all", label: "statusAll" },
];

function TokensTable({
  data,
  token,
  reload,
}: {
  data: AdminOverview;
  token: string;
  reload: () => void;
}) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const toast = useToast();
  const [filter, setFilter] = useState<TokenFilter>("active");
  const [query, setQuery] = useState("");
  const filterId = useId();

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return data.tokens.filter((item: AdminToken) => {
      if (filter === "active" && item.revoked_at) return false;
      if (filter === "revoked" && !item.revoked_at) return false;
      return needle ? `${item.login ?? ""} ${item.label}`.toLowerCase().includes(needle) : true;
    });
  }, [data.tokens, filter, query]);

  return (
    <section className="panel" aria-labelledby="tokens-title">
      <div className="panel-head">
        <div>
          <h2 id="tokens-title">{t("tokensTitle")}</h2>
          <p className="panel-desc">{t("tokensDesc")}</p>
        </div>
        <div className="panel-tools">
          <fieldset className="segmented">
            <legend className="sr-only">{t("statusFilter")}</legend>
            {TOKEN_FILTERS.map((item) => (
              <label key={item.id} className={filter === item.id ? "active" : undefined}>
                <input
                  type="radio"
                  name="token-filter"
                  value={item.id}
                  checked={filter === item.id}
                  onChange={() => setFilter(item.id)}
                />
                {t(item.label)}
              </label>
            ))}
          </fieldset>
          <label className="search compact" htmlFor={filterId}>
            <MagnifyingGlassIcon size={14} aria-hidden="true" />
            <span className="sr-only">{t("filterTokens")}</span>
            <input
              id={filterId}
              type="search"
              className="input"
              placeholder={t("filterTokens")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </div>
      </div>
      {data.tokens.length === 0 ? (
        <EmptyState icon={<KeyIcon size={22} />} title={t("noTokensIssued")} />
      ) : rows.length === 0 ? (
        <p className="panel-empty">{t("noFilterMatch")}</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{t("colDevice")}</th>
                <th scope="col">{t("colAccount")}</th>
                <th scope="col">{t("colCreated")}</th>
                <th scope="col">{t("colLastUsed")}</th>
                <th scope="col">{t("colStatus")}</th>
                <th scope="col" className="actions">
                  <span className="sr-only">{t("colActions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => (
                <tr key={item.id} className={item.revoked_at ? "dim" : undefined}>
                  <td>
                    <span className="cell-title">{item.label}</span>
                  </td>
                  <td>
                    {item.login ? `@${item.login}` : <span className="mono">{item.user_id}</span>}
                  </td>
                  <td>{formatDate(item.created_at, lang)}</td>
                  <td>
                    <span data-tip={formatDate(item.last_used_at, lang)}>
                      {formatAgo(item.last_used_at, lang)}
                    </span>
                  </td>
                  <td>
                    {item.revoked_at ? (
                      <Badge>{t("statusRevoked")}</Badge>
                    ) : (
                      <Badge tone="ok">{t("statusActive")}</Badge>
                    )}
                  </td>
                  <td className="actions">
                    {!item.revoked_at && (
                      <IconButton
                        label={t("adminRevokeLabel", { label: item.label })}
                        className="row-action danger"
                        onClick={() =>
                          confirm({
                            title: t("adminRevokeTitle"),
                            body: t("adminRevokeBody", {
                              label: item.label,
                              user: item.login ? `@${item.login}` : item.user_id,
                            }),
                            confirmLabel: t("adminRevoke"),
                            danger: true,
                            action: async () => {
                              await api.admin.revokeToken(token, item.id);
                              toast.ok(t("adminRevoked"));
                              reload();
                            },
                          })
                        }
                      >
                        <XCircleIcon size={16} aria-hidden="true" />
                      </IconButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Dashboard({ token, onSignOut }: { token: string; onSignOut: () => void }) {
  const { t, lang } = useI18n();
  const overview = useAsync((signal) => api.admin.overview(token, signal), [token]);
  const data = overview.data;

  const expired = overview.status === "error" && isUnauthorized(overview.error);
  useEffect(() => {
    if (expired) onSignOut();
  }, [expired, onSignOut]);

  const accounts = data ? data.counts.users + (data.owner ? 1 : 0) : 0;
  const callback = `${window.location.origin}/v1/auth/github/callback`;

  return (
    <main id="main" className="admin">
      <header className="page-head">
        <div>
          <h1>{t("adminTitle")}</h1>
          <p>
            {data ? t("adminUpdated", { time: formatDate(data.serverTime, lang) }) : t("loading")}
          </p>
        </div>
        <div className="page-head-actions">
          <Button
            icon={
              <ArrowClockwiseIcon
                size={15}
                aria-hidden="true"
                className={overview.status === "loading" ? "spin" : undefined}
              />
            }
            onClick={overview.reload}
            disabled={overview.status === "loading"}
          >
            {t("refresh")}
          </Button>
        </div>
      </header>

      {overview.status === "error" && !data ? (
        <div className="paper sheet">
          <ErrorState error={overview.error} onRetry={overview.reload} />
        </div>
      ) : !data ? (
        <div className="stat-grid wide">
          {["a", "b", "c", "d", "e", "f"].map((key) => (
            <div key={key} className="stat paper">
              <Skeleton width="50%" />
              <Skeleton width="60%" height={26} />
            </div>
          ))}
        </div>
      ) : (
        <div className="admin-stack motion-rise">
          <section className="config-strip paper" aria-label={t("adminTitle")}>
            <dl className="facts row">
              <div>
                <dt>{t("configMode")}</dt>
                <dd>{t(MODE_LABEL[data.config.mode])}</dd>
              </div>
              <div>
                <dt>{t("configOAuth")}</dt>
                <dd>{data.config.githubOAuth ? t("on") : t("off")}</dd>
              </div>
              <div>
                <dt>{t("configQuota")}</dt>
                <dd>
                  {data.config.maxUserBytes
                    ? formatBytes(data.config.maxUserBytes, lang)
                    : t("unlimited")}
                </dd>
              </div>
              <div>
                <dt>{t("configBlob")}</dt>
                <dd>{formatBytes(data.config.maxBlobBytes, lang)}</dd>
              </div>
            </dl>
            {data.config.githubOAuth && (
              <div className="callback">
                <span className="field-label">{t("callbackUrl")}</span>
                <CopyField value={callback} label={t("callbackUrl")} />
                <span className="fine">{t("callbackHint")}</span>
              </div>
            )}
          </section>

          <div className="stat-grid wide">
            <Kpi
              icon={<UsersIcon size={15} aria-hidden="true" />}
              label={t("kpiAccounts")}
              value={formatNumber(accounts, lang)}
            />
            <Kpi
              icon={<KeyIcon size={15} aria-hidden="true" />}
              label={t("kpiTokens")}
              value={formatNumber(data.counts.active_tokens, lang)}
            />
            <Kpi
              icon={<FolderSimpleIcon size={15} aria-hidden="true" />}
              label={t("kpiProjects")}
              value={formatNumber(data.counts.projects, lang)}
              sub={
                data.counts.projects
                  ? t("kpiEncrypted", {
                      pct: formatPercent(
                        data.counts.projects_encrypted,
                        data.counts.projects,
                        lang,
                      ),
                    })
                  : undefined
              }
            />
            <Kpi
              icon={<DatabaseIcon size={15} aria-hidden="true" />}
              label={t("kpiSettings")}
              value={formatNumber(data.counts.kv_entries, lang)}
              sub={
                data.counts.kv_entries
                  ? t("kpiEncrypted", {
                      pct: formatPercent(data.counts.kv_encrypted, data.counts.kv_entries, lang),
                    })
                  : undefined
              }
            />
            <Kpi
              icon={<FilesIcon size={15} aria-hidden="true" />}
              label={t("kpiFiles")}
              value={formatNumber(data.counts.blobs, lang)}
            />
            <Kpi
              icon={<HardDrivesIcon size={15} aria-hidden="true" />}
              label={t("kpiStorage")}
              value={formatBytes(data.counts.total_bytes, lang)}
              sub={
                accounts
                  ? t("kpiAverage", { size: formatBytes(data.counts.total_bytes / accounts, lang) })
                  : undefined
              }
            />
          </div>

          <p className="note">
            <ShieldCheckIcon size={16} aria-hidden="true" />
            <span>
              <strong>{t("adminPrivacyTitle")}</strong> · {t("adminPrivacyDesc")}
            </span>
          </p>

          <UsersTable data={data} token={token} reload={overview.reload} />
          <TokensTable data={data} token={token} reload={overview.reload} />
        </div>
      )}
    </main>
  );
}

export function AdminPage() {
  const { t } = useI18n();
  const [token, setToken] = useState(() => adminSession.get());
  const signOut = useCallback(() => {
    adminSession.set(null);
    setToken(null);
  }, []);

  return (
    <div className="desk">
      <SkipLink />
      <TopBar badge={t("adminBadge")}>
        <Link className="chrome-link" to="/account">
          {t("accountPortal")}
        </Link>
        {token && (
          <IconButton label={t("signOut")} onClick={signOut}>
            <SignOutIcon size={17} aria-hidden="true" />
          </IconButton>
        )}
      </TopBar>
      {token ? (
        <Dashboard token={token} onSignOut={signOut} />
      ) : (
        <AdminSignIn onSignedIn={setToken} />
      )}
    </div>
  );
}
