# Glossa Sync Worker (Cloudflare Workers + D1 + R2)

Lightweight, local-first sync backend for [Glossa](https://github.com/Weifeng2Wu/glossa) built on **Cloudflare Workers**, **D1**, and **R2**.

Supports **both**:
- **Mode A — Self-Hosted Single Token**: Deploy to your own Cloudflare account, set one `SYNC_TOKEN` secret, and sync all your devices for free.
- **Mode B — Multi-User Hosted (GitHub OAuth)**: Set `GITHUB_CLIENT_ID` & `GITHUB_CLIENT_SECRET` to let multiple users sign in with GitHub, receive isolated per-user D1/R2 namespaces, and enforce per-user storage quotas.
- **Hybrid (`AUTH_MODE="auto"`)**: Supports both simultaneously.
- **Optional Client-Side E2EE**: When the user enters a Sync Passphrase in Glossa, all settings, shared memories, API keys, and project file blobs are encrypted locally with AES-256-GCM (PBKDF2-SHA256) before upload. Cloudflare D1 and R2 only store ciphertext.
- **Web portal**: `/` (sign-in), `/account` (projects, devices, data & privacy) and `/admin` (server overview). It is a React single-page app in `web/`, built with Vite and served by Workers Static Assets; only `/v1/*` runs the worker.

## One-Click Deploy to Cloudflare Workers

[![Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Weifeng2Wu/glossa/tree/main/packages/sync-worker)

After clicking **Deploy to Cloudflare Workers**:
1. Create a D1 database named `glossa-sync` and an R2 bucket named `glossa-sync-blobs` (or let Wrangler bind them), then apply the migration:
   ```bash
   pnpm --filter @glossa/sync-worker db:migrate:remote
   ```
2. Set your secret(s):
   - **Mode A (Personal Self-Hosted)**:
     ```bash
     cd packages/sync-worker
     npx wrangler secret put SYNC_TOKEN
     ```
     Paste any strong random string (e.g. `openssl rand -hex 32`), then enter your Worker URL (`https://glossa-sync.<your-subdomain>.workers.dev`) and that `SYNC_TOKEN` in **Glossa → Settings → Sync → Cloudflare Sync (Self-hosted)**.
   - **Mode B (Multi-User GitHub OAuth)**:
     Create a GitHub OAuth App with callback URL `https://<your-worker-domain>/v1/auth/github/callback`, then set:
     ```bash
     cd packages/sync-worker
     npx wrangler secret put GITHUB_CLIENT_ID
     npx wrangler secret put GITHUB_CLIENT_SECRET
     npx wrangler secret put SESSION_SECRET
     ```
     Optionally set `"AUTH_MODE": "multi"` in `wrangler.jsonc` if you want to disable single-token login.

## Manual CLI Deployment

```bash
cd packages/sync-worker
npx wrangler d1 create glossa-sync
# Copy the returned database_id into wrangler.jsonc
npx wrangler r2 bucket create glossa-sync-blobs
npx wrangler d1 migrations apply glossa-sync --remote
npx wrangler secret put SYNC_TOKEN
npx wrangler deploy   # runs `pnpm run build:web` first (see "build" in wrangler.jsonc)
```

## Developing the portal

```bash
cd packages/sync-worker
pnpm db:migrate:local
pnpm dev          # wrangler dev: API and built portal on http://127.0.0.1:8787
pnpm dev:web      # Vite with hot reload on http://localhost:5173, proxying /v1 to wrangler dev
pnpm typecheck    # worker and portal
pnpm test
```

The portal's security headers (a strict CSP with no inline scripts or styles) live in
`web/public/_headers`. Its strings are in `web/src/i18n/{en,zh,ko}.ts`; Chinese and Korean
are type-checked against English, so a missing key fails `pnpm typecheck`.

## Upgrading

Apply new migrations before deploying a new version, or KV pulls fail on the missing
`seq` column:

```bash
pnpm --filter @glossa/sync-worker db:migrate:remote
```

Blobs that no project manifest references any more are deleted 24 hours after upload
(one hour when a project is removed from the portal), so they stop counting against the quota.

Since the portal became a static app, `GET /` with `Accept: text/html` is answered by the
assets, and the GitHub callback redirects to `/auth/done` with the result in the URL
fragment instead of rendering a page. Deploy the worker and its assets together.

## API Overview

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/v1/health` | Public | Service status, auth mode (`single`/`multi`/`hybrid`), capabilities |
| `GET` | `/v1/auth/github/start` | Public | Starts GitHub OAuth sign-in (Mode B) |
| `GET` | `/v1/auth/github/callback` | Public | Exchanges the OAuth code, issues a personal `glossa_...` sync token and redirects to `/auth/done#…` (the token travels in the fragment, never in a request) |
| `GET` | `/v1/auth/me` | Bearer | Current user identity and R2 storage quota usage |
| `POST` | `/v1/auth/tokens` | Bearer (Multi) | Mint an additional personal sync token |
| `GET` | `/v1/sync/kv?since=<cursor>` | Bearer | Pull settings, shared memories, and feeds changed after `cursor` (server-assigned sequence, not a timestamp); repeat while `hasMore` is true |
| `POST` | `/v1/sync/kv` | Bearer | Push settings/memory updates with LWW (`updatedAt`) conflict detection |
| `GET` | `/v1/sync/projects` | Bearer | List synced projects and quota usage |
| `GET` | `/v1/sync/projects/:id/manifest` | Bearer | Pull latest file manifest for a project |
| `POST` | `/v1/sync/projects/:id/manifest` | Bearer | Commit updated manifest (optimistic concurrency via `baseRevision`) |
| `POST` | `/v1/sync/projects/:id/diff` | Bearer | Return SHA-256 hashes missing from R2 |
| `PUT` | `/v1/sync/blobs/:hash` | Bearer | Stream content-addressed blob into R2 (requires `Content-Length`; R2 verifies the SHA-256; deduplicated + quota-checked) |
| `GET` | `/v1/sync/blobs/:hash` | Bearer | Stream blob directly from R2 |
