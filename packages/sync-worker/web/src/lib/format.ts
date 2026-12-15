import type { Lang } from "../i18n";

const LOCALES: Record<Lang, string> = { en: "en-US", zh: "zh-CN", ko: "ko-KR" };

export function formatBytes(bytes: number, lang: Lang): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${new Intl.NumberFormat(LOCALES[lang], { maximumFractionDigits: digits }).format(value)} ${units[unit]}`;
}

export function formatNumber(value: number, lang: Lang): string {
  return new Intl.NumberFormat(LOCALES[lang]).format(value);
}

export function formatPercent(part: number, whole: number, lang: Lang): string {
  const ratio = whole > 0 ? part / whole : 0;
  return new Intl.NumberFormat(LOCALES[lang], {
    style: "percent",
    maximumFractionDigits: 0,
  }).format(ratio);
}

export function formatDate(ms: number, lang: Lang): string {
  if (!ms) return "—";
  return new Intl.DateTimeFormat(LOCALES[lang], { dateStyle: "medium", timeStyle: "short" }).format(
    ms,
  );
}

const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["second", 60],
  ["minute", 60],
  ["hour", 24],
  ["day", 30],
  ["month", 12],
  ["year", Number.POSITIVE_INFINITY],
];

export function formatAgo(ms: number, lang: Lang, now = Date.now()): string {
  if (!ms) return "—";
  let value = (ms - now) / 1000;
  if (Math.abs(value) < 45) {
    return new Intl.RelativeTimeFormat(LOCALES[lang], { numeric: "auto" }).format(0, "second");
  }
  for (const [unit, size] of STEPS) {
    if (Math.abs(value) < size) {
      return new Intl.RelativeTimeFormat(LOCALES[lang], { numeric: "auto" }).format(
        Math.round(value),
        unit,
      );
    }
    value /= size;
  }
  return formatDate(ms, lang);
}
