import type { Translate } from "../i18n";
import { ApiError } from "./api";

/** A sentence for the user: what happened and what to do next. */
export function errorText(t: Translate, error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "NETWORK") return t("errorNetwork");
    if (error.status === 401) return t("errorExpired");
    return t("errorGeneric", { code: error.code });
  }
  return t("errorGeneric", { code: error instanceof Error ? error.message : "UNKNOWN" });
}

export const isUnauthorized = (error: unknown) => error instanceof ApiError && error.status === 401;
