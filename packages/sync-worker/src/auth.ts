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

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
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

export async function handleGithubCallback(request: Request, env: Env): Promise<Response> {
  const caps = authCapabilities(env);
  if (!caps.githubOAuth || !env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
    return Response.json({ error: "GITHUB_OAUTH_DISABLED" }, { status: 404 });
  }
  const url = new URL(request.url);
  const code = url.searchParams.get("code")?.trim() ?? "";
  const state = url.searchParams.get("state")?.trim() ?? "";
  const secret = oauthSecret(env);
  if (!code || !state || !(await verifyOAuthState(secret, state))) {
    return new Response("Invalid or expired OAuth state.", { status: 400 });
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
    return new Response("GitHub token exchange failed.", { status: 502 });
  }
  const tokenJson = (await tokenResponse.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    return new Response("GitHub did not return an access token.", { status: 502 });
  }

  const userResponse = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${tokenJson.access_token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "Glossa-Sync-Worker",
    },
  });
  if (!userResponse.ok) {
    return new Response("Could not load GitHub profile.", { status: 502 });
  }
  const profile = (await userResponse.json()) as {
    id?: number | string;
    login?: string;
    avatar_url?: string;
  };
  if (!profile.id || !profile.login) {
    return new Response("Invalid GitHub profile.", { status: 502 });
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

  const safeTokenJson = JSON.stringify(rawToken);

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Glossa Sync — 登录成功</title>
  <style>
    :root { --bg: #fafaf9; --card: #fff; --border: #e5e5e2; --fg: #18181b; --muted: #71717a; --accent: #c7772a; --surface: #f4f4f2; }
    @media (prefers-color-scheme: dark) {
      :root { --bg: #0f1012; --card: #1b1c21; --border: #2a2c33; --fg: #f4f4f5; --muted: #a1a1aa; --accent: #e09145; --surface: #16171b; }
    }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; background: var(--bg); color: var(--fg); display: flex; min-height: 100vh; align-items: center; justify-content: center; margin: 0; padding: 16px; }
    .card { max-width: 500px; width: 100%; background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 24px; box-shadow: 0 8px 30px rgba(0,0,0,0.06); }
    h1 { font-size: 18px; margin: 0 0 8px; font-weight: 600; }
    p { font-size: 13px; color: var(--muted); line-height: 1.55; margin: 0 0 16px; }
    pre { background: var(--surface); border: 1px solid var(--border); border-radius: 9px; padding: 12px; font-size: 12px; word-break: break-all; white-space: pre-wrap; margin: 0 0 16px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .row { display: flex; gap: 10px; flex-wrap: wrap; }
    button, a.btn { display: inline-flex; align-items: center; justify-content: center; padding: 8px 14px; border-radius: 9px; font-size: 13px; font-weight: 500; cursor: pointer; text-decoration: none; border: 1px solid var(--border); background: var(--card); color: var(--fg); }
    button.primary, a.btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
    button:hover, a.btn:hover { opacity: 0.92; }
  </style>
</head>
<body>
  <div class="card">
    <h1>已登录为 @${escapeHtml(profile.login)}</h1>
    <p>复制下方个人同步密钥粘贴到 Glossa 客户端（<strong>设置 → 同步与备份 → Cloudflare 云同步</strong>）；你也可以直接进入网页版个人同步空间，无需再次粘贴密钥。</p>
    <pre id="token">${escapeHtml(rawToken)}</pre>
    <div class="row">
      <button type="button" class="primary" onclick="navigator.clipboard.writeText(document.getElementById('token').textContent).then(() => this.textContent = '已复制 ✓')">复制密钥到客户端</button>
      <a class="btn" href="/account">进入个人同步空间 →</a>
    </div>
  </div>
  <script>
    localStorage.setItem("glossa_user_token", ${safeTokenJson});
    ${autoRedirectToAccount ? 'location.replace("/account");' : ""}
  </script>
</body>
</html>`;

  const responseHeaders = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  });
  if (autoRedirectToAccount) {
    responseHeaders.set(
      "Set-Cookie",
      "glossa_oauth_next=; Max-Age=0; Path=/v1/auth/github; HttpOnly; SameSite=Lax; Secure",
    );
  }
  return new Response(html, {
    status: 200,
    headers: responseHeaders,
  });
}
