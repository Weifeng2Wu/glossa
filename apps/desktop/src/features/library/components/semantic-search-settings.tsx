"use client";

import { useEffect, useId, useState } from "react";
import { useI18n } from "@/features/i18n";
import {
  hasEmbeddingKey,
  saveEmbeddingKey,
  storedEmbedding,
  storeEmbedding,
} from "../lib/semantic";

/** Settings for semantic library search: an OpenAI-compatible embeddings endpoint. */
export function SemanticSearchSettings() {
  const { t } = useI18n();
  const id = useId();
  const stored = storedEmbedding();
  const [endpoint, setEndpoint] = useState(stored?.endpoint ?? "");
  const [model, setModel] = useState(stored?.model ?? "");
  const [apiKey, setApiKey] = useState("");
  const [keySaved, setKeySaved] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!stored?.endpoint) return;
    void hasEmbeddingKey(stored.endpoint).then(setKeySaved);
  }, [stored?.endpoint]);

  const save = async () => {
    setStatus(null);
    const url = endpoint.trim().replace(/\/+$/, "");
    if (!url && !model.trim()) {
      storeEmbedding(null);
      return setStatus({ ok: true, text: t("library.semantic.cleared") });
    }
    if (
      !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(url) ||
      !model.trim()
    )
      return setStatus({ ok: false, text: t("library.semantic.invalid") });
    try {
      if (apiKey.trim()) {
        await saveEmbeddingKey(url, apiKey.trim());
        setApiKey("");
        setKeySaved(true);
      }
      storeEmbedding({ endpoint: url, model: model.trim() });
      setEndpoint(url);
      setStatus({ ok: true, text: t("library.semantic.saved") });
    } catch (error) {
      setStatus({ ok: false, text: String(error) });
    }
  };

  const input = (
    name: string,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement>,
  ) => (
    <div className="space-y-1">
      <label htmlFor={`${id}-${name}`} className="text-xs font-medium">
        {label}
      </label>
      <input id={`${id}-${name}`} className="settings-control w-full" {...props} />
    </div>
  );

  return (
    <section
      aria-label={t("library.semantic.title")}
      className="mb-5 rounded-lg border border-border bg-background p-5 shadow-sm"
    >
      <h3 className="text-sm font-semibold">{t("library.semantic.title")}</h3>
      <p className="mb-4 mt-1 text-xs leading-relaxed text-muted">
        {t("library.semantic.description")}
      </p>
      <div className="space-y-3">
        {input("endpoint", t("library.semantic.endpoint"), {
          type: "url",
          placeholder: "https://api.openai.com/v1",
          value: endpoint,
          onChange: (event) => setEndpoint(event.target.value),
        })}
        {input("model", t("library.semantic.model"), {
          placeholder: "text-embedding-3-small",
          value: model,
          onChange: (event) => setModel(event.target.value),
        })}
        {input("key", t("library.semantic.apiKey"), {
          type: "password",
          autoComplete: "off",
          placeholder: keySaved ? t("library.zotero.keySaved") : t("library.semantic.keyOptional"),
          value: apiKey,
          onChange: (event) => setApiKey(event.target.value),
        })}
        <p className="text-[11px] leading-relaxed text-muted">{t("library.semantic.privacy")}</p>
        <div className="flex items-center gap-3">
          <button type="button" className="btn btn-sm btn-primary" onClick={() => void save()}>
            {t("common.save")}
          </button>
          {status && (
            <span role="status" className={`text-xs ${status.ok ? "text-success" : "text-error"}`}>
              {status.text}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
