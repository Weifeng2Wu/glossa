<div align="center">

# Glossa

**A local-first research workbench: read papers, manage references, write, check and publish.**

Glossa brings PDF reading, a reference library, LaTeX / Markdown / Typst writing, an Agent and Git into one desktop app. Everything lives in ordinary project files — `.bib`, `.md`, `.tex`, PDFs — so you keep your tools, your models and your data.

[![Desktop build](https://github.com/Weifeng2Wu/glossa/actions/workflows/desktop-build.yml/badge.svg)](https://github.com/Weifeng2Wu/glossa/actions/workflows/desktop-build.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/Weifeng2Wu/glossa?style=flat)](https://github.com/Weifeng2Wu/glossa)

[Download](https://github.com/Weifeng2Wu/glossa/releases/latest) · [Features](#features) · [Quick start](#quick-start) · [Privacy](#privacy-and-network-access) · [Build from source](#build-from-source)

**English** | [简体中文](README_zh.md) | [한국어](README_ko.md)

</div>

![Glossa in light and dark themes with inline Agent edit review](assets/readme/theme-preview.jpg)

## Features

### Read

- **PDF reading** with highlights, underlines, Markdown comments, find, outline and selection translation. Notes are saved beside the PDF as Markdown; the PDF itself is never modified.
- **Region capture**: drag over a figure or table (or press `C`) to save it as an image and insert it into your draft with its source already cited.
- **Literature notes**: one click turns a paper's highlights into `notes/<key>.md`, each passage cited with its page — ready to quote in a manuscript.

### Manage references

- **The library is your `.bib` files** — no database. PDFs anywhere in the project are identified in the background through Crossref, arXiv, OpenAlex, Semantic Scholar and PubMed.
- **Import** from Zotero, EndNote or Mendeley (BibTeX, RIS, CSL JSON, PubMed `.nbib`), including attached PDFs, with duplicates skipped. Or pull your Zotero library directly with its Web API (one way, keeping your local status and tags).
- **Organise and find**: reading status, tags, collections, saved searches, field queries such as `author:hinton year:2018-2020`, full-text search inside PDFs, and optional **semantic search** with an embeddings model you choose.
- **Stay current**: arXiv / OpenAlex feeds, the citation network of any paper with the sentences that cite it, retraction alerts and citation counts.
- **Keep it clean**: a health check lists duplicates, missing required fields, uncited entries and preprints that have since been published.
- The file tree and the library show the same papers: status dots and the same actions in both, with *Show in library* / *Show in file tree* links between them.

### Write

- **LaTeX** with automatic engine selection, compiler detection and SyncTeX; **Typst** with a one-click download of the official compiler; **Markdown** drafts with live preview, wiki links, backlinks and a knowledge graph.
- **Citations everywhere**: completion for `\cite{}` and `[@key]`; the Markdown preview shows them formatted in your chosen style.
- **Spelling and grammar**: offline English spell checking with quick fixes; grammar checks through a LanguageTool server you configure.
- Mind maps, Excalidraw drawings and academic posters (export to PPTX, SVG, PDF or images).

### Check and publish

- **Export Markdown** to HTML, PDF or LaTeX with citations formatted in APA, IEEE, Nature, Chicago or GB/T 7714 — or any `.csl` style in your project — and a bibliography of the works you cite. LaTeX export can fill your journal's template.
- **Manuscript check** before submission: dangling `\ref`s, unreferenced or uncaptioned figures and tables, missing image files, unknown citation keys, leftover TODOs, word and page limits, and anything that would break double-blind review. Includes a numbered inventory of figures, tables and equations.
- **Writing progress**: a word goal per document, words written each day, and a paragraph-by-paragraph comparison with any earlier commit.

### Sync and back up

- **Git** built in: changes, diffs, commits, push and pull, publishing to GitHub, and optional automatic backup commits.
- **R2 / S3 snapshots** to your own bucket, with history and restore. See [configuration and restore](docs/CLOUD_BACKUP.md).

### Work with an Agent

- Use the built-in **Glossa Agent** with an OpenAI-, Anthropic- or Gemini-compatible API, or connect **Claude Code, Codex, OpenCode or Antigravity** over ACP with their own accounts.
- Agent edits appear as inline diffs you accept or reject one by one, next to the source and the PDF.
- Add academic writing **Skills** (paper structure, polishing, submission format, reviewer responses) from a folder, ZIP, Markdown file or GitHub URL.

![Confirmation before connecting a local Agent through ACP](assets/readme/acp-connection.jpg)

Fourteen light and dark themes, adjustable fonts and keyboard shortcuts, split panes, a command palette (`Ctrl/Cmd+Shift+P`) and an integrated terminal round out the workspace. The interface is available in English, Chinese and Korean.

## Quick start

1. **Install.** Download the installer for your system from [GitHub Releases](https://github.com/Weifeng2Wu/glossa/releases/latest).

   On macOS, open the DMG and drag Glossa into Applications. The app is not yet signed or notarized, so macOS may say it is damaged. After confirming the download came from the official release, run:

   ```sh
   sudo xattr -dr com.apple.quarantine "/Applications/Glossa.app"
   open "/Applications/Glossa.app"
   ```

2. **Open a project folder** — a LaTeX, Markdown or Typst paper, or simply a folder of PDFs. Glossa detects your compilers and offers to install missing ones.
3. **Build your library.** Drop PDFs onto the window, or import from your reference manager via *Library → ⋯ → Import from Zotero, EndNote…*.
4. **Set up an Agent (optional).** Enter an API endpoint, model and key for the built-in Agent, or pick a local Agent in Settings.
5. **Write.** Cite with `Ctrl/Cmd+Shift+J`, compile with `Ctrl/Cmd+Shift+B`, check the manuscript with `Ctrl/Cmd+Alt+K` and export with `Ctrl/Cmd+Alt+E`. Commit and push when you want to save or sync.

## Privacy and network access

Your projects stay on your computer. Glossa goes online only for what you ask of it:

| What | Sent to | When |
| --- | --- | --- |
| Paper metadata | Crossref, arXiv, OpenAlex, Semantic Scholar, PubMed | Identifying PDFs and looking up references: identifiers or titles only, never PDF contents |
| Feeds, citation network, retraction checks | arXiv, OpenAlex, Semantic Scholar | When you open or run them |
| Grammar checks | Your LanguageTool server | Only after you set one up and run *Check grammar* |
| Semantic search | Your embeddings endpoint | Only after you set one up; titles, metadata and the start of indexed PDF text |
| Zotero sync | api.zotero.org | When you sync, with your API key from the system credential store |
| Agent, translation, backup | The providers you configure | When you use them |

Spell checking, full-text search, citation formatting and export run entirely offline.

## Self-hosted Cloudflare Sync (optional)

Sync your settings, shared Agent memory, feeds, and project files/PDFs across devices using **Cloudflare Workers + D1 + R2** (supports both single-token personal self-hosting and multi-user GitHub OAuth, with optional client-side AES-256-GCM end-to-end encryption):

[![Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Weifeng2Wu/glossa/tree/main/packages/sync-worker)

See [packages/sync-worker/README.md](packages/sync-worker/README.md) for D1 migration, single-token (`SYNC_TOKEN`), and multi-user GitHub OAuth setup instructions.

## Build from source

Requires Node.js 24, pnpm 11 and the Rust toolchain (plus the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your platform).

```sh
pnpm install
pnpm agent:setup     # fetch the pinned agent runtime
pnpm tauri:dev       # run the desktop app with hot reload
pnpm tauri:build     # build installers
```

Tests: `pnpm --filter @glossa/desktop test`, `pnpm agent:test` and `cargo test` in `apps/desktop/src-tauri`.

---

[MIT License](LICENSE) · [Third-party notices](packages/academic-agent/THIRD_PARTY_NOTICES.md) · [Agent logo attribution](apps/desktop/public/agent-logos/LICENSE.txt) · Citation styles from the [CSL project](apps/desktop/public/csl/README.md) (CC BY-SA 3.0)
