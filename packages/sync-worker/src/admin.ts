import { authCapabilities } from "./auth.ts";
import { timingSafeEqualString } from "./crypto.ts";
import type { Env } from "./types.ts";

const DEFAULT_MAX_BLOB_BYTES = 128 * 1024 * 1024;

function parseLimit(raw: string | undefined, fallback: number): number {
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseOptionalLimit(raw: string | undefined): number | null {
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export async function authenticateAdmin(request: Request, env: Env): Promise<boolean> {
  const secret = env.ADMIN_TOKEN?.trim() || env.SYNC_TOKEN?.trim() || "";
  if (!secret) return false;
  const header = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  if (!token) return false;
  return timingSafeEqualString(token, secret);
}

/**
 * Privacy-by-design admin overview:
 * Returns ONLY aggregate counters, per-user storage quotas, and token status.
 * Never returns project names, project IDs, file paths, or KV keys/values.
 */
export async function handleAdminOverview(env: Env): Promise<Response> {
  const [counts, users, tokens] = await Promise.all([
    env.DB.prepare(
      `SELECT
        (SELECT COUNT(*) FROM users) AS users,
        (SELECT COUNT(*) FROM sync_tokens WHERE revoked_at IS NULL) AS active_tokens,
        (SELECT COUNT(*) FROM kv_entries WHERE deleted = 0) AS kv_entries,
        (SELECT COUNT(*) FROM kv_entries WHERE deleted = 0 AND encrypted = 1) AS kv_encrypted,
        (SELECT COUNT(*) FROM projects) AS projects,
        (SELECT COUNT(*) FROM projects WHERE encrypted = 1) AS projects_encrypted,
        (SELECT COUNT(*) FROM blobs) AS blobs,
        (SELECT COALESCE(SUM(size), 0) FROM blobs) AS total_bytes`,
    ).first<{
      users: number;
      active_tokens: number;
      kv_entries: number;
      kv_encrypted: number;
      projects: number;
      projects_encrypted: number;
      blobs: number;
      total_bytes: number;
    }>(),
    env.DB.prepare(
      `SELECT u.id, u.login, u.created_at, u.updated_at,
        (SELECT COUNT(*) FROM projects p WHERE p.user_id = u.id) AS project_count,
        (SELECT COUNT(*) FROM kv_entries k WHERE k.user_id = u.id AND k.deleted = 0) AS kv_count,
        (SELECT COALESCE(SUM(b.size), 0) FROM blobs b WHERE b.user_id = u.id) AS used_bytes
       FROM users u
       ORDER BY u.updated_at DESC
       LIMIT 100`,
    ).all(),
    env.DB.prepare(
      `SELECT t.id, t.user_id, u.login, t.label, t.created_at, t.last_used_at, t.revoked_at
       FROM sync_tokens t
       LEFT JOIN users u ON u.id = t.user_id
       WHERE t.revoked_at IS NULL
       ORDER BY t.last_used_at DESC
       LIMIT 100`,
    ).all(),
  ]);

  const caps = authCapabilities(env);
  return Response.json(
    {
      counts: counts ?? {
        users: 0,
        active_tokens: 0,
        kv_entries: 0,
        kv_encrypted: 0,
        projects: 0,
        projects_encrypted: 0,
        blobs: 0,
        total_bytes: 0,
      },
      config: {
        mode: caps.mode,
        githubOAuth: caps.githubOAuth,
        maxUserBytes: parseOptionalLimit(env.MAX_USER_BYTES),
        maxBlobBytes: parseLimit(env.MAX_BLOB_BYTES, DEFAULT_MAX_BLOB_BYTES),
      },
      users: users.results ?? [],
      tokens: tokens.results ?? [],
      serverTime: Date.now(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function handleAdminRevokeToken(tokenId: string, env: Env): Promise<Response> {
  await env.DB.prepare("UPDATE sync_tokens SET revoked_at = ? WHERE id = ?")
    .bind(Date.now(), tokenId)
    .run();
  return Response.json({ ok: true, id: tokenId });
}

export async function handleAdminDeleteUser(userId: string, env: Env): Promise<Response> {
  const { results } = await env.DB.prepare("SELECT hash FROM blobs WHERE user_id = ?")
    .bind(userId)
    .all<{ hash: string }>();
  for (const row of results ?? []) {
    await env.BLOBS.delete(`${userId}/blobs/${row.hash}`).catch(() => {});
  }
  await env.DB.prepare("DELETE FROM blobs WHERE user_id = ?").bind(userId).run();
  await env.DB.prepare("DELETE FROM projects WHERE user_id = ?").bind(userId).run();
  await env.DB.prepare("DELETE FROM kv_entries WHERE user_id = ?").bind(userId).run();
  await env.DB.prepare("DELETE FROM sync_tokens WHERE user_id = ?").bind(userId).run();
  await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId).run();
  return Response.json({ ok: true, userId });
}

export function renderAdminHtml(): Response {
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Glossa Sync — Admin Console</title>
  <style>
    :root {
      --bg: #fafaf9;
      --surface: #f4f4f2;
      --card: #ffffff;
      --border: #e5e5e2;
      --fg: #18181b;
      --fg-2: #52525b;
      --muted: #71717a;
      --accent: #c7772a;
      --accent-soft: rgba(199, 119, 42, 0.11);
      --ok: #15803d;
      --ok-soft: rgba(21, 128, 61, 0.1);
      --err: #dc2626;
      --err-soft: rgba(220, 38, 38, 0.09);
      --shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
    }
    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) {
        --bg: #0f1012;
        --surface: #16171b;
        --card: #1b1c21;
        --border: #2a2c33;
        --fg: #f4f4f5;
        --fg-2: #d4d4d8;
        --muted: #a1a1aa;
        --accent: #e09145;
        --accent-soft: rgba(224, 145, 69, 0.14);
        --ok: #4ade80;
        --ok-soft: rgba(74, 222, 128, 0.12);
        --err: #f87171;
        --err-soft: rgba(248, 113, 113, 0.12);
        --shadow: 0 1px 3px rgba(0, 0, 0, 0.28);
      }
    }
    :root[data-theme="dark"] {
      --bg: #0f1012;
      --surface: #16171b;
      --card: #1b1c21;
      --border: #2a2c33;
      --fg: #f4f4f5;
      --fg-2: #d4d4d8;
      --muted: #a1a1aa;
      --accent: #e09145;
      --accent-soft: rgba(224, 145, 69, 0.14);
      --ok: #4ade80;
      --ok-soft: rgba(74, 222, 128, 0.12);
      --err: #f87171;
      --err-soft: rgba(248, 113, 113, 0.12);
      --shadow: 0 1px 3px rgba(0, 0, 0, 0.28);
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; background: var(--bg); color: var(--fg); line-height: 1.5; -webkit-font-smoothing: antialiased; }
    .wrap { max-width: 1060px; margin: 0 auto; padding: 28px 20px 72px; }
    header { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 24px; flex-wrap: wrap; }
    .brand { display: flex; align-items: center; gap: 11px; }
    .logo { width: 34px; height: 34px; border-radius: 10px; background: var(--accent-soft); color: var(--accent); display: grid; place-items: center; font-weight: 700; font-size: 16px; border: 1px solid color-mix(in srgb, var(--accent) 25%, transparent); }
    h1 { font-size: 17px; margin: 0; font-weight: 600; letter-spacing: -0.01em; }
    h2 { font-size: 14px; margin: 0; font-weight: 600; }
    .sub { font-size: 12px; color: var(--muted); }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 20px; margin-bottom: 16px; box-shadow: var(--shadow); }
    .card-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(155px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .kpi { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 15px 16px; box-shadow: var(--shadow); }
    .kpi .label { font-size: 11px; color: var(--muted); }
    .kpi .val { font-size: 22px; font-weight: 600; margin-top: 4px; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
    .kpi .hint { font-size: 11px; color: var(--muted); margin-top: 3px; }
    .bar { height: 6px; border-radius: 99px; background: var(--surface); overflow: hidden; width: 96px; display: inline-block; vertical-align: middle; margin-right: 6px; }
    .bar > span { display: block; height: 100%; background: var(--accent); border-radius: 99px; }
    input, select { padding: 7px 11px; border-radius: 9px; border: 1px solid var(--border); background: var(--bg); color: var(--fg); font-size: 12px; outline: none; }
    input:focus, select:focus { border-color: var(--accent); }
    button, a.btn { display: inline-flex; align-items: center; gap: 6px; padding: 7px 13px; border-radius: 9px; border: 1px solid var(--border); background: var(--card); color: var(--fg); font-size: 12px; font-weight: 500; cursor: pointer; text-decoration: none; transition: background .15s, opacity .15s; }
    button:hover, a.btn:hover { background: var(--surface); }
    button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
    button.primary:hover { opacity: 0.92; background: var(--accent); }
    button.danger { color: var(--err); border-color: color-mix(in srgb, var(--err) 35%, transparent); background: transparent; }
    button.danger:hover { background: var(--err-soft); }
    button.ghost, a.btn.ghost { border-color: transparent; background: transparent; color: var(--muted); }
    button.ghost:hover, a.btn.ghost:hover { color: var(--fg); background: var(--surface); }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { text-align: left; padding: 10px; border-bottom: 1px solid var(--border); vertical-align: middle; }
    tbody tr:last-child td { border-bottom: 0; }
    th { color: var(--muted); font-weight: 500; font-size: 11px; }
    .badge { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 6px; font-size: 11px; font-weight: 500; background: var(--surface); color: var(--fg-2); border: 1px solid var(--border); }
    .badge.ok { background: var(--ok-soft); color: var(--ok); border-color: transparent; }
    .badge.accent { background: var(--accent-soft); color: var(--accent); border-color: transparent; }
    .privacy-box { display: flex; align-items: flex-start; gap: 10px; border-radius: 12px; padding: 12px 15px; font-size: 12px; background: var(--ok-soft); color: var(--fg); border: 1px solid color-mix(in srgb, var(--ok) 25%, transparent); margin-bottom: 16px; }
    .meta-strip { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; font-size: 12px; }
    .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .err { color: var(--err); font-size: 12px; margin-top: 8px; }
    .hidden { display: none !important; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; background: var(--surface); padding: 2px 6px; border-radius: 5px; }
    .login-box { max-width: 460px; margin: 44px auto 0; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div class="brand">
        <div class="logo">G</div>
        <div>
          <h1>Glossa Sync Admin</h1>
          <div class="sub" data-i18n="subtitle">运维与配额管理控制台 · 隐私保护模式</div>
        </div>
      </div>
      <div class="row">
        <button type="button" class="ghost" onclick="toggleLang()" id="langBtn">EN</button>
        <button type="button" class="ghost" onclick="toggleTheme()" id="themeBtn">◐</button>
        <a class="btn ghost" href="/account" data-i18n="userPortal">个人空间</a>
        <div class="row hidden" id="navActions">
          <button type="button" onclick="loadOverview()" data-i18n="refresh">刷新</button>
          <button type="button" onclick="logout()" data-i18n="signOut">退出</button>
        </div>
      </div>
    </header>

    <section class="card login-box" id="loginCard">
      <h2 style="margin-bottom:6px" data-i18n="loginTitle">管理员登录</h2>
      <div class="sub" style="margin-bottom:14px" data-i18n="loginDesc">输入环境变量中的 ADMIN_TOKEN 或 SYNC_TOKEN 进入运维后台。</div>
      <form class="row" onsubmit="login(event)">
        <input id="tokenInput" type="password" style="flex:1;min-width:220px" placeholder="Admin / Sync Token" autocomplete="off" required />
        <button type="submit" class="primary" data-i18n="signIn">登录</button>
      </form>
      <div id="loginErr" class="err"></div>
    </section>

    <div id="dashboard" class="hidden">
      <div class="privacy-box">
        <span class="badge ok" data-i18n="privacyTag">隐私隔离</span>
        <div data-i18n="privacyDesc">为保护用户科研数据隐私，管理后台仅展示聚合统计、存储配额与密钥状态，不查询也不展示任何用户的项目名称、文件列表或设置内容。用户可在个人空间（/account）自助管理自己的项目与数据。</div>
      </div>

      <section class="card" style="padding:14px 18px">
        <div class="meta-strip">
          <div class="row" id="serverBadges"></div>
          <div class="row">
            <span class="sub" data-i18n="callbackLabel">GitHub OAuth 回调：</span>
            <code id="callbackUrl"></code>
            <button type="button" onclick="copyCallback(this)" data-i18n="copy">复制</button>
          </div>
        </div>
      </section>

      <div class="grid" id="kpis"></div>

      <section class="card">
        <div class="card-head">
          <div>
            <h2 data-i18n="usersTitle">用户配额概览</h2>
            <div class="sub" data-i18n="usersDesc">仅显示账号标识与存储占用，用于防滥用与配额管理。</div>
          </div>
          <input id="userSearch" type="search" placeholder="Filter login / id..." oninput="renderTables()" />
        </div>
        <div style="overflow-x:auto">
          <table>
            <thead>
              <tr>
                <th data-i18n="colUser">账号</th>
                <th data-i18n="colProjectsCount">项目数</th>
                <th data-i18n="colKvCount">KV 条目</th>
                <th data-i18n="colQuota">R2 配额占用</th>
                <th data-i18n="colUpdated">最近活跃</th>
                <th data-i18n="colAction">操作</th>
              </tr>
            </thead>
            <tbody id="usersBody"></tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <div>
            <h2 data-i18n="tokensTitle">同步密钥状态</h2>
            <div class="sub" data-i18n="tokensDesc">仅保存哈希值，无法查看明文密钥；可随时吊销异常设备。</div>
          </div>
          <div class="row">
            <select id="tokenFilter" onchange="renderTables()">
              <option value="all" data-i18n="filterAll">全部状态</option>
              <option value="active" data-i18n="filterActive">仅有效</option>
              <option value="revoked" data-i18n="filterRevoked">已吊销</option>
            </select>
            <input id="tokenSearch" type="search" placeholder="Filter user / label..." oninput="renderTables()" />
          </div>
        </div>
        <div style="overflow-x:auto">
          <table>
            <thead>
              <tr>
                <th data-i18n="colUser">账号</th>
                <th data-i18n="colLabel">设备标签</th>
                <th data-i18n="colLastUsed">最近使用</th>
                <th data-i18n="colStatus">状态</th>
                <th data-i18n="colAction">操作</th>
              </tr>
            </thead>
            <tbody id="tokensBody"></tbody>
          </table>
        </div>
      </section>
    </div>
  </div>

  <script>
    const KEY = "glossa_admin_token";
    const I18N = {
      zh: {
        subtitle: "运维与配额管理控制台 · 隐私保护模式",
        userPortal: "个人空间",
        refresh: "刷新",
        signOut: "退出",
        loginTitle: "管理员登录",
        loginDesc: "输入环境变量中的 ADMIN_TOKEN 或 SYNC_TOKEN 进入运维后台。",
        signIn: "登录",
        privacyTag: "隐私隔离",
        privacyDesc: "为保护用户科研数据隐私，管理后台仅展示聚合统计、存储配额与密钥状态，不查询也不展示任何用户的项目名称、文件列表或设置内容。用户可在个人空间（/account）自助管理自己的项目与数据。",
        callbackLabel: "GitHub OAuth 回调：",
        copy: "复制", copied: "已复制",
        usersTitle: "用户配额概览",
        usersDesc: "仅显示账号标识与存储占用，用于防滥用与配额管理。",
        colUser: "账号", colProjectsCount: "项目数", colKvCount: "KV 条目", colQuota: "R2 配额占用", colUpdated: "最近活跃", colAction: "操作",
        tokensTitle: "同步密钥状态",
        tokensDesc: "仅保存哈希值，无法查看明文密钥；可随时吊销异常设备。",
        colLabel: "设备标签", colLastUsed: "最近使用", colStatus: "状态",
        filterAll: "全部状态", filterActive: "仅有效", filterRevoked: "已吊销",
        kpiUsers: "注册用户", kpiTokens: "活跃密钥", kpiProjects: "同步项目总数", kpiKv: "KV 条目总数", kpiBlobs: "R2 对象数", kpiStorage: "R2 总占用",
        e2eeRate: "E2EE 加密",
        noUsers: "暂无多用户 OAuth 账号（当前处于单人自建模式）。",
        noTokens: "暂无 D1 个人同步密钥。",
        active: "有效", revoked: "已吊销", revoke: "吊销", delete: "删除账号",
        confirmRevoke: "确定吊销此同步密钥？",
        confirmDeleteUser: "确定删除用户及其全部云端同步数据与 R2 文件？此操作不可恢复。",
      },
      en: {
        subtitle: "Operations & Quota Console · Privacy-Preserving",
        userPortal: "User Portal",
        refresh: "Refresh",
        signOut: "Sign out",
        loginTitle: "Admin Sign In",
        loginDesc: "Enter your ADMIN_TOKEN or SYNC_TOKEN to access server metrics and quota management.",
        signIn: "Sign in",
        privacyTag: "Privacy-First",
        privacyDesc: "To protect researcher privacy, this admin console only shows aggregate counts, storage quotas, and token status — never project titles, file lists, or KV contents. Users manage their own data in /account.",
        callbackLabel: "GitHub OAuth Callback:",
        copy: "Copy", copied: "Copied",
        usersTitle: "User Quotas",
        usersDesc: "Account identifiers and storage usage only (no private project metadata).",
        colUser: "Account", colProjectsCount: "Projects", colKvCount: "KV Items", colQuota: "R2 Quota Used", colUpdated: "Last Active", colAction: "Action",
        tokensTitle: "Sync Tokens",
        tokensDesc: "Only SHA-256 hashes are stored; revoke compromised devices anytime.",
        colLabel: "Label", colLastUsed: "Last Used", colStatus: "Status",
        filterAll: "All", filterActive: "Active", filterRevoked: "Revoked",
        kpiUsers: "Users", kpiTokens: "Active Tokens", kpiProjects: "Total Projects", kpiKv: "KV Entries", kpiBlobs: "R2 Blobs", kpiStorage: "Total R2",
        e2eeRate: "E2EE",
        noUsers: "No multi-user OAuth accounts yet (single-token owner mode active).",
        noTokens: "No personal D1 tokens issued yet.",
        active: "Active", revoked: "Revoked", revoke: "Revoke", delete: "Delete",
        confirmRevoke: "Revoke this sync token?",
        confirmDeleteUser: "Delete this user and ALL their synced data & R2 blobs? This cannot be undone.",
      }
    };
    let lang = localStorage.getItem("glossa_portal_lang") || (navigator.language.startsWith("zh") ? "zh" : "en");
    let state = null;
    const tr = (k) => (I18N[lang] && I18N[lang][k]) || I18N.en[k] || k;
    function applyI18n() {
      document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
      document.getElementById("langBtn").textContent = lang === "zh" ? "EN" : "中文";
      for (const el of document.querySelectorAll("[data-i18n]")) {
        el.textContent = tr(el.getAttribute("data-i18n"));
      }
      if (state) renderAll();
    }
    function toggleLang() {
      lang = lang === "zh" ? "en" : "zh";
      localStorage.setItem("glossa_portal_lang", lang);
      applyI18n();
    }
    function applyTheme() {
      const t = localStorage.getItem("glossa_portal_theme") || "auto";
      if (t === "auto") document.documentElement.removeAttribute("data-theme");
      else document.documentElement.setAttribute("data-theme", t);
    }
    function toggleTheme() {
      const cur = localStorage.getItem("glossa_portal_theme") || "auto";
      const next = cur === "auto" ? "dark" : cur === "dark" ? "light" : "auto";
      localStorage.setItem("glossa_portal_theme", next);
      applyTheme();
    }
    const fmtBytes = (n) => {
      if (!n) return "0 B";
      if (n < 1024) return n + " B";
      if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
      if (n < 1073741824) return (n / 1048576).toFixed(1) + " MB";
      return (n / 1073741824).toFixed(2) + " GB";
    };
    const fmtTime = (ms) => ms ? new Date(ms).toLocaleString() : "—";
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));

    async function api(path, opts = {}) {
      const token = sessionStorage.getItem(KEY) || "";
      const res = await fetch(path, {
        ...opts,
        headers: { Authorization: "Bearer " + token, ...(opts.headers || {}) },
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }

    function copyCallback(btn) {
      navigator.clipboard.writeText(document.getElementById("callbackUrl").textContent).then(() => {
        btn.textContent = tr("copied");
        setTimeout(() => { btn.textContent = tr("copy"); }, 1500);
      });
    }

    async function login(e) {
      e.preventDefault();
      document.getElementById("loginErr").textContent = "";
      sessionStorage.setItem(KEY, document.getElementById("tokenInput").value.trim());
      try {
        await loadOverview();
      } catch (err) {
        sessionStorage.removeItem(KEY);
        document.getElementById("loginErr").textContent = "Authentication failed (" + err.message + ")";
      }
    }

    function logout() {
      sessionStorage.removeItem(KEY);
      state = null;
      document.getElementById("dashboard").classList.add("hidden");
      document.getElementById("navActions").classList.add("hidden");
      document.getElementById("loginCard").classList.remove("hidden");
      document.getElementById("tokenInput").value = "";
    }

    async function revokeToken(id) {
      if (!confirm(tr("confirmRevoke"))) return;
      await api("/v1/admin/tokens/" + encodeURIComponent(id) + "/revoke", { method: "POST" });
      await loadOverview();
    }

    async function deleteUser(id, loginName) {
      if (!confirm(tr("confirmDeleteUser") + " (" + loginName + ")")) return;
      await api("/v1/admin/users/" + encodeURIComponent(id), { method: "DELETE" });
      await loadOverview();
    }

    function renderAll() {
      const data = state;
      const c = data.counts;
      const cfg = data.config || { mode: "single", githubOAuth: false, maxUserBytes: null };
      document.getElementById("callbackUrl").textContent = location.origin + "/v1/auth/github/callback";
      const quotaLabel = cfg.maxUserBytes ? fmtBytes(cfg.maxUserBytes) + " / user" : (lang === "zh" ? "不限" : "Unlimited");
      document.getElementById("serverBadges").innerHTML =
        '<span class="badge accent">Mode: ' + esc(cfg.mode) + '</span>' +
        '<span class="badge ' + (cfg.githubOAuth ? 'ok' : '') + '">GitHub OAuth: ' + (cfg.githubOAuth ? 'ON' : 'OFF') + '</span>' +
        '<span class="badge">Quota: ' + esc(quotaLabel) + '</span>';

      const projEnc = c.projects > 0 ? Math.round(((c.projects_encrypted || 0) / c.projects) * 100) + "% " + tr("e2eeRate") : "—";
      const kvEnc = c.kv_entries > 0 ? Math.round(((c.kv_encrypted || 0) / c.kv_entries) * 100) + "% " + tr("e2eeRate") : "—";
      const kpis = [
        [tr("kpiUsers"), c.users, ""],
        [tr("kpiTokens"), c.active_tokens, ""],
        [tr("kpiProjects"), c.projects, projEnc],
        [tr("kpiKv"), c.kv_entries, kvEnc],
        [tr("kpiBlobs"), c.blobs, ""],
        [tr("kpiStorage"), fmtBytes(c.total_bytes), ""],
      ];
      document.getElementById("kpis").innerHTML = kpis
        .map(([l, v, h]) => '<div class="kpi"><div class="label">' + esc(l) + '</div><div class="val">' + esc(v) + '</div>' + (h ? '<div class="hint">' + esc(h) + '</div>' : '') + '</div>')
        .join("");
      renderTables();
    }

    function renderTables() {
      if (!state) return;
      const maxBytes = (state.config && state.config.maxUserBytes) || 0;
      const uq = (document.getElementById("userSearch").value || "").trim().toLowerCase();
      const users = state.users.filter((u) => !uq || String(u.login).toLowerCase().includes(uq) || String(u.id).toLowerCase().includes(uq));
      document.getElementById("usersBody").innerHTML = users.length
        ? users.map((u) => {
            const pct = maxBytes > 0 ? Math.min(100, ((u.used_bytes || 0) / maxBytes) * 100) : 0;
            const shortId = String(u.id || "").slice(0, 12);
            return '<tr><td><strong>' + esc(u.login) + '</strong> <div class="sub"><code>' + esc(shortId) + '…</code></div></td><td>' + (u.project_count || 0) + '</td><td>' + (u.kv_count || 0) + '</td><td>' + (maxBytes > 0 ? '<span class="bar"><span style="width:' + pct.toFixed(1) + '%"></span></span>' : '') + fmtBytes(u.used_bytes) + '</td><td>' + fmtTime(u.updated_at) + '</td><td><button type="button" class="danger" data-id="' + esc(u.id) + '" data-login="' + esc(u.login) + '" onclick="deleteUser(this.dataset.id, this.dataset.login)">' + esc(tr("delete")) + '</button></td></tr>';
          }).join("")
        : '<tr><td colspan="6" class="sub">' + esc(tr("noUsers")) + '</td></tr>';

      const tf = document.getElementById("tokenFilter").value;
      const tq = (document.getElementById("tokenSearch").value || "").trim().toLowerCase();
      const tokens = state.tokens.filter((t) => {
        if (tf === "active" && t.revoked_at) return false;
        if (tf === "revoked" && !t.revoked_at) return false;
        if (!tq) return true;
        return String(t.login || t.user_id).toLowerCase().includes(tq) || String(t.label || "").toLowerCase().includes(tq);
      });
      document.getElementById("tokensBody").innerHTML = tokens.length
        ? tokens.map((t) =>
            '<tr><td>' + esc(t.login || t.user_id) + '</td><td>' + esc(t.label) + '</td><td>' + fmtTime(t.last_used_at) + '</td><td><span class="badge ' + (t.revoked_at ? '' : 'ok') + '">' + esc(t.revoked_at ? tr("revoked") : tr("active")) + '</span></td><td>' + (t.revoked_at ? '' : '<button type="button" class="danger" onclick="revokeToken(\\'' + esc(t.id) + '\\')">' + esc(tr("revoke")) + '</button>') + '</td></tr>'
          ).join("")
        : '<tr><td colspan="5" class="sub">' + esc(tr("noTokens")) + '</td></tr>';
    }

    async function loadOverview() {
      state = await api("/v1/admin/overview");
      document.getElementById("loginCard").classList.add("hidden");
      document.getElementById("dashboard").classList.remove("hidden");
      document.getElementById("navActions").classList.remove("hidden");
      renderAll();
    }

    applyTheme();
    applyI18n();
    if (sessionStorage.getItem(KEY)) {
      loadOverview().catch(logout);
    }
  </script>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
