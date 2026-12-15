export function renderUserPortalHtml(): Response {
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Glossa Sync</title>
  <style>
    :root {
      --bg: #fcfcfb;
      --surface: #f5f4f0;
      --card: #ffffff;
      --border: #e8e6e1;
      --border-strong: #d5d2ca;
      --fg: #141416;
      --fg-2: #4b4b52;
      --muted: #7c7c85;
      --accent: #c7772a;
      --accent-hover: #b2661e;
      --accent-soft: rgba(199, 119, 42, 0.10);
      --ok: #15803d;
      --ok-soft: rgba(21, 128, 61, 0.10);
      --err: #dc2626;
      --err-soft: rgba(220, 38, 38, 0.08);
      --shadow-sm: 0 1px 2px rgba(20, 20, 22, 0.04);
      --shadow-lg: 0 18px 44px -18px rgba(20, 20, 22, 0.12), 0 2px 6px rgba(20, 20, 22, 0.04);
    }
    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) {
        --bg: #0c0d10;
        --surface: #14161b;
        --card: #17191f;
        --border: #252830;
        --border-strong: #343844;
        --fg: #f4f4f6;
        --fg-2: #c8c8d0;
        --muted: #8b8d98;
        --accent: #e09145;
        --accent-hover: #ea9e54;
        --accent-soft: rgba(224, 145, 69, 0.14);
        --ok: #4ade80;
        --ok-soft: rgba(74, 222, 128, 0.12);
        --err: #f87171;
        --err-soft: rgba(248, 113, 113, 0.12);
        --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.25);
        --shadow-lg: 0 24px 56px -20px rgba(0, 0, 0, 0.65);
      }
    }
    :root[data-theme="dark"] {
      --bg: #0c0d10;
      --surface: #14161b;
      --card: #17191f;
      --border: #252830;
      --border-strong: #343844;
      --fg: #f4f4f6;
      --fg-2: #c8c8d0;
      --muted: #8b8d98;
      --accent: #e09145;
      --accent-hover: #ea9e54;
      --accent-soft: rgba(224, 145, 69, 0.14);
      --ok: #4ade80;
      --ok-soft: rgba(74, 222, 128, 0.12);
      --err: #f87171;
      --err-soft: rgba(248, 113, 113, 0.12);
      --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.25);
      --shadow-lg: 0 24px 56px -20px rgba(0, 0, 0, 0.65);
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Noto Sans SC", system-ui, sans-serif; background: var(--bg); color: var(--fg); line-height: 1.5; -webkit-font-smoothing: antialiased; min-height: 100vh; }

    /* Top bar */
    .topbar { border-bottom: 1px solid var(--border); background: color-mix(in srgb, var(--bg) 88%, transparent); backdrop-filter: blur(10px); position: sticky; top: 0; z-index: 20; }
    .topbar-inner { max-width: 1040px; margin: 0 auto; height: 56px; padding: 0 24px; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
    .brand { display: inline-flex; align-items: center; gap: 10px; text-decoration: none; color: inherit; font-weight: 600; font-size: 14.5px; letter-spacing: -0.015em; }
    .logo { width: 28px; height: 28px; border-radius: 8px; background: var(--accent-soft); color: var(--accent); display: grid; place-items: center; }
    .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }

    /* Buttons & inputs */
    button, a.btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 34px; padding: 0 13px; border-radius: 8px; border: 1px solid var(--border); background: var(--card); color: var(--fg); font-size: 12.5px; font-weight: 500; cursor: pointer; text-decoration: none; transition: background .15s, border-color .15s, opacity .15s; white-space: nowrap; }
    button:hover, a.btn:hover { background: var(--surface); border-color: var(--border-strong); }
    button.primary, a.btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
    button.primary:hover, a.btn.primary:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
    button.github, a.btn.github { width: 100%; height: 40px; background: var(--fg); border-color: var(--fg); color: var(--bg); font-size: 13px; font-weight: 550; }
    button.github:hover, a.btn.github:hover { opacity: 0.9; background: var(--fg); }
    button.ghost, a.btn.ghost { border-color: transparent; background: transparent; color: var(--muted); height: 30px; padding: 0 9px; font-size: 12px; }
    button.ghost:hover, a.btn.ghost:hover { color: var(--fg); background: var(--surface); border-color: transparent; }
    button.danger { color: var(--err); border-color: color-mix(in srgb, var(--err) 30%, transparent); background: transparent; }
    button.danger:hover { background: var(--err-soft); border-color: color-mix(in srgb, var(--err) 45%, transparent); }
    button.sm { height: 28px; padding: 0 10px; font-size: 12px; border-radius: 7px; }
    input { width: 100%; height: 36px; padding: 0 11px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--fg); font-size: 13px; outline: none; transition: border-color .15s; }
    input:focus { border-color: var(--accent); }

    /* Landing view */
    .landing { max-width: 1000px; margin: 0 auto; padding: 56px 24px 72px; }
    .hero { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(320px, 390px); gap: 56px; align-items: center; }
    @media (max-width: 820px) { .landing { padding-top: 32px; } .hero { grid-template-columns: 1fr; gap: 32px; } }
    .hero h1 { font-size: clamp(28px, 3.8vw, 40px); line-height: 1.15; font-weight: 700; letter-spacing: -0.03em; margin: 0 0 16px; }
    .hero .lead { font-size: 15px; color: var(--fg-2); line-height: 1.68; margin: 0 0 28px; max-width: 480px; }
    .pillars { display: grid; gap: 16px; }
    .pillar { display: flex; gap: 12px; align-items: flex-start; }
    .pillar-ic { width: 28px; height: 28px; border-radius: 7px; background: var(--surface); color: var(--fg-2); display: grid; place-items: center; flex-shrink: 0; margin-top: 1px; }
    .pillar strong { display: block; font-size: 13px; font-weight: 600; margin-bottom: 2px; }
    .pillar span { display: block; font-size: 12.5px; color: var(--muted); line-height: 1.5; }
    .auth-card { background: var(--card); border: 1px solid var(--border); border-radius: 16px; padding: 28px; box-shadow: var(--shadow-lg); }
    .auth-card h2 { font-size: 17px; font-weight: 650; margin: 0 0 6px; letter-spacing: -0.015em; }
    .auth-card .sub { font-size: 12.5px; color: var(--muted); margin: 0 0 20px; }
    .divider { display: flex; align-items: center; gap: 10px; margin: 16px 0; color: var(--muted); font-size: 11.5px; }
    .divider::before, .divider::after { content: ""; flex: 1; height: 1px; background: var(--border); }
    .micro { font-size: 11.5px; color: var(--muted); margin-top: 10px; line-height: 1.5; }
    .landing-foot { max-width: 1000px; margin: 48px auto 0; padding: 20px 24px 0; border-top: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; font-size: 12px; color: var(--muted); }

    /* App Shell (Signed-in commercial portal) */
    .shell { max-width: 1040px; margin: 0 auto; padding: 32px 24px 72px; display: grid; grid-template-columns: 224px minmax(0, 1fr); gap: 36px; align-items: start; }
    @media (max-width: 780px) { .shell { grid-template-columns: 1fr; gap: 20px; padding-top: 20px; } }
    .side { position: sticky; top: 80px; }
    @media (max-width: 780px) { .side { position: static; } }
    .profile { display: flex; align-items: center; gap: 10px; padding: 4px 8px 16px; }
    .avatar { width: 34px; height: 34px; border-radius: 99px; background: var(--accent-soft); color: var(--accent); display: grid; place-items: center; font-weight: 650; font-size: 14px; flex-shrink: 0; }
    .profile-name { font-size: 13.5px; font-weight: 600; line-height: 1.25; }
    .profile-sub { font-size: 11.5px; color: var(--muted); }
    .nav { display: flex; flex-direction: column; gap: 2px; }
    @media (max-width: 780px) { .nav { flex-direction: row; overflow-x: auto; } }
    .nav-btn { justify-content: flex-start; width: 100%; height: 36px; padding: 0 10px; border: 0; background: transparent; color: var(--fg-2); font-size: 13px; font-weight: 500; border-radius: 8px; }
    .nav-btn:hover { background: var(--surface); color: var(--fg); }
    .nav-btn.active { background: var(--surface); color: var(--fg); font-weight: 600; }
    .nav-btn svg { color: var(--muted); flex-shrink: 0; }
    .nav-btn.active svg { color: var(--accent); }
    .quota-box { margin-top: 20px; padding: 14px 12px; border-radius: 10px; background: var(--surface); }
    .quota-top { display: flex; justify-content: space-between; font-size: 11.5px; color: var(--fg-2); font-weight: 500; }
    .bar { height: 5px; border-radius: 99px; background: color-mix(in srgb, var(--border-strong) 70%, transparent); overflow: hidden; margin: 8px 0 6px; }
    .bar > span { display: block; height: 100%; background: var(--accent); border-radius: 99px; transition: width .25s ease; }
    .quota-sub { font-size: 11px; color: var(--muted); }

    /* Main content panels */
    .panel-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-bottom: 18px; flex-wrap: wrap; }
    .panel-title { font-size: 20px; font-weight: 650; letter-spacing: -0.02em; margin: 0; }
    .panel-desc { font-size: 13px; color: var(--muted); margin: 4px 0 0; }
    .surface-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; box-shadow: var(--shadow-sm); }
    .list-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 15px 18px; border-bottom: 1px solid var(--border); }
    .list-row:last-child { border-bottom: 0; }
    .item-main { min-width: 0; flex: 1; }
    .item-title { font-size: 13.5px; font-weight: 550; color: var(--fg); display: flex; align-items: center; gap: 7px; }
    .item-meta { font-size: 12px; color: var(--muted); margin-top: 2px; }
    .pill { display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 99px; font-size: 11px; font-weight: 500; background: var(--surface); color: var(--fg-2); }
    .pill.accent { background: var(--accent-soft); color: var(--accent); }
    .pill.ok { background: var(--ok-soft); color: var(--ok); }
    .empty { padding: 44px 24px; text-align: center; }
    .empty-title { font-size: 14px; font-weight: 600; margin-bottom: 4px; }
    .empty-desc { font-size: 12.5px; color: var(--muted); max-width: 360px; margin: 0 auto; }
    .token-notice { margin-bottom: 14px; padding: 14px 16px; border-radius: 10px; background: var(--accent-soft); border: 1px solid color-mix(in srgb, var(--accent) 26%, transparent); font-size: 12.5px; }
    .token-notice code { display: inline-block; margin-top: 6px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; background: var(--card); padding: 4px 8px; border-radius: 6px; border: 1px solid var(--border); word-break: break-all; }
    .setting-block { padding: 18px 20px; border-bottom: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
    .setting-block:last-child { border-bottom: 0; }
    .setting-block h3 { font-size: 13.5px; font-weight: 600; margin: 0 0 2px; }
    .setting-block p { font-size: 12px; color: var(--muted); margin: 0; }
    .err { color: var(--err); font-size: 12px; margin-top: 8px; }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="/">
        <span class="logo" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="M8 7h8"/><path d="M8 11h6"/></svg>
        </span>
        <span>Glossa Sync</span>
      </a>
      <div class="row">
        <a class="btn ghost" href="https://github.com/Weifeng2Wu/glossa" target="_blank" rel="noreferrer" data-i18n="openSource">开源代码</a>
        <button type="button" class="ghost" onclick="toggleLang()" id="langBtn">EN</button>
        <button type="button" class="ghost" onclick="toggleTheme()" id="themeBtn" aria-label="Theme">◐</button>
        <button type="button" class="ghost hidden" id="signOutTop" onclick="logout()" data-i18n="signOut">退出登录</button>
      </div>
    </div>
  </header>

  <!-- Signed-out Landing -->
  <div id="loginView">
    <main class="landing">
      <section class="hero">
        <div>
          <h1 data-i18n="heroTitle">科研工作台，随处同步。</h1>
          <p class="lead" data-i18n="heroLead">在多台设备间自动同步你的 Glossa 偏好设置、Agent 记忆、文献库与论文项目。默认端到端加密，并完整支持一键自建。</p>
          <div class="pillars">
            <div class="pillar">
              <div class="pillar-ic" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></div>
              <div>
                <strong data-i18n="p1Title">本地加密，隐私归你</strong>
                <span data-i18n="p1Desc">所有文件与设置上传前自动加密，只有持有同步密码的设备可以读取。</span>
              </div>
            </div>
            <div class="pillar">
              <div class="pillar-ic" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg></div>
              <div>
                <strong data-i18n="p2Title">增量去重，快速稳定</strong>
                <span data-i18n="p2Desc">只同步有改动的文件，大型 PDF 与图表无需重复传输，全球边缘节点就近接入。</span>
              </div>
            </div>
            <div class="pillar">
              <div class="pillar-ic" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg></div>
              <div>
                <strong data-i18n="p3Title">免费起步，随时可自建</strong>
                <span data-i18n="p3Desc">官方节点免费提供 100 MB 云空间（主要用于同步偏好设置与记忆）；如需大容量同步论文与 PDF，支持一键自建到自己的 Cloudflare 账号。</span>
              </div>
            </div>
          </div>
        </div>

        <aside class="auth-card">
          <h2 data-i18n="signInTitle">登录同步账号</h2>
          <p class="sub" data-i18n="signInDesc">管理已同步的项目、授权设备与云端存储空间。</p>

          <div id="oauthBox" class="hidden">
            <a class="btn github" href="/v1/auth/github/start?next=account">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.43-2.7 5.41-5.27 5.69.42.36.79 1.07.79 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"/></svg>
              <span data-i18n="githubLogin">使用 GitHub 继续</span>
            </a>
            <div class="micro" data-i18n="githubScopeNote">仅用于验证身份，不会读取你的任何代码仓库。</div>
            <div class="divider" data-i18n="orToken">或使用同步密钥</div>
          </div>

          <form class="row" onsubmit="login(event)">
            <input id="tokenInput" type="password" style="flex:1;min-width:160px" placeholder="glossa_..." autocomplete="off" required />
            <button type="submit" class="primary" data-i18n="signIn">登录</button>
          </form>
          <div id="loginErr" class="err"></div>
        </aside>
      </section>
    </main>

    <footer class="landing-foot">
      <span>Glossa Sync</span>
      <div class="row">
        <a class="btn ghost" href="https://deploy.workers.cloudflare.com/?url=https://github.com/Weifeng2Wu/glossa/tree/main/packages/sync-worker" target="_blank" rel="noreferrer" data-i18n="selfHostBtn">一键自建部署</a>
        <a class="btn ghost" href="/admin" data-i18n="adminLink">管理后台</a>
      </div>
    </footer>
  </div>

  <!-- Signed-in Account Portal -->
  <div id="dashboard" class="shell hidden">
    <aside class="side">
      <div class="profile">
        <div class="avatar" id="avatarInitial">G</div>
        <div style="min-width:0">
          <div class="profile-name" id="profileLogin">@user</div>
          <div class="profile-sub" data-i18n="planLabel">个人同步空间</div>
        </div>
      </div>

      <nav class="nav" aria-label="Account sections">
        <button type="button" class="nav-btn active" data-tab="projects" onclick="switchTab('projects')">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>
          <span data-i18n="tabProjects">项目</span>
        </button>
        <button type="button" class="nav-btn" data-tab="devices" onclick="switchTab('devices')">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="12" x="3" y="4" rx="2"/><line x1="2" x2="22" y1="20" y2="20"/></svg>
          <span data-i18n="tabDevices">设备与密钥</span>
        </button>
        <button type="button" class="nav-btn" data-tab="account" onclick="switchTab('account')">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>
          <span data-i18n="tabAccount">数据与隐私</span>
        </button>
      </nav>

      <div class="quota-box">
        <div class="quota-top">
          <span data-i18n="storageLabel">云端存储</span>
          <span id="quotaPct">0%</span>
        </div>
        <div class="bar"><span id="quotaBar" style="width:0%"></span></div>
        <div class="quota-sub" id="quotaText">0 B / 100 MB</div>
      </div>
    </aside>

    <main>
      <!-- Projects Tab -->
      <section id="panel-projects">
        <div class="panel-head">
          <div>
            <h1 class="panel-title" data-i18n="projectsTitle">已同步的项目</h1>
            <p class="panel-desc" data-i18n="projectsDesc">移除云端副本不会影响本地文件，并会自动释放存储空间。</p>
          </div>
          <button type="button" class="sm" onclick="loadOverview()" data-i18n="refresh">刷新</button>
        </div>
        <div class="surface-card" id="projectsList"></div>
      </section>

      <!-- Devices Tab -->
      <section id="panel-devices" class="hidden">
        <div class="panel-head">
          <div>
            <h1 class="panel-title" data-i18n="devicesTitle">设备与同步密钥</h1>
            <p class="panel-desc" data-i18n="devicesDesc">每台电脑可使用独立密钥，设备不再使用时可随时吊销。</p>
          </div>
          <form class="row" id="newTokenForm" onsubmit="createToken(event)">
            <input id="tokenLabelInput" type="text" style="width:176px;height:32px;font-size:12.5px" placeholder="MacBook / Lab PC" />
            <button type="submit" class="primary sm" data-i18n="createToken">新增密钥</button>
          </form>
        </div>
        <div id="newTokenBanner" class="token-notice hidden"></div>
        <div class="surface-card" id="tokensList"></div>
      </section>

      <!-- Account & Data Tab -->
      <section id="panel-account" class="hidden">
        <div class="panel-head">
          <div>
            <h1 class="panel-title" data-i18n="accountTitle">数据与隐私</h1>
            <p class="panel-desc" data-i18n="accountDesc">管理云端偏好设置缓存，或随时彻底清除你在云端的全部数据。</p>
          </div>
        </div>
        <div class="surface-card">
          <div class="setting-block">
            <div>
              <h3 data-i18n="prefsTitle">设置与共享记忆</h3>
              <p id="prefsSummary">—</p>
            </div>
            <button type="button" class="danger sm" onclick="wipeKv()" data-i18n="wipeKv">清空云端设置</button>
          </div>
          <div class="setting-block">
            <div>
              <h3 style="color:var(--err)" data-i18n="deleteAllTitle">销毁全部云端数据</h3>
              <p data-i18n="deleteAllDesc">永久删除所有已同步项目、文件与设置缓存，本地文件不受影响。</p>
            </div>
            <button type="button" class="danger sm" onclick="deleteAccount()" data-i18n="deleteAccount">彻底清除</button>
          </div>
        </div>
      </section>
    </main>
  </div>

  <script>
    const KEY = "glossa_user_token";
    const I18N = {
      zh: {
        openSource: "开源代码",
        adminLink: "管理后台",
        signOut: "退出登录",
        heroTitle: "科研工作台，随处同步。",
        heroLead: "在多台设备间自动同步你的 Glossa 偏好设置、Agent 记忆、文献库与论文项目。默认端到端加密，并完整支持一键自建。",
        p1Title: "本地加密，隐私归你",
        p1Desc: "所有文件与设置上传前自动加密，只有持有同步密码的设备可以读取。",
        p2Title: "增量去重，快速稳定",
        p2Desc: "只同步有改动的文件，大型 PDF 与图表无需重复传输，全球边缘节点就近接入。",
        p3Title: "免费起步，随时可自建",
        p3Desc: "官方节点免费提供 100 MB 云空间（主要用于同步偏好设置与记忆）；如需大容量同步论文与 PDF，支持一键自建到自己的 Cloudflare 账号。",
        signInTitle: "登录同步账号",
        signInDesc: "管理已同步的项目、授权设备与云端存储空间。",
        githubLogin: "使用 GitHub 继续",
        githubScopeNote: "仅用于验证身份，不会读取你的任何代码仓库。",
        orToken: "或使用同步密钥",
        signIn: "登录",
        selfHostBtn: "一键自建部署",
        planLabel: "个人同步空间",
        tabProjects: "项目",
        tabDevices: "设备与密钥",
        tabAccount: "数据与隐私",
        storageLabel: "云端存储",
        projectsTitle: "已同步的项目",
        projectsDesc: "移除云端副本不会影响本地文件，并会自动释放存储空间。",
        refresh: "刷新",
        devicesTitle: "设备与同步密钥",
        devicesDesc: "每台电脑可使用独立密钥，设备不再使用时可随时吊销。",
        createToken: "新增密钥",
        accountTitle: "数据与隐私",
        accountDesc: "管理云端偏好设置缓存，或随时彻底清除你在云端的全部数据。",
        prefsTitle: "设置与共享记忆",
        wipeKv: "清空云端设置",
        deleteAllTitle: "销毁全部云端数据",
        deleteAllDesc: "永久删除所有已同步项目、文件与设置缓存，本地文件不受影响。",
        deleteAccount: "彻底清除",
        noProjectsTitle: "还没有已同步的项目",
        noProjectsDesc: "在 Glossa 客户端打开「设置 → 同步与备份」，点击「立即同步」即可将当前项目安全备份到云端。",
        singleModeTokens: "当前为单人自建模式，直接使用环境变量中的 SYNC_TOKEN 即可。",
        noTokens: "暂无已授权的设备密钥。",
        filesUnit: "个文件",
        updatedAt: "更新于",
        lastUsed: "最近活跃",
        current: "当前会话",
        revoked: "已吊销",
        remove: "移除云端",
        revoke: "吊销",
        prefsCount: "项设置与记忆已安全同步到云端",
        confirmDeleteProj: "确定从云端移除此项目？（本地文件不受影响）",
        confirmRevoke: "确定吊销此设备密钥？该设备将无法继续同步。",
        confirmWipeKv: "确定清空云端所有设置与共享记忆？",
        confirmDeleteAcc: "确定永久销毁你在云端的全部项目与设置数据？此操作不可恢复。",
        tokenIssued: "已生成新设备密钥（仅显示一次，请立即复制）：",
        copy: "复制", copied: "已复制", unlimited: "不限",
      },
      en: {
        openSource: "GitHub",
        adminLink: "Admin",
        signOut: "Sign out",
        heroTitle: "Your research workbench, everywhere.",
        heroLead: "Automatically sync Glossa settings, shared Agent memory, reference libraries, and papers across all your machines. End-to-end encrypted and open source.",
        p1Title: "Encrypted on your device",
        p1Desc: "Files and preferences are encrypted before upload — only devices with your sync password can read them.",
        p2Title: "Fast incremental sync",
        p2Desc: "Only changed files are uploaded, keeping large PDF libraries fast across regions.",
        p3Title: "Free to start, self-host anytime",
        p3Desc: "100 MB free on the official node (mainly for settings & shared memory), or deploy to your own Cloudflare account in one click for large paper libraries.",
        signInTitle: "Sign in to Glossa Sync",
        signInDesc: "Manage synced projects, connected devices, and storage.",
        githubLogin: "Continue with GitHub",
        githubScopeNote: "Used for identity only — never accesses your repositories.",
        orToken: "or sign in with a token",
        signIn: "Sign in",
        selfHostBtn: "Self-host",
        planLabel: "Personal Sync",
        tabProjects: "Projects",
        tabDevices: "Devices",
        tabAccount: "Data & Privacy",
        storageLabel: "Storage",
        projectsTitle: "Synced Projects",
        projectsDesc: "Removing a cloud copy never deletes your local files and immediately frees storage.",
        refresh: "Refresh",
        devicesTitle: "Devices & Tokens",
        devicesDesc: "Each machine can use its own token and be revoked anytime.",
        createToken: "New Token",
        accountTitle: "Data & Privacy",
        accountDesc: "Manage synced preferences or permanently delete all cloud data.",
        prefsTitle: "Settings & Shared Memory",
        wipeKv: "Clear Settings",
        deleteAllTitle: "Delete all cloud data",
        deleteAllDesc: "Permanently remove all synced projects, files, and settings. Local files stay untouched.",
        deleteAccount: "Delete Everything",
        noProjectsTitle: "No synced projects yet",
        noProjectsDesc: "Open Glossa Desktop → Settings → Sync & Backup and click Sync Now to back up your workspace.",
        singleModeTokens: "Single-owner mode active — sign in with your configured SYNC_TOKEN.",
        noTokens: "No device tokens yet.",
        filesUnit: "files",
        updatedAt: "Updated",
        lastUsed: "Last active",
        current: "Current",
        revoked: "Revoked",
        remove: "Remove",
        revoke: "Revoke",
        prefsCount: "settings & memory entries synced",
        confirmDeleteProj: "Remove this project from the cloud? Local files will not be affected.",
        confirmRevoke: "Revoke this device token? It will no longer be able to sync.",
        confirmWipeKv: "Clear all synced settings & shared memory from the cloud?",
        confirmDeleteAcc: "Permanently delete ALL cloud projects, files, and settings? This cannot be undone.",
        tokenIssued: "New device token created (shown once — copy it now):",
        copy: "Copy", copied: "Copied", unlimited: "Unlimited",
      }
    };
    let lang = localStorage.getItem("glossa_portal_lang") || (navigator.language.startsWith("zh") ? "zh" : "en");
    let currentTab = "projects";
    let lastData = null;
    const tr = (k) => (I18N[lang] && I18N[lang][k]) || I18N.en[k] || k;

    function applyI18n() {
      document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
      document.getElementById("langBtn").textContent = lang === "zh" ? "EN" : "中文";
      for (const el of document.querySelectorAll("[data-i18n]")) {
        el.textContent = tr(el.getAttribute("data-i18n"));
      }
      if (lastData) renderData(lastData);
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
      localStorage.setItem("glossa_portal_theme", cur === "auto" ? "dark" : cur === "dark" ? "light" : "auto");
      applyTheme();
    }
    function switchTab(tab) {
      currentTab = tab;
      for (const name of ["projects", "devices", "account"]) {
        document.getElementById("panel-" + name).classList.toggle("hidden", name !== tab);
      }
      for (const btn of document.querySelectorAll(".nav-btn")) {
        btn.classList.toggle("active", btn.getAttribute("data-tab") === tab);
      }
    }
    const fmtBytes = (n) => {
      if (!n) return "0 B";
      if (n < 1024) return n + " B";
      if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
      if (n < 1073741824) return (n / 1048576).toFixed(1) + " MB";
      return (n / 1073741824).toFixed(2) + " GB";
    };
    const fmtTime = (ms) => ms ? new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));

    async function api(path, opts = {}) {
      const token = localStorage.getItem(KEY) || "";
      const res = await fetch(path, {
        ...opts,
        headers: { Authorization: "Bearer " + token, ...(opts.headers || {}) },
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }

    async function loadHealth() {
      try {
        const res = await fetch("/v1/health");
        if (!res.ok) return;
        const h = await res.json();
        if (h.githubOAuth) document.getElementById("oauthBox").classList.remove("hidden");
      } catch {}
    }

    async function login(e) {
      e.preventDefault();
      document.getElementById("loginErr").textContent = "";
      localStorage.setItem(KEY, document.getElementById("tokenInput").value.trim());
      try {
        await loadOverview();
      } catch (err) {
        localStorage.removeItem(KEY);
        document.getElementById("loginErr").textContent = "Authentication failed (" + err.message + ")";
      }
    }

    function logout() {
      localStorage.removeItem(KEY);
      lastData = null;
      document.getElementById("dashboard").classList.add("hidden");
      document.getElementById("signOutTop").classList.add("hidden");
      document.getElementById("loginView").classList.remove("hidden");
      document.getElementById("tokenInput").value = "";
    }

    async function deleteProject(id) {
      if (!confirm(tr("confirmDeleteProj"))) return;
      await api("/v1/sync/projects/" + encodeURIComponent(id), { method: "DELETE" });
      await loadOverview();
    }

    async function createToken(e) {
      e.preventDefault();
      const label = document.getElementById("tokenLabelInput").value.trim() || "Desktop";
      const res = await api("/v1/auth/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label }),
      });
      document.getElementById("tokenLabelInput").value = "";
      const box = document.getElementById("newTokenBanner");
      box.classList.remove("hidden");
      box.innerHTML = '<div>' + esc(tr("tokenIssued")) + '</div><div class="row" style="margin-top:4px"><code id="issuedTok">' + esc(res.token) + '</code><button type="button" class="sm" onclick="copyIssued(this)">' + esc(tr("copy")) + '</button></div>';
      await loadOverview();
    }
    function copyIssued(btn) {
      navigator.clipboard.writeText(document.getElementById("issuedTok").textContent).then(() => { btn.textContent = tr("copied"); });
    }

    async function revokeToken(id) {
      if (!confirm(tr("confirmRevoke"))) return;
      await api("/v1/auth/tokens/" + encodeURIComponent(id), { method: "DELETE" });
      await loadOverview();
    }

    async function wipeKv() {
      if (!confirm(tr("confirmWipeKv"))) return;
      await api("/v1/account/kv", { method: "DELETE" });
      await loadOverview();
    }

    async function deleteAccount() {
      if (!confirm(tr("confirmDeleteAcc"))) return;
      await api("/v1/account", { method: "DELETE" });
      logout();
    }

    function renderData(data) {
      const loginName = data.login || "owner";
      document.getElementById("profileLogin").textContent = "@" + loginName;
      document.getElementById("avatarInitial").textContent = loginName.slice(0, 1).toUpperCase();

      const hasQuota = typeof data.quota.maxBytes === "number" && data.quota.maxBytes > 0;
      const pct = hasQuota ? Math.min(100, (data.quota.usedBytes / data.quota.maxBytes) * 100) : 0;
      document.getElementById("quotaPct").textContent = hasQuota ? pct.toFixed(pct > 0 && pct < 1 ? 1 : 0) + "%" : tr("unlimited");
      document.getElementById("quotaBar").style.width = hasQuota ? Math.max(pct > 0 ? 2 : 0, pct).toFixed(1) + "%" : "0%";
      document.getElementById("quotaText").textContent = fmtBytes(data.quota.usedBytes) + " / " + (hasQuota ? fmtBytes(data.quota.maxBytes) : tr("unlimited"));
      document.getElementById("prefsSummary").textContent = data.kv.total + " " + tr("prefsCount");

      const lockSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color:var(--muted)"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
      document.getElementById("projectsList").innerHTML = data.projects.length
        ? data.projects.map((p) =>
            '<div class="list-row"><div class="item-main"><div class="item-title">' + esc(p.name) + (p.encrypted ? lockSvg : '') + '</div><div class="item-meta">' + p.fileCount + ' ' + esc(tr("filesUnit")) + ' · ' + fmtBytes(p.totalBytes) + ' · ' + esc(tr("updatedAt")) + ' ' + fmtTime(p.updatedAt) + '</div></div><button type="button" class="danger sm" data-id="' + esc(p.projectId) + '" onclick="deleteProject(this.dataset.id)">' + esc(tr("remove")) + '</button></div>'
          ).join("")
        : '<div class="empty"><div class="empty-title">' + esc(tr("noProjectsTitle")) + '</div><div class="empty-desc">' + esc(tr("noProjectsDesc")) + '</div></div>';

      const newForm = document.getElementById("newTokenForm");
      if (data.mode !== "multi") {
        newForm.classList.add("hidden");
        document.getElementById("tokensList").innerHTML = '<div class="empty"><div class="empty-desc">' + esc(tr("singleModeTokens")) + '</div></div>';
      } else {
        newForm.classList.remove("hidden");
        const activeFirst = [...data.tokens].sort((a, b) => Number(Boolean(a.revokedAt)) - Number(Boolean(b.revokedAt)));
        document.getElementById("tokensList").innerHTML = activeFirst.length
          ? activeFirst.map((t) =>
              '<div class="list-row"><div class="item-main"><div class="item-title">' + esc(t.label) + (t.current ? ' <span class="pill accent">' + esc(tr("current")) + '</span>' : '') + (t.revokedAt ? ' <span class="pill">' + esc(tr("revoked")) + '</span>' : '') + '</div><div class="item-meta">' + esc(tr("lastUsed")) + ' ' + fmtTime(t.lastUsedAt) + '</div></div>' + (t.revokedAt ? '' : '<button type="button" class="danger sm" data-id="' + esc(t.id) + '" onclick="revokeToken(this.dataset.id)">' + esc(tr("revoke")) + '</button>') + '</div>'
            ).join("")
          : '<div class="empty"><div class="empty-desc">' + esc(tr("noTokens")) + '</div></div>';
      }
    }

    async function loadOverview() {
      const data = await api("/v1/account/overview");
      lastData = data;
      document.getElementById("loginView").classList.add("hidden");
      document.getElementById("dashboard").classList.remove("hidden");
      document.getElementById("signOutTop").classList.remove("hidden");
      switchTab(currentTab);
      renderData(data);
    }

    applyTheme();
    applyI18n();
    loadHealth();
    if (localStorage.getItem(KEY)) {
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
