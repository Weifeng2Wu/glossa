const encoder = new TextEncoder();

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data = typeof input === "string" ? encoder.encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Constant-time string comparison using SHA-256 digests so secret length and content
 * never leak via timing side channels.
 */
export async function timingSafeEqualString(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const viewA = new Uint8Array(da);
  const viewB = new Uint8Array(db);
  if (typeof crypto.subtle.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(viewA, viewB);
  }
  let diff = 0;
  for (let i = 0; i < viewA.length; i += 1) {
    diff |= (viewA[i] ?? 0) ^ (viewB[i] ?? 0);
  }
  return diff === 0;
}

/** Generates a URL-safe, cryptographically secure sync token (`glossa_<random>`). */
export function generateSyncToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `glossa_${hex}`;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

/** Signs a short-lived OAuth CSRF state payload (`timestamp.nonce.signature`). */
export async function signOAuthState(secret: string, now = Date.now()): Promise<string> {
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const payload = `${now}.${nonce}`;
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  const sigHex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${payload}.${sigHex}`;
}

/** Verifies an OAuth CSRF state parameter (valid for 10 minutes). */
export async function verifyOAuthState(
  secret: string,
  state: string,
  now = Date.now(),
): Promise<boolean> {
  const parts = state.split(".");
  if (parts.length !== 3) return false;
  const [tsRaw, nonce, sigHex] = parts;
  if (!tsRaw || !nonce || !sigHex || !/^[0-9a-f]{64}$/i.test(sigHex)) return false;
  const ts = Number.parseInt(tsRaw, 10);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > 10 * 60 * 1000) return false;
  const key = await importHmacKey(secret);
  const expected = await crypto.subtle.sign("HMAC", key, encoder.encode(`${tsRaw}.${nonce}`));
  const expectedHex = [...new Uint8Array(expected)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return timingSafeEqualString(sigHex.toLowerCase(), expectedHex);
}
