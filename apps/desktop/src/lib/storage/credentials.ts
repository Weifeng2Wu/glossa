const CREDENTIALS_CHANGED = "glossa-credentials-changed";

/** Announces that something other than a key field (Cloud Sync) may have changed saved API keys. */
export function announceCredentialsChanged() {
  window.dispatchEvent(new Event(CREDENTIALS_CHANGED));
}

/** Returns the unsubscribe function, so an effect can return it directly. */
export function onCredentialsChanged(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CREDENTIALS_CHANGED, listener);
  return () => window.removeEventListener(CREDENTIALS_CHANGED, listener);
}
