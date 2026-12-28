<div align="center">

# Glossa

**本地优先的科研工作台：发现、阅读、引用、写作、发表，都在一个桌面应用里。**

Glossa 把文献发现、PDF 阅读、文献库、LaTeX / Markdown / Typst 写作、Agent 和同步放进同一个地方。所有内容都是项目里的普通文件——`.bib`、`.tex`、`.md`、PDF——你可以继续使用熟悉的工具、自己的模型和自己的数据。

[![Desktop build](https://github.com/Weifeng2Wu/glossa/actions/workflows/desktop-build.yml/badge.svg)](https://github.com/Weifeng2Wu/glossa/actions/workflows/desktop-build.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/Weifeng2Wu/glossa?style=flat)](https://github.com/Weifeng2Wu/glossa)

[下载安装](https://github.com/Weifeng2Wu/glossa/releases/latest) · [功能](#功能) · [快速开始](#快速开始) · [隐私](#隐私与联网) · [自建同步](#自建同步服务器) · [从源码构建](#从源码构建)

[English](README.md) | **简体中文** | [한국어](README_ko.md)

</div>

![在 Glossa 中编写 LaTeX 稿件，编译后的 PDF 显示在源码旁](assets/readme/latex-preview.jpg)

## 为什么选择 Glossa

- **文件就是数据库。** 文献库就是你的 `.bib` 文件，笔记是 Markdown，PDF 批注保存在 PDF 旁边。Git、LaTeX 和其他工具看到的是同一份数据。
- **模型由你决定。** 内置的 Glossa Agent 可接入任何 OpenAI、Anthropic 或 Gemini 兼容的 API；也可以连接 Claude Code、Codex、OpenCode 或 Antigravity，使用它们自己的账户。
- **一个窗口走完全程。** 找论文、读论文、批注、引用、编译、检查稿件、导出——不用来回切换应用。
- **默认保护隐私。** 项目留在你的电脑上；Glossa 只在你要求时联网，同步可以端到端加密，并运行在你自己的服务器上。

## 功能

### 发现与阅读

![检索近期 EMNLP 中关于长文档摘要的论文](assets/readme/discover.jpg)

- **文献发现**：覆盖 arXiv、顶级会议（NeurIPS、ACL、CVPR……）和全学科。可按会议、年份、开放获取筛选，翻译标题，并把检索保存为订阅。
- **批量加入**：把选中的论文连同标签和开放获取 PDF 一起加入文献库；也可以复制 BibTeX，或把论文交给 Agent 做 **AI 速读**。
- **PDF 阅读**：高亮、Markdown 笔记、区域截图（插入草稿时自动带上引用）、划词翻译。笔记保存在 PDF 旁边，不会改动 PDF 本身。
- **翻译**：默认使用 Bilibili Index-Translate，无需任何配置；也可以改用 DeepL、Google、Azure、腾讯、DeepLX，或任何 OpenAI 兼容模型，提示词和语言都能自定义。

### 管理文献

![文献库面板与它读取的 refs.bib 并排显示](assets/readme/library-bib.jpg)

- **文献库就是你的 `.bib` 文件**——阅读状态是 `readstatus` 字段，标签是 `keywords` 字段。项目中的 PDF 会在后台通过 Crossref、arXiv、OpenAlex、Semantic Scholar 和 PubMed 自动识别。
- **导入**：支持从 Zotero、EndNote、Mendeley 导入（BibTeX、RIS、CSL JSON、`.nbib`），也可以通过 Web API 拉取 Zotero 文献库。
- **随时找到**：支持 `author:hinton year:2018-2020` 这样的字段检索、PDF 全文检索、保存的检索、文献文件夹，以及可选的语义检索。
- **保持整洁**：引用网络、撤稿提醒，以及重复条目、缺失字段、未被引用的条目、已正式发表的预印本检查。

### 写作

![Markdown 笔记中的格式化引用、双向链接和反向链接](assets/readme/markdown-notes.jpg)

- **LaTeX**：自动选择编译引擎，支持 SyncTeX，编译后的 PDF 显示在源码旁。Glossa 会自动找到 TeX Live 和 MiKTeX，能自行安装一份 TinyTeX，缺少的宏包会静默安装。
- **Typst** 一键下载官方编译器；**Markdown** 支持实时预览、双向链接、反向链接和知识图谱。
- **处处可引用**：`\cite{}` 和 `[@key]` 都有补全，预览中按你选择的 CSL 样式格式化。
- **拼写与语法**：离线拼写检查，语法检查通过你自己的 LanguageTool 服务器完成。此外还有思维导图、Excalidraw 画板和学术海报。

### 与 Agent 协作

![多套主题，以及以内联 diff 呈现、可逐条接受或拒绝的 Agent 修改](assets/readme/theme-preview.jpg)

- **Glossa Agent** 使用你配置的模型；**ACP Agent**（Claude Code、Codex、OpenCode、Antigravity）使用它们自己的账户，并可在输入框中切换模型。
- **逐条审阅修改**：Agent 的修改以内联 diff 显示在源码和 PDF 旁边，你可以逐条接受或拒绝。
- **共享记忆**：全局与项目两级背景信息，Glossa Agent 和 ACP Agent 都会读取——项目只需介绍一次。
- **Skills**：学术写作相关的技能（论文结构、润色、会议格式检查、审稿回复），可从文件夹、ZIP、Markdown 文件或 GitHub 链接添加。

### 检查、发表与同步

| | |
| --- | --- |
| **导出** | Markdown 导出为 HTML、PDF 或 LaTeX，引用格式可选 APA、IEEE、Nature、Chicago、GB/T 7714，或项目中的任意 `.csl`。LaTeX 导出可以直接套用会议自己的模板，`.tex` 稿件也能换到另一家会议的模板。 |
| **稿件检查** | 悬空的 `\ref`、未引用或缺少标题的图表、缺失的图片、未知的引用键、残留的 TODO、字数与页数限制、双盲泄露——另附图、表、公式的编号清单。 |
| **写作进度** | 每篇文档的字数目标、每天写了多少字，以及与任意历史提交的逐段对比。 |
| **云同步** | 在多台设备间同步偏好设置、共享记忆、文献订阅和项目文件。**官方服务器**提供 100 MB 免费空间，主要用于设置和记忆；**自建服务器**默认不设配额（只受你自己 Cloudflare 账户的用量约束），适合同步整个论文库和 PDF。 |
| **Git 与快照** | 查看改动与 diff、提交、推送与拉取、发布到 GitHub、自动备份提交；也可以把项目快照备份到你自己的 [R2 / S3 存储桶](docs/CLOUD_BACKUP.md)。 |
| **工作区** | 书桌式布局，支持分屏、命令面板、内置终端、十四套浅色与深色主题，界面提供中文、英文和韩文。 |

## 快速开始

1. **下载**：从 [GitHub Releases](https://github.com/Weifeng2Wu/glossa/releases/latest) 下载对应系统的安装包——macOS（`.dmg`）、Windows（`-setup.exe`）或 Linux（`.AppImage` / `.deb`）。
2. **打开文件夹**：可以是 LaTeX、Markdown 或 Typst 论文，也可以只是一个放 PDF 的文件夹。Glossa 会检测编译器，缺少时会提示安装。
3. **添加论文**：把 PDF 拖进窗口，从文献管理软件导入，或使用「检索文献」。

如需使用 Agent，可在「设置 → Agent」中连接模型；翻译无需任何配置即可使用。

<details>
<summary>macOS 提示应用已损坏</summary>

应用目前还没有签名和公证。确认安装包来自官方发布页后，运行：

```sh
sudo xattr -dr com.apple.quarantine "/Applications/Glossa.app"
open "/Applications/Glossa.app"
```

</details>

<details>
<summary>常用快捷键</summary>

| 操作 | 快捷键 |
| --- | --- |
| 命令面板 | `Ctrl/Cmd+Shift+P` |
| 转到文件或论文 | `Ctrl/Cmd+P` |
| 插入引用 | `Ctrl/Cmd+Shift+J` |
| 编译 | `Ctrl/Cmd+Shift+B` |
| 检查稿件 | `Ctrl/Cmd+Alt+K` |
| 导出稿件 | `Ctrl/Cmd+Alt+E` |

所有快捷键都可以在「设置 → 快捷键」中修改。

</details>

## 隐私与联网

你的项目留在你的电脑上。Glossa 只在你要求时联网：

| 用途 | 发送给 | 发送内容 |
| --- | --- | --- |
| 识别 PDF、查询参考文献 | Crossref、arXiv、OpenAlex、Semantic Scholar、PubMed | 标识符或标题——从不发送 PDF 内容 |
| 文献发现、订阅、引用网络、撤稿检查 | arXiv、Crossref、OpenAlex、Semantic Scholar | 你的检索词和筛选条件；加入论文时会下载它的开放获取 PDF |
| 翻译 | 你选择的服务（默认 Bilibili Index-Translate） | 仅你选中的文字或要翻译的标题 |
| AI 速读、Agent | 你配置的模型，或你连接的 ACP Agent | 你的消息和你附上的上下文；AI 速读会发送论文的标题、作者、出处、链接和摘要 |
| 子 Agent 委派 | 你启用的外部 Agent | 委派的任务内容与共享记忆，仅在你开启多 Agent 协作后 |
| 语法检查 | 你的 LanguageTool 服务器 | 被检查的文字，仅在你配置之后 |
| 语义检索 | 你的嵌入模型端点 | 标题、元数据和已索引 PDF 的开头部分，仅在你配置之后 |
| Zotero 拉取 | api.zotero.org | 你的 API Key（保存在系统凭据库中） |
| 云同步 | 官方服务器或你自己的服务器 | 偏好设置、记忆、订阅和项目文件。设置同步密码后，这些数据会在本机用 AES-256-GCM 加密，服务端只保存密文（但仍能判断两个文件是否相同）。API 密钥仅在设置同步密码后加密同步，可单独关闭 |
| R2 / S3 快照 | 你的存储桶 | 项目文件 |

拼写检查、全文检索、引用格式化和导出完全离线运行。如果你不希望同步数据由任何第三方保管，可以[自建同步服务器](#自建同步服务器)。

## 自建同步服务器

<img src="assets/readme/cloud-sync.jpg" alt="云同步设置，可选自建或官方托管" width="520" align="right">

同步服务器运行在你自己账户下的 **Cloudflare Workers + D1 + R2** 上：

[![Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Weifeng2Wu/glossa/tree/main/packages/sync-worker)

- **个人使用**：设置一个 `SYNC_TOKEN` 密钥，然后在「设置 → 同步与备份 → 云同步」中填入 Worker 地址和令牌。
- **多人使用**：通过 GitHub OAuth 登录，每个用户的存储相互隔离，可选按用户设置配额。
- 每个用户可以在网页门户里管理项目和设备，管理员页面显示服务器的用量。

数据库迁移、密钥配置和升级方法见 [packages/sync-worker/README.md](packages/sync-worker/README.md)。

<br clear="right">

## 从源码构建

需要 Node.js 24、pnpm 11 和 Rust 工具链，以及对应平台的 [Tauri 依赖](https://tauri.app/start/prerequisites/)。

```sh
pnpm install
pnpm agent:setup     # 获取固定版本的 Agent 运行时
pnpm tauri:dev       # 以热重载方式运行桌面应用
pnpm tauri:build     # 构建安装包
```

测试：`pnpm --filter @glossa/desktop test`、`pnpm agent:test`、`pnpm --filter @glossa/sync-worker test`，以及在 `apps/desktop/src-tauri` 中运行 `cargo test`。

| 路径 | 内容 |
| --- | --- |
| `apps/desktop` | 桌面应用：`src/` 是 Next.js 前端，`src-tauri/` 是 Rust 后端 |
| `packages/academic-agent` | Glossa Agent 运行时和内置 Skills |
| `packages/sync-worker` | 云同步服务器与网页门户 |
| `docs/` | 设计规范和开发文档 |

---

[MIT 许可证](LICENSE) · [第三方声明](packages/academic-agent/THIRD_PARTY_NOTICES.md) · [Agent 图标来源](apps/desktop/public/agent-logos/LICENSE.txt) · 引用样式来自 [CSL 项目](apps/desktop/public/csl/README.md)（CC BY-SA 3.0）
