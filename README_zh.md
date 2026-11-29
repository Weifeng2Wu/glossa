<div align="center">

# Glossa

**本地优先的科研工作台：读论文、管文献、写稿件、查格式、发成果。**

Glossa 把 PDF 阅读、文献库、LaTeX / Markdown / Typst 写作、Agent 和 Git 放进同一个桌面应用。所有内容都是项目里的普通文件——`.bib`、`.md`、`.tex`、PDF——你可以继续使用熟悉的工具、自己的模型和自己的数据。

[![Desktop build](https://github.com/Weifeng2Wu/glossa/actions/workflows/desktop-build.yml/badge.svg)](https://github.com/Weifeng2Wu/glossa/actions/workflows/desktop-build.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/Weifeng2Wu/glossa?style=flat)](https://github.com/Weifeng2Wu/glossa)

[下载安装](https://github.com/Weifeng2Wu/glossa/releases/latest) · [功能](#功能) · [快速开始](#快速开始) · [隐私](#隐私与联网) · [从源码构建](#从源码构建)

[English](README.md) | **简体中文** | [한국어](README_ko.md)

</div>

![Glossa 浅色与深色主题，以及 Agent 原位修改审阅](assets/readme/theme-preview.jpg)

## 功能

### 阅读

- **PDF 阅读**：高亮、下划线、Markdown 批注、查找、目录和划词翻译。笔记以 Markdown 保存在 PDF 旁边，PDF 原文件不会被改写。
- **框选截图**：在图表上拖动框选（或按 `C`），保存为图片并插入稿件，自动附上出处引用。
- **文献笔记**：一键把一篇论文的高亮整理成 `notes/<key>.md`，每段摘录都带页码引用，可直接用于稿件。

### 管理文献

- **文献库就是你的 `.bib` 文件**，没有额外数据库。项目中任意位置的 PDF 会在后台通过 Crossref、arXiv、OpenAlex、Semantic Scholar 和 PubMed 自动识别。
- **导入**：支持 Zotero、EndNote、Mendeley 导出的 BibTeX、RIS、CSL JSON 和 PubMed `.nbib`，连同附带的 PDF 一起导入并自动去重；也可以通过 Web API 直接拉取 Zotero 文献库（单向同步，保留本地的阅读状态和标签）。
- **整理与检索**：阅读状态、标签、分组、保存的搜索，支持 `author:hinton year:2018-2020` 这样的字段检索、PDF 全文检索，以及可选的**语义检索**（使用你选择的 embedding 模型）。
- **跟踪前沿**：arXiv / OpenAlex 文献订阅、任意论文的引用网络及引用原句、撤稿提醒和被引次数。
- **保持整洁**：健康检查会列出重复条目、缺少必填字段的条目、未被引用的条目，以及已经正式发表的预印本。
- 文件树和文献库展示的是同一批论文：两边都有阅读状态点和相同的操作，并可通过「在文献库中显示」/「在文件树中显示」互相跳转。

### 写作

- **LaTeX**：自动选择编译引擎、检测编译器、SyncTeX 双向跳转；**Typst**：一键下载官方编译器；**Markdown**：实时预览、双链、反向链接和知识图谱。
- **引用随处可用**：`\cite{}` 和 `[@key]` 自动补全；Markdown 预览按你选择的格式显示排版后的引用。
- **拼写与语法**：离线英文拼写检查和快速修复；语法检查使用你配置的 LanguageTool 服务。
- 思维导图、Excalidraw 画板和学术海报（可导出 PPTX、SVG、PDF 或图片）。

### 检查与发表

- **导出 Markdown 稿件**为 HTML、PDF 或 LaTeX，引用按 APA、IEEE、Nature、Chicago、GB/T 7714 或项目中任意 `.csl` 样式排版，并附上所引文献的参考文献表；导出 LaTeX 时可以套用期刊模板。
- **投稿前检查**：悬空的 `\ref`、未被引用或缺少标题的图表、找不到的图片、未知的引用 key、遗留的 TODO、字数和页数限制，以及会破坏双盲评审的作者信息；附带图、表、公式的编号清单。
- **写作进度**：为每篇文档设字数目标，记录每天写了多少，并按段落与任意历史提交对比。

### 同步与备份

- 内置 **Git**：查看修改、比较差异、提交、推送与拉取、发布到 GitHub，可选定时自动备份。
- **R2 / S3 快照**：备份到你自己的存储桶，支持查看历史和恢复。详见[配置与恢复说明](docs/CLOUD_BACKUP.md)。

### 与 Agent 协作

- 为内置 **Glossa Agent** 配置 OpenAI、Anthropic 或 Gemini 兼容接口，或通过 ACP 连接 **Claude Code、Codex、OpenCode、Antigravity**，沿用它们自己的账户。
- Agent 的修改以原位差异显示在源码和 PDF 旁边，可以逐处接受或拒绝。
- 从文件夹、ZIP、Markdown 文件或 GitHub 链接导入学术写作 **Skills**（论文结构、语言润色、投稿格式、审稿回复）。

![通过 ACP 连接本地 Agent 前的确认弹窗](assets/readme/acp-connection.jpg)

此外还有 14 套浅色和深色主题、可调整的字体和快捷键、分栏布局、命令面板（`Ctrl/Cmd+Shift+P`）和内置终端。界面支持中文、英文和韩文。

## 快速开始

1. **安装**：从 [GitHub Releases](https://github.com/Weifeng2Wu/glossa/releases/latest) 下载适合你系统的安装包。

   macOS 上打开 DMG，将 Glossa 拖入“应用程序”。当前版本尚未签名和公证，macOS 可能提示“应用已损坏”。确认安装包来自官方 Release 后，在终端执行：

   ```sh
   sudo xattr -dr com.apple.quarantine "/Applications/Glossa.app"
   open "/Applications/Glossa.app"
   ```

2. **打开项目文件夹**：可以是 LaTeX、Markdown 或 Typst 论文，也可以只是一个放 PDF 的文件夹。Glossa 会检测编译器，缺少时提示安装。
3. **建立文献库**：把 PDF 拖进窗口，或通过「文献库 → ⋯ → 从 Zotero、EndNote 等导入…」导入已有文献。
4. **配置 Agent（可选）**：为内置 Agent 填写服务地址、模型和 API Key，或在设置中选择本地 Agent。
5. **开始写作**：`Ctrl/Cmd+Shift+J` 插入引用，`Ctrl/Cmd+Shift+B` 编译，`Ctrl/Cmd+Alt+K` 检查稿件，`Ctrl/Cmd+Alt+E` 导出。需要保存或同步时，通过 Git 提交并推送。

## 隐私与联网

项目文件始终保存在你的电脑上。Glossa 只在你使用相应功能时联网：

| 内容 | 发送到 | 时机 |
| --- | --- | --- |
| 论文元数据 | Crossref、arXiv、OpenAlex、Semantic Scholar、PubMed | 识别 PDF 和查询文献时，仅发送编号或标题，从不上传 PDF 内容 |
| 订阅、引用网络、撤稿检查 | arXiv、OpenAlex、Semantic Scholar | 打开或运行这些功能时 |
| 语法检查 | 你配置的 LanguageTool 服务 | 配置后，手动运行「检查语法」时 |
| 语义检索 | 你配置的 embedding 服务 | 配置后搜索时；发送标题、元数据和已索引 PDF 正文的开头 |
| Zotero 同步 | api.zotero.org | 同步时，API Key 保存在系统凭据库中 |
| Agent、翻译、备份 | 你配置的服务商 | 使用时 |

拼写检查、全文检索、引用排版和导出完全离线运行。

## 从源码构建

需要 Node.js 24、pnpm 11 和 Rust 工具链（以及对应平台的 [Tauri 依赖](https://tauri.app/start/prerequisites/)）。

```sh
pnpm install
pnpm agent:setup     # 获取固定版本的 Agent 运行时
pnpm tauri:dev       # 以热重载方式运行桌面应用
pnpm tauri:build     # 构建安装包
```

测试：`pnpm --filter @glossa/desktop test`、`pnpm agent:test`，以及在 `apps/desktop/src-tauri` 中运行 `cargo test`。

---

[MIT 许可证](LICENSE) · [第三方声明](packages/academic-agent/THIRD_PARTY_NOTICES.md) · [Agent 图标来源](apps/desktop/public/agent-logos/LICENSE.txt) · 引用样式来自 [CSL 项目](apps/desktop/public/csl/README.md)（CC BY-SA 3.0）
