"use client";

import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { useEffect, useId, useState } from "react";
import { useI18n } from "@/features/i18n";
import {
  hasZoteroKey,
  saveZoteroKey,
  storedZotero,
  storeZotero,
  type ZoteroConfig,
} from "../lib/zotero";
import { LibraryDialog } from "./library-dialog";

type Props = {
  projectPath: string;
  onSync: (config: ZoteroConfig) => void;
  onClose: () => void;
};

const KEYS_PAGE = "https://www.zotero.org/settings/keys";

/** Connects a Zotero library for one-way pulls into the project bibliography. */
export function ZoteroDialog({ projectPath, onSync, onClose }: Props) {
  const { t } = useI18n();
  const id = useId();
  const stored = storedZotero(projectPath);
  const [userId, setUserId] = useState(stored?.userId ?? "");
  const [collection, setCollection] = useState(stored?.collection ?? "");
  const [apiKey, setApiKey] = useState("");
  const [keySaved, setKeySaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void hasZoteroKey().then(setKeySaved);
  }, []);

  const submit = async () => {
    setError("");
    if (!/^\d+$/.test(userId.trim())) return setError(t("library.zotero.invalidUser"));
    if (collection.trim() && !/^[A-Z0-9]{8}$/i.test(collection.trim()))
      return setError(t("library.zotero.invalidCollection"));
    if (!apiKey.trim() && !keySaved) return setError(t("library.zotero.keyRequired"));
    try {
      if (apiKey.trim()) await saveZoteroKey(apiKey.trim());
      const scopeChanged =
        stored?.userId !== userId.trim() || (stored?.collection ?? "") !== collection.trim();
      const config: ZoteroConfig = {
        userId: userId.trim(),
        collection: collection.trim().toUpperCase(),
        // A different library or collection starts from scratch.
        version: scopeChanged ? 0 : (stored?.version ?? 0),
      };
      storeZotero(projectPath, config);
      onClose();
      onSync(config);
    } catch (caught) {
      setError(String(caught));
    }
  };

  const field = (name: string, label: string, input: React.ReactNode, hint?: string) => (
    <div className="space-y-1">
      <label htmlFor={`${id}-${name}`} className="text-xs font-medium">
        {label}
      </label>
      {input}
      {hint && <p className="text-[11px] leading-relaxed text-muted">{hint}</p>}
    </div>
  );

  return (
    <LibraryDialog
      title={t("library.zotero.title")}
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-sm btn-primary" onClick={() => void submit()}>
          {t("library.zotero.saveAndSync")}
        </button>
      }
    >
      <div className="space-y-4 py-1">
        <p className="text-xs leading-relaxed text-muted">{t("library.zotero.description")}</p>
        <button
          type="button"
          className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
          onClick={() =>
            void import("@tauri-apps/plugin-shell").then(({ open }) => open(KEYS_PAGE))
          }
        >
          {t("library.zotero.getKey")}
          <ArrowSquareOutIcon aria-hidden="true" className="size-3" />
        </button>
        {field(
          "user",
          t("library.zotero.userId"),
          <input
            id={`${id}-user`}
            className="settings-control w-full"
            inputMode="numeric"
            value={userId}
            onChange={(event) => setUserId(event.target.value)}
          />,
          t("library.zotero.userIdHint"),
        )}
        {field(
          "key",
          t("library.zotero.apiKey"),
          <input
            id={`${id}-key`}
            className="settings-control w-full"
            type="password"
            autoComplete="off"
            placeholder={keySaved ? t("library.zotero.keySaved") : ""}
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
          />,
        )}
        {field(
          "collection",
          t("library.zotero.collection"),
          <input
            id={`${id}-collection`}
            className="settings-control w-full font-mono"
            placeholder="ABCD1234"
            value={collection}
            onChange={(event) => setCollection(event.target.value)}
          />,
          t("library.zotero.collectionHint"),
        )}
        {error && <p className="rounded-md bg-error/10 px-3 py-2 text-xs text-error">{error}</p>}
      </div>
    </LibraryDialog>
  );
}
