/** Typed client for the worker's `/v1` API. Every call is same-origin. */

export type ServerMode = "single" | "multi" | "hybrid" | "unconfigured";

export type Health = {
  ok: boolean;
  version: string;
  mode: ServerMode;
  githubOAuth: boolean;
  limits?: { maxUserBytes: number | null; maxBlobBytes: number };
};

export type Project = {
  projectId: string;
  name: string;
  revision: number;
  fileCount: number;
  totalBytes: number;
  encrypted: boolean;
  updatedAt: number;
};

export type DeviceToken = {
  id: string;
  label: string;
  createdAt: number;
  lastUsedAt: number;
  revokedAt: number | null;
  current: boolean;
};

export type AccountOverview = {
  userId: string;
  login: string;
  mode: "single" | "multi";
  avatarUrl: string | null;
  quota: { usedBytes: number; maxBytes: number | null };
  kv: { total: number; encrypted: number; lastUpdatedAt: number };
  projects: Project[];
  tokens: DeviceToken[];
  serverTime: number;
};

export type IssuedToken = { id: string; label: string; token: string; createdAt: number };

export type AdminUser = {
  id: string;
  login: string;
  created_at?: number;
  updated_at: number;
  project_count: number;
  kv_count: number;
  used_bytes: number;
};

export type AdminToken = {
  id: string;
  user_id: string;
  login: string | null;
  label: string;
  created_at: number;
  last_used_at: number;
  revoked_at: number | null;
};

export type AdminOverview = {
  counts: {
    users: number;
    active_tokens: number;
    kv_entries: number;
    kv_encrypted: number;
    projects: number;
    projects_encrypted: number;
    blobs: number;
    total_bytes: number;
  };
  config: {
    mode: ServerMode;
    githubOAuth: boolean;
    maxUserBytes: number | null;
    maxBlobBytes: number;
  };
  users: AdminUser[];
  owner: AdminUser | null;
  tokens: AdminToken[];
  serverTime: number;
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
    this.name = "ApiError";
  }
}

type RequestOptions = {
  token?: string | null;
  method?: "GET" | "POST" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
};

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "NETWORK");
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : `HTTP_${response.status}`;
    throw new ApiError(response.status, code);
  }
  return data as T;
}

export const api = {
  health: (signal?: AbortSignal) => request<Health>("/v1/health", { signal }),
  me: (token: string) =>
    request<{ userId: string; login: string; mode: "single" | "multi" }>("/v1/auth/me", { token }),
  overview: (token: string, signal?: AbortSignal) =>
    request<AccountOverview>("/v1/account/overview", { token, signal }),
  removeProject: (token: string, projectId: string) =>
    request<{ ok: true }>(`/v1/sync/projects/${encodeURIComponent(projectId)}`, {
      token,
      method: "DELETE",
    }),
  createToken: (token: string, label: string) =>
    request<IssuedToken>("/v1/auth/tokens", { token, method: "POST", body: { label } }),
  revokeToken: (token: string, id: string) =>
    request<{ ok: true }>(`/v1/auth/tokens/${encodeURIComponent(id)}`, {
      token,
      method: "DELETE",
    }),
  wipeSettings: (token: string) =>
    request<{ ok: true }>("/v1/account/kv", { token, method: "DELETE" }),
  deleteAccount: (token: string) =>
    request<{ ok: true }>("/v1/account", { token, method: "DELETE" }),
  admin: {
    overview: (token: string, signal?: AbortSignal) =>
      request<AdminOverview>("/v1/admin/overview", { token, signal }),
    revokeToken: (token: string, id: string) =>
      request<{ ok: true }>(`/v1/admin/tokens/${encodeURIComponent(id)}/revoke`, {
        token,
        method: "POST",
      }),
    deleteUser: (token: string, id: string) =>
      request<{ ok: true }>(`/v1/admin/users/${encodeURIComponent(id)}`, {
        token,
        method: "DELETE",
      }),
  },
};
