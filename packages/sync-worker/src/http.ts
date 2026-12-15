/** Shared HTTP helpers for the sync worker. */

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export async function readJsonBody<T>(request: Request, maxBytes = 4 * 1024 * 1024): Promise<T> {
  const lenHeader = request.headers.get("Content-Length");
  if (lenHeader && Number.parseInt(lenHeader, 10) > maxBytes) {
    throw new HttpError(413, "PAYLOAD_TOO_LARGE");
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new HttpError(413, "PAYLOAD_TOO_LARGE");
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(400, "INVALID_JSON");
  }
}

/** `decodeURIComponent` that maps malformed escapes to a 400 instead of a 500. */
export function decodePathSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, "INVALID_PATH");
  }
}

export function parseLimit(raw: string | undefined, fallback: number): number {
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** Optional per-user quota: unset or <= 0 means unlimited (default for self-hosted deployments). */
export function parseOptionalLimit(raw: string | undefined): number | null {
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export const DEFAULT_MAX_BLOB_BYTES = 128 * 1024 * 1024; // 128 MiB
export const PROJECT_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
export const HASH_RE = /^[a-f0-9]{64}$/;
