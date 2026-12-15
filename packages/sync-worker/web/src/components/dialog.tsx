import { WarningIcon } from "@phosphor-icons/react";
import {
  createContext,
  type FormEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useI18n } from "../i18n";
import { errorText } from "../lib/errors";
import { Button } from "./button";

/** A modal built on <dialog>: focus trapping, Escape and the backdrop come from the browser. */
export function Dialog({
  open,
  onClose,
  labelledBy,
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes through the native cancel event; this handles backdrop clicks only.
    <dialog
      ref={ref}
      className={["dialog", className].filter(Boolean).join(" ")}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // A click on the backdrop lands on the <dialog> element itself.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open ? children : null}
    </dialog>
  );
}

type ConfirmOptions = {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** When set, the user must type this text before confirming. */
  requireText?: string;
  action: () => Promise<void>;
};

const ConfirmContext = createContext<((options: ConfirmOptions) => void) | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { t } = useI18n();
  const titleId = useId();
  const inputId = useId();

  const confirm = useCallback((next: ConfirmOptions) => {
    setOptions(next);
    setTyped("");
    setError("");
    setBusy(false);
  }, []);

  const close = () => {
    if (!busy) setOptions(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!options || busy) return;
    if (options.requireText && typed.trim() !== options.requireText) return;
    setBusy(true);
    setError("");
    try {
      await options.action();
      setOptions(null);
    } catch (failure) {
      setError(errorText(t, failure));
    } finally {
      setBusy(false);
    }
  };

  const blocked = Boolean(options?.requireText && typed.trim() !== options.requireText);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Dialog open={options !== null} onClose={close} labelledBy={titleId} className="dialog-sm">
        {options && (
          <form onSubmit={submit} className="dialog-body">
            <div className="dialog-head">
              {options.danger && (
                <span className="dialog-icon danger" aria-hidden="true">
                  <WarningIcon size={18} weight="bold" />
                </span>
              )}
              <h2 id={titleId}>{options.title}</h2>
            </div>
            <div className="dialog-text">{options.body}</div>
            {options.requireText && (
              <div className="field">
                <label htmlFor={inputId}>{t("typeToConfirm", { text: options.requireText })}</label>
                <input
                  id={inputId}
                  className="input mono"
                  value={typed}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => setTyped(event.target.value)}
                />
              </div>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <Button variant="ghost" onClick={close} disabled={busy}>
                {t("cancel")}
              </Button>
              <Button
                type="submit"
                variant={options.danger ? "danger" : "primary"}
                busy={busy}
                disabled={blocked}
              >
                {options.confirmLabel}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const value = useContext(ConfirmContext);
  if (!value) throw new Error("useConfirm outside ConfirmProvider");
  return value;
}
