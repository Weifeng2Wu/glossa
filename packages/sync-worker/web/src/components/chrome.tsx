import { DesktopIcon, GlobeSimpleIcon, MoonIcon, SunIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { LANGS, type Lang, useI18n } from "../i18n";
import { Link } from "../lib/router";
import { type ThemePref, useTheme } from "../theme";
import { LogoMark } from "./logo";

export const SOURCE_URL = "https://github.com/Weifeng2Wu/glossa";
export const DOCS_URL = `${SOURCE_URL}/tree/main/packages/sync-worker#readme`;
export const DEPLOY_URL = `https://deploy.workers.cloudflare.com/?url=${SOURCE_URL}/tree/main/packages/sync-worker`;

export function Brand({ badge }: { badge?: string }) {
  const { t } = useI18n();
  return (
    <Link to="/" className="brand">
      <LogoMark />
      <span className="brand-name">{t("appName")}</span>
      {badge && <span className="brand-badge">{badge}</span>}
    </Link>
  );
}

export function LanguageSelect() {
  const { lang, setLang, t } = useI18n();
  return (
    <label className="chrome-select">
      <GlobeSimpleIcon size={16} aria-hidden="true" />
      <span className="sr-only">{t("language")}</span>
      <select value={lang} onChange={(event) => setLang(event.target.value as Lang)}>
        {LANGS.map((item) => (
          <option key={item.id} value={item.id}>
            {item.label}
          </option>
        ))}
      </select>
    </label>
  );
}

const THEMES: {
  id: ThemePref;
  icon: ReactNode;
  key: "themeSystem" | "themeLight" | "themeDark";
}[] = [
  { id: "system", icon: <DesktopIcon size={15} aria-hidden="true" />, key: "themeSystem" },
  { id: "light", icon: <SunIcon size={15} aria-hidden="true" />, key: "themeLight" },
  { id: "dark", icon: <MoonIcon size={15} aria-hidden="true" />, key: "themeDark" },
];

export function ThemeSwitch() {
  const { pref, setPref } = useTheme();
  const { t } = useI18n();
  return (
    <fieldset className="theme-switch">
      <legend className="sr-only">{t("theme")}</legend>
      {THEMES.map((item) => (
        <label
          key={item.id}
          data-tip={t(item.key)}
          className={pref === item.id ? "active" : undefined}
        >
          <input
            type="radio"
            name="theme"
            value={item.id}
            checked={pref === item.id}
            onChange={() => setPref(item.id)}
            aria-label={t(item.key)}
          />
          {item.icon}
        </label>
      ))}
    </fieldset>
  );
}

export function TopBar({ badge, children }: { badge?: string; children?: ReactNode }) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Brand badge={badge} />
        <div className="topbar-actions">
          {children}
          <LanguageSelect />
          <ThemeSwitch />
        </div>
      </div>
    </header>
  );
}

export function SkipLink() {
  const { t } = useI18n();
  return (
    <a className="skip-link" href="#main">
      {t("skipToContent")}
    </a>
  );
}

export function Avatar({
  name,
  src,
  size = 28,
}: {
  name: string;
  src?: string | null;
  size?: number;
}) {
  const safe = src && /^https:\/\/avatars\.githubusercontent\.com\//.test(src) ? src : null;
  return safe ? (
    <img className="avatar" src={safe} alt="" width={size} height={size} />
  ) : (
    <span className="avatar avatar-letter" style={{ width: size, height: size }} aria-hidden="true">
      {(name[0] ?? "?").toUpperCase()}
    </span>
  );
}
