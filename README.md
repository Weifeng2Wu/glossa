<div align="center">

# Glossa

**A local-first research workbench: discover, read, cite, write and publish — in one desktop app.**

Glossa brings literature discovery, PDF reading, a reference library, LaTeX / Markdown / Typst writing, an Agent and sync into one place. Everything lives in ordinary project files — `.bib`, `.tex`, `.md`, PDFs — so you keep your tools, your models and your data.

[![Desktop build](https://github.com/Weifeng2Wu/glossa/actions/workflows/desktop-build.yml/badge.svg)](https://github.com/Weifeng2Wu/glossa/actions/workflows/desktop-build.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/Weifeng2Wu/glossa?style=flat)](https://github.com/Weifeng2Wu/glossa)

[Download](https://github.com/Weifeng2Wu/glossa/releases/latest) · [Features](#features) · [Quick start](#quick-start) · [Privacy](#privacy-and-network-access) · [Self-hosted sync](#self-hosted-sync-server) · [Build from source](#build-from-source)

**English** | [简体中文](README_zh.md) | [한국어](README_ko.md)

</div>

![A LaTeX manuscript in Glossa with its compiled PDF beside the source](assets/readme/latex-preview.jpg)

## Why Glossa

- **Your files are the database.** The library is your `.bib` files, notes are Markdown, PDF annotations sit beside the PDF. Git, LaTeX and any other tool see the same data.
- **Bring your own models.** Use the built-in Glossa Agent with any OpenAI-, Anthropic- or Gemini-compatible API, or connect Claude Code, Codex, OpenCode or Antigravity with their own accounts.
- **The whole loop in one window.** Find a paper, read and annotate it, cite it, compile, check the manuscript and export — without switching apps.
- **Private by default.** Projects stay on your computer; Glossa goes online only for what you ask of it, and sync can be end-to-end encrypted on a server you run.

## Features

### Discover and read

![Discovering recent EMNLP papers on long-document summarization](assets/readme/discover.jpg)

- **Literature discovery** across arXiv, top conferences (NeurIPS, ACL, CVPR, …) and all disciplines. Filter by venue, year and open access, translate titles, and save a search as a feed.
- **Batch add** selected papers to the library with tags and their open-access PDFs; copy BibTeX, or hand a paper to the Agent for an **AI quick read**.
- **PDF reading** with highlights, Markdown notes, region capture (cited figures for your draft) and selection translation. Notes are saved beside the PDF; the PDF itself is never modified.
- **Translation** works out of the box with Bilibili Index-Translate, or use DeepL, Google, Azure, Tencent, DeepLX or any OpenAI-compatible model with your own prompt and languages.

### Manage references

![The library panel next to the refs.bib file it reads](assets/readme/library-bib.jpg)

- **The library is your `.bib` files** — reading status is `readstatus`, tags are `keywords`. PDFs in the project are identified in the background through Crossref, arXiv, OpenAlex, Semantic Scholar and PubMed.
- **Import** from Zotero, EndNote or Mendeley (BibTeX, RIS, CSL JSON, `.nbib`), or pull a Zotero library through its Web API.
- **Find anything**: field queries such as `author:hinton year:2018-2020`, full-text search inside PDFs, saved searches, literature folders and optional semantic search.
- **Keep it healthy**: citation networks, retraction alerts, and a check for duplicates, missing fields, uncited entries and preprints that have since been published.

### Write

![A Markdown note with formatted citations, wiki links and backlinks](assets/readme/markdown-notes.jpg)

- **LaTeX** with automatic engine selection, SyncTeX and the compiled PDF beside the source. Glossa finds TeX Live and MiKTeX, installs a TinyTeX of its own, and installs missing packages without prompting.
- **Typst** with a one-click download of the official compiler, and **Markdown** with live preview, wiki links, backlinks and a knowledge graph.
- **Citations everywhere**: completion for `\cite{}` and `[@key]`, formatted in your chosen CSL style in the preview.
- **Spelling and grammar** (offline spell checking; grammar through your own LanguageTool server), plus mind maps, Excalidraw drawings and academic posters.

### Work with an Agent

![Themes, with an Agent edit shown as an inline diff to accept or reject](assets/readme/theme-preview.jpg)

- **Glossa Agent** runs on the model you configure; **ACP agents** (Claude Code, Codex, OpenCode, Antigravity) run with their own accounts, with a model picker in the composer.
- **Review every edit**: Agent changes appear as inline diffs you accept or reject one by one, next to the source and the PDF.
- **Shared memory**: global and per-project background that both Glossa Agent and ACP agents read, so you explain your project once.
- **Skills** for academic writing (paper structure, polishing, venue format checks, reviewer responses), added from a folder, ZIP, Markdown file or GitHub URL.

### Check, publish and sync

| | |
| --- | --- |
| **Export** | Markdown to HTML, PDF or LaTeX, with citations in APA, IEEE, Nature, Chicago, GB/T 7714 or any `.csl` in your project. LaTeX export can fill a venue's own template, and `.tex` manuscripts can be moved to another venue's template. |
| **Manuscript check** | Dangling `\ref`s, unreferenced or uncaptioned figures and tables, missing images, unknown citation keys, leftover TODOs, word and page limits, double-blind leaks — plus a numbered inventory of figures, tables and equations. |
| **Writing progress** | A word goal per document, words written each day, and a paragraph-by-paragraph comparison with any earlier commit. |
| **Cloud Sync** | Settings, shared memory, feeds and project files across devices. The **official server** gives 100 MB free, mainly for settings and memory; a **self-hosted server** has no quota by default (only your Cloudflare account's limits), which suits whole paper libraries and PDFs. |
| **Git and snapshots** | Changes, diffs, commits, push and pull, GitHub publishing and automatic backup commits; point-in-time snapshots to your own [R2 / S3 bucket](docs/CLOUD_BACKUP.md). |
| **Workspace** | A desk layout with split panes, a command palette, an integrated terminal, fourteen light and dark themes, and an interface in English, Chinese and Korean. |

## Quick start

1. **Download** the installer for macOS (`.dmg`), Windows (`-setup.exe`) or Linux (`.AppImage` / `.deb`) from [GitHub Releases](https://github.com/Weifeng2Wu/glossa/releases/latest).
2. **Open a folder** — a LaTeX, Markdown or Typst paper, or simply a folder of PDFs. Glossa detects your compilers and offers to install missing ones.
3. **Add papers** by dropping PDFs onto the window, importing from your reference manager, or using *Discover literature*.

Optionally connect a model for the Agent in *Settings → Agent*; translation works without any setup.

<details>
<summary>macOS says the app is damaged</summary>

The app is not yet signed or notarized. After confirming the download came from the official release, run:

```sh
sudo xattr -dr com.apple.quarantine "/Applications/Glossa.app"
open "/Applications/Glossa.app"
```

</details>

<details>
<summary>Keyboard shortcuts</summary>

| Action | Shortcut |
| --- | --- |
| Command palette | `Ctrl/Cmd+Shift+P` |
| Go to file or paper | `Ctrl/Cmd+P` |
| Insert citation | `Ctrl/Cmd+Shift+J` |
| Compile | `Ctrl/Cmd+Shift+B` |
| Check manuscript | `Ctrl/Cmd+Alt+K` |
| Export manuscript | `Ctrl/Cmd+Alt+E` |

All shortcuts can be changed in *Settings → Keyboard shortcuts*.

</details>

## Privacy and network access

Your projects stay on your computer. Glossa goes online only for what you ask of it:

| What | Sent to | What is sent |
| --- | --- | --- |
| Identifying PDFs, looking up references | Crossref, arXiv, OpenAlex, Semantic Scholar, PubMed | Identifiers or titles — never PDF contents |
| Literature discovery, feeds, citation network, retraction checks | arXiv, Crossref, OpenAlex, Semantic Scholar | Your search terms and filters; adding a paper downloads its open-access PDF |
| Translation | The service you choose (Bilibili Index-Translate by default) | Only the text you select or the titles you translate |
| AI quick read, Agent | The model you configure, or the ACP agent you connect | Your messages and the context you attach; for a quick read, the paper's title, authors, venue, link and abstract |
| Sub-agent delegation | The external ACP agents you enable | Delegated task instructions and shared memory, only after you enable multi-agent collaboration |
| Grammar checks | Your LanguageTool server | The text being checked, only after you set one up |
| Semantic search | Your embeddings endpoint | Titles, metadata and the start of indexed PDF text, only after you set one up |
| Zotero pull | api.zotero.org | Your API key, from the system credential store |
| Cloud Sync | The official server or your own | Settings, memory, feeds and project files. With a sync password they are encrypted on your device with AES-256-GCM, and the server stores only ciphertext (it can still tell when two files are identical). API keys are synced only with a sync password, always encrypted, and can be switched off |
| R2 / S3 snapshots | Your bucket | Project files |

Spell checking, full-text search, citation formatting and export run entirely offline. If you would rather no third party held your synced data, [run your own sync server](#self-hosted-sync-server).

## Self-hosted sync server

<img src="assets/readme/cloud-sync.jpg" alt="Cloud Sync settings with self-hosted and official modes" width="520" align="right">

The sync server runs on **Cloudflare Workers + D1 + R2** in your own account:

[![Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Weifeng2Wu/glossa/tree/main/packages/sync-worker)

- **Personal**: set one `SYNC_TOKEN` secret and enter the Worker URL and token in *Settings → Sync and backup → Cloud Sync*.
- **Multi-user**: sign in with GitHub OAuth, with isolated storage and optional per-user quotas.
- A web portal lets each user manage projects and devices, and an admin page shows the server's usage.

See [packages/sync-worker/README.md](packages/sync-worker/README.md) for migrations, secrets and upgrades.

<br clear="right">

## Build from source

Requires Node.js 24, pnpm 11 and the Rust toolchain, plus the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your platform.

```sh
pnpm install
pnpm agent:setup     # fetch the pinned agent runtime
pnpm tauri:dev       # run the desktop app with hot reload
pnpm tauri:build     # build installers
```

Tests: `pnpm --filter @glossa/desktop test`, `pnpm agent:test`, `pnpm --filter @glossa/sync-worker test` and `cargo test` in `apps/desktop/src-tauri`.

| Path | Contents |
| --- | --- |
| `apps/desktop` | The desktop app: Next.js frontend in `src/`, Rust backend in `src-tauri/` |
| `packages/academic-agent` | Glossa Agent runtime and bundled Skills |
| `packages/sync-worker` | Cloud Sync server and web portal |
| `docs/` | Design system and developer notes |

---

[MIT License](LICENSE) · [Third-party notices](packages/academic-agent/THIRD_PARTY_NOTICES.md) · [Agent logo attribution](apps/desktop/public/agent-logos/LICENSE.txt) · Citation styles from the [CSL project](apps/desktop/public/csl/README.md) (CC BY-SA 3.0)
