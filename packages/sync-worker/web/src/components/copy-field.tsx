import { CheckIcon, CopyIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { useToast } from "./toast";

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Machine text (an address, a token) with a copy button beside it. */
export function CopyField({
  value,
  label,
  secret = false,
}: {
  value: string;
  label: string;
  secret?: boolean;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => setDone(false), 1600);
    return () => window.clearTimeout(timer);
  }, [done]);

  return (
    <div className={secret ? "copy-field secret" : "copy-field"}>
      <code>
        <span className="sr-only">{label}: </span>
        {value}
      </code>
      <button
        type="button"
        className="copy-btn"
        aria-label={done ? t("copied") : `${t("copy")} — ${label}`}
        onClick={async () => {
          if (await copyText(value)) setDone(true);
          else toast.error(t("copyFailed"));
        }}
      >
        {done ? (
          <CheckIcon size={15} weight="bold" aria-hidden="true" />
        ) : (
          <CopyIcon size={15} aria-hidden="true" />
        )}
        <span>{done ? t("copied") : t("copy")}</span>
      </button>
    </div>
  );
}
