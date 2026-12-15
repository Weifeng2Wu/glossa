import {
  generateSyncToken,
  sha256Hex,
  signOAuthState,
  timingSafeEqualString,
  verifyOAuthState,
} from "./crypto.ts";
import type { AuthIdentity, Env } from "./types.ts";

export function authCapabilities(env: Env) {
  const configured = (env.AUTH_MODE ?? "auto").toLowerCase();
  const hasSingleSecret = Boolean(env.SYNC_TOKEN?.trim());
  const hasGithub = Boolean(env.GITHUB_CLIENT_ID?.trim() && env.GITHUB_CLIENT_SECRET?.trim());
  const singleEnabled = configured === "single" || (configured === "auto" && hasSingleSecret);
  const multiEnabled = configured === "multi" || (configured === "auto" && hasGithub);
  return {
    singleEnabled,
    multiEnabled,
    githubOAuth: multiEnabled && hasGithub,
    mode:
      singleEnabled && multiEnabled
        ? "hybrid"
        : multiEnabled
          ? "multi"
          : singleEnabled
            ? "single"
            : "unconfigured",
  };
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

export async function authenticateRequest(
  request: Request,
  env: Env,
  ctx?: ExecutionContext,
): Promise<AuthIdentity | null> {
  const token = bearerToken(request);
  if (!token) return null;
  const caps = authCapabilities(env);

  // Mode A: Single-user self-hosted token (constant-time comparison).
  if (caps.singleEnabled && env.SYNC_TOKEN?.trim()) {
    if (await timingSafeEqualString(token, env.SYNC_TOKEN.trim())) {
      return { userId: "owner", login: "owner", mode: "single" };
    }
  }

  // Mode B: Multi-user D1 hashed personal sync tokens.
  if (caps.multiEnabled) {
    const tokenHash = await sha256Hex(token);
    const row = await env.DB.prepare(
      `SELECT t.id AS token_id, t.user_id, u.login
       FROM sync_tokens t
       JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = ? AND t.revoked_at IS NULL
       LIMIT 1`,
    )
      .bind(tokenHash)
      .first<{ token_id: string; user_id: string; login: string }>();
    if (row) {
      const touch = env.DB.prepare("UPDATE sync_tokens SET last_used_at = ? WHERE id = ?")
        .bind(Date.now(), row.token_id)
        .run();
      if (ctx) ctx.waitUntil(touch);
      else await touch;
      return {
        userId: row.user_id,
        login: row.login,
        mode: "multi",
        tokenId: row.token_id,
      };
    }
  }

  return null;
}

function oauthSecret(env: Env): string {
  return env.SESSION_SECRET?.trim() || env.GITHUB_CLIENT_SECRET?.trim() || "";
}

export async function handleGithubStart(request: Request, env: Env): Promise<Response> {
  const caps = authCapabilities(env);
  if (!caps.githubOAuth || !env.GITHUB_CLIENT_ID) {
    return Response.json({ error: "GITHUB_OAUTH_DISABLED" }, { status: 404 });
  }
  const secret = oauthSecret(env);
  if (!secret) {
    return Response.json({ error: "OAUTH_MISCONFIGURED" }, { status: 500 });
  }
  const state = await signOAuthState(secret);
  const reqUrl = new URL(request.url);
  const origin = reqUrl.origin;
  const next = reqUrl.searchParams.get("next") === "account" ? "account" : "";
  const redirectUri = `${origin}/v1/auth/github/callback`;
  const githubUrl = new URL("https://github.com/login/oauth/authorize");
  githubUrl.searchParams.set("client_id", env.GITHUB_CLIENT_ID.trim());
  githubUrl.searchParams.set("redirect_uri", redirectUri);
  githubUrl.searchParams.set("scope", "read:user");
  githubUrl.searchParams.set("state", state);
  const headers = new Headers({ Location: githubUrl.toString(), "Cache-Control": "no-store" });
  if (next) {
    headers.set(
      "Set-Cookie",
      `glossa_oauth_next=${next}; Max-Age=600; Path=/v1/auth/github; HttpOnly; SameSite=Lax; Secure`,
    );
  }
  return new Response(null, { status: 302, headers });
}

const CLEAR_NEXT_COOKIE =
  "glossa_oauth_next=; Max-Age=0; Path=/v1/auth/github; HttpOnly; SameSite=Lax; Secure";

/**
 * Sends the browser to the portal's `/auth/done` page with the outcome in the URL fragment.
 * Browsers never send a fragment to a server, so the token stays out of logs and referrers.
 */
function authResultRedirect(request: Request, result: Record<string, string>): Response {
  const target = new URL("/auth/done", request.url);
  target.hash = new URLSearchParams(result).toString();
  return new Response(null, {
    status: 302,
    headers: {
      Location: target.toString(),
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Set-Cookie": CLEAR_NEXT_COOKIE,
    },
  });
}

export async function handleGithubCallback(request: Request, env: Env): Promise<Response> {
  const caps = authCapabilities(env);
  if (!caps.githubOAuth || !env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
    return authResultRedirect(request, { error: "DISABLED" });
  }
  const url = new URL(request.url);
  const code = url.searchParams.get("code")?.trim() ?? "";
  const state = url.searchParams.get("state")?.trim() ?? "";
  const secret = oauthSecret(env);
  if (!code || !state || !(await verifyOAuthState(secret, state))) {
    return authResultRedirect(request, { error: "STATE" });
  }

  const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": "Glossa-Sync-Worker",
    },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID.trim(),
      client_secret: env.GITHUB_CLIENT_SECRET.trim(),
      code,
    }),
  });
  if (!tokenResponse.ok) {
    return authResultRedirect(request, { error: "GITHUB" });
  }
  const tokenJson = (await tokenResponse.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    return authResultRedirect(request, { error: "GITHUB" });
  }

  const userResponse = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${tokenJson.access_token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "Glossa-Sync-Worker",
    },
  });
  if (!userResponse.ok) {
    return authResultRedirect(request, { error: "GITHUB" });
  }
  const profile = (await userResponse.json()) as {
    id?: number | string;
    login?: string;
    avatar_url?: string;
  };
  if (!profile.id || !profile.login) {
    return authResultRedirect(request, { error: "GITHUB" });
  }

  const now = Date.now();
  const githubId = String(profile.id);
  const existing = await env.DB.prepare("SELECT id FROM users WHERE github_id = ? LIMIT 1")
    .bind(githubId)
    .first<{ id: string }>();
  const userId = existing?.id ?? `usr_${crypto.randomUUID().replace(/-/g, "")}`;

  if (existing) {
    await env.DB.prepare("UPDATE users SET login = ?, avatar_url = ?, updated_at = ? WHERE id = ?")
      .bind(profile.login, profile.avatar_url ?? "", now, userId)
      .run();
  } else {
    await env.DB.prepare(
      "INSERT INTO users (id, github_id, login, avatar_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(userId, githubId, profile.login, profile.avatar_url ?? "", now, now)
      .run();
  }

  const cookieHeader = request.headers.get("Cookie") ?? "";
  const autoRedirectToAccount = /(?:^|;\s*)glossa_oauth_next=account(?:;|$)/.test(cookieHeader);

  const rawToken = generateSyncToken();
  const tokenHash = await sha256Hex(rawToken);
  const tokenId = `tok_${crypto.randomUUID().replace(/-/g, "")}`;
  const tokenLabel = autoRedirectToAccount ? "Web Portal" : `Glossa Desktop (${profile.login})`;

  // Avoid accumulating stale Web Portal tokens on repeated browser logins.
  if (autoRedirectToAccount) {
    await env.DB.prepare("DELETE FROM sync_tokens WHERE user_id = ? AND label = 'Web Portal'")
      .bind(userId)
      .run();
  }

  await env.DB.prepare(
    "INSERT INTO sync_tokens (id, user_id, token_hash, label, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(tokenId, userId, tokenHash, tokenLabel, now, now)
    .run();

  return authResultRedirect(request, {
    login: profile.login,
    token: rawToken,
    next: autoRedirectToAccount ? "account" : "desktop",
  });
}
