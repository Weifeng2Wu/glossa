<div align="center">

# Glossa

**로컬 우선 연구 워크벤치: 문헌 탐색, 읽기, 인용, 작성, 발표를 하나의 데스크톱 앱에서.**

Glossa는 문헌 탐색, PDF 읽기, 참고문헌 라이브러리, LaTeX / Markdown / Typst 작성, Agent, 동기화를 한곳에 모았습니다. 모든 내용은 `.bib`, `.tex`, `.md`, PDF 같은 일반 프로젝트 파일로 저장되므로 익숙한 도구와 모델, 데이터를 그대로 사용할 수 있습니다.

[![Desktop build](https://github.com/Weifeng2Wu/glossa/actions/workflows/desktop-build.yml/badge.svg)](https://github.com/Weifeng2Wu/glossa/actions/workflows/desktop-build.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/Weifeng2Wu/glossa?style=flat)](https://github.com/Weifeng2Wu/glossa)

[다운로드](https://github.com/Weifeng2Wu/glossa/releases/latest) · [기능](#기능) · [시작하기](#시작하기) · [개인정보](#개인정보와-네트워크-접근) · [자체 호스팅 동기화](#자체-호스팅-동기화-서버) · [소스에서 빌드](#소스에서-빌드)

[English](README.md) | [简体中文](README_zh.md) | **한국어**

</div>

![Glossa에서 LaTeX 원고를 작성하고 컴파일된 PDF를 소스 옆에 표시한 모습](assets/readme/latex-preview.jpg)

## 왜 Glossa인가

- **파일이 곧 데이터베이스입니다.** 라이브러리는 `.bib` 파일이고, 노트는 Markdown이며, PDF 주석은 PDF 옆에 저장됩니다. Git, LaTeX 등 다른 도구도 같은 데이터를 봅니다.
- **모델은 직접 고릅니다.** 내장 Glossa Agent는 OpenAI, Anthropic, Gemini 호환 API를 사용할 수 있고, Claude Code, Codex, OpenCode, Antigravity를 각자의 계정으로 연결할 수도 있습니다.
- **한 창에서 처음부터 끝까지.** 논문을 찾고, 읽고, 주석을 달고, 인용하고, 컴파일하고, 원고를 점검하고, 내보내기까지 앱을 바꿀 필요가 없습니다.
- **기본적으로 비공개입니다.** 프로젝트는 내 컴퓨터에 남습니다. Glossa는 요청한 작업에만 인터넷을 사용하며, 동기화는 직접 운영하는 서버에서 종단 간 암호화할 수 있습니다.

## 기능

### 탐색과 읽기

![최근 EMNLP 논문 중 장문 요약 관련 논문을 탐색하는 모습](assets/readme/discover.jpg)

- **문헌 탐색**: arXiv, 주요 학회(NeurIPS, ACL, CVPR 등), 전체 분야를 검색합니다. 학회, 연도, 오픈 액세스로 필터링하고, 제목을 번역하고, 검색을 구독으로 저장할 수 있습니다.
- **일괄 추가**: 선택한 논문을 태그와 오픈 액세스 PDF와 함께 라이브러리에 추가합니다. BibTeX를 복사하거나 Agent에게 **AI 빠른 읽기**를 맡길 수도 있습니다.
- **PDF 읽기**: 하이라이트, Markdown 노트, 영역 캡처(출처가 인용된 그림을 원고에 삽입), 선택 영역 번역. 노트는 PDF 옆에 저장되며 PDF 자체는 수정하지 않습니다.
- **번역**: 기본값인 Bilibili Index-Translate는 설정 없이 바로 쓸 수 있습니다. DeepL, Google, Azure, Tencent, DeepLX, 또는 프롬프트와 언어를 직접 정하는 OpenAI 호환 모델도 사용할 수 있습니다.

### 참고문헌 관리

![라이브러리 패널과 그 데이터인 refs.bib 파일을 나란히 표시한 모습](assets/readme/library-bib.jpg)

- **라이브러리는 `.bib` 파일 그 자체입니다.** 읽기 상태는 `readstatus`, 태그는 `keywords` 필드입니다. 프로젝트의 PDF는 Crossref, arXiv, OpenAlex, Semantic Scholar, PubMed를 통해 백그라운드에서 식별됩니다.
- **가져오기**: Zotero, EndNote, Mendeley(BibTeX, RIS, CSL JSON, `.nbib`)에서 가져오거나 Web API로 Zotero 라이브러리를 불러옵니다.
- **무엇이든 찾기**: `author:hinton year:2018-2020` 같은 필드 검색, PDF 전문 검색, 저장된 검색, 문헌 폴더, 선택형 의미 검색.
- **깔끔하게 유지**: 인용 네트워크, 철회 알림, 그리고 중복 항목, 누락된 필드, 인용되지 않은 항목, 정식 출판된 프리프린트 점검.

### 작성

![형식이 적용된 인용, 위키 링크, 백링크가 있는 Markdown 노트](assets/readme/markdown-notes.jpg)

- **LaTeX**: 엔진 자동 선택, SyncTeX, 소스 옆에 컴파일된 PDF 표시. TeX Live와 MiKTeX를 자동으로 찾고, 자체 TinyTeX를 설치할 수 있으며, 없는 패키지는 묻지 않고 설치합니다.
- **Typst**는 공식 컴파일러를 클릭 한 번으로 내려받고, **Markdown**은 실시간 미리보기, 위키 링크, 백링크, 지식 그래프를 지원합니다.
- **어디서나 인용**: `\cite{}`와 `[@key]` 자동 완성, 미리보기에서는 선택한 CSL 스타일로 표시됩니다.
- **맞춤법과 문법**: 오프라인 맞춤법 검사, 직접 설정한 LanguageTool 서버를 통한 문법 검사. 마인드맵, Excalidraw 드로잉, 학술 포스터도 지원합니다.

### Agent와 함께 작업

![여러 테마와, 하나씩 수락하거나 거절할 수 있는 인라인 diff 형태의 Agent 수정](assets/readme/theme-preview.jpg)

- **Glossa Agent**는 설정한 모델로 동작하고, **ACP Agent**(Claude Code, Codex, OpenCode, Antigravity)는 각자의 계정으로 동작하며 입력창에서 모델을 고를 수 있습니다.
- **모든 수정 검토**: Agent의 수정은 소스와 PDF 옆에 인라인 diff로 표시되며 하나씩 수락하거나 거절할 수 있습니다.
- **공유 메모리**: 전역 및 프로젝트별 배경 정보를 Glossa Agent와 ACP Agent가 함께 읽으므로 프로젝트를 한 번만 설명하면 됩니다.
- **Skills**: 학술 작성을 위한 Skill(논문 구조, 다듬기, 학회 형식 점검, 리뷰어 답변)을 폴더, ZIP, Markdown 파일, GitHub URL에서 추가합니다.

### 점검, 발표, 동기화

| | |
| --- | --- |
| **내보내기** | Markdown을 HTML, PDF, LaTeX로 내보내며, 인용은 APA, IEEE, Nature, Chicago, GB/T 7714 또는 프로젝트의 `.csl` 스타일로 표시됩니다. LaTeX 내보내기는 학회 템플릿을 그대로 채울 수 있고, `.tex` 원고를 다른 학회 템플릿으로 옮길 수도 있습니다. |
| **원고 점검** | 끊긴 `\ref`, 참조되지 않았거나 캡션이 없는 그림과 표, 없는 이미지, 알 수 없는 인용 키, 남은 TODO, 단어 수와 페이지 제한, 이중 맹검 위반, 그리고 그림·표·수식 번호 목록. |
| **작성 진행** | 문서별 단어 목표, 날마다 쓴 단어 수, 이전 커밋과의 문단별 비교. |
| **클라우드 동기화** | 설정, 공유 메모리, 구독, 프로젝트 파일을 여러 기기에서 동기화합니다. **공식 서버**는 주로 설정과 메모리용으로 100 MB를 무료로 제공하고, **자체 호스팅 서버**는 기본적으로 할당량이 없어(본인 Cloudflare 계정 한도만 적용) 논문 라이브러리 전체와 PDF에 적합합니다. |
| **Git과 스냅샷** | 변경 사항과 diff, 커밋, 푸시와 풀, GitHub 게시, 자동 백업 커밋. 본인의 [R2 / S3 버킷](docs/CLOUD_BACKUP.md)에 특정 시점 스냅샷을 저장할 수도 있습니다. |
| **작업 공간** | 데스크 레이아웃, 화면 분할, 명령 팔레트, 내장 터미널, 밝은 테마와 어두운 테마 14종, 한국어·영어·중국어 인터페이스. |

## 시작하기

1. [GitHub Releases](https://github.com/Weifeng2Wu/glossa/releases/latest)에서 macOS(`.dmg`), Windows(`-setup.exe`), Linux(`.AppImage` / `.deb`)용 설치 파일을 **내려받습니다**.
2. **폴더를 엽니다.** LaTeX, Markdown, Typst 논문이나 PDF만 있는 폴더도 됩니다. Glossa가 컴파일러를 감지하고 없으면 설치를 제안합니다.
3. PDF를 창에 끌어 놓거나, 참고문헌 관리자에서 가져오거나, *문헌 탐색*을 사용해 **논문을 추가합니다**.

Agent를 쓰려면 *설정 → Agent*에서 모델을 연결하세요. 번역은 설정 없이 바로 사용할 수 있습니다.

<details>
<summary>macOS에서 앱이 손상되었다고 표시될 때</summary>

앱은 아직 서명 및 공증되지 않았습니다. 공식 릴리스에서 내려받은 것을 확인한 뒤 다음을 실행하세요.

```sh
sudo xattr -dr com.apple.quarantine "/Applications/Glossa.app"
open "/Applications/Glossa.app"
```

</details>

<details>
<summary>키보드 단축키</summary>

| 동작 | 단축키 |
| --- | --- |
| 명령 팔레트 | `Ctrl/Cmd+Shift+P` |
| 파일 또는 논문으로 이동 | `Ctrl/Cmd+P` |
| 인용 삽입 | `Ctrl/Cmd+Shift+J` |
| 컴파일 | `Ctrl/Cmd+Shift+B` |
| 원고 점검 | `Ctrl/Cmd+Alt+K` |
| 원고 내보내기 | `Ctrl/Cmd+Alt+E` |

모든 단축키는 *설정 → 키보드 단축키*에서 바꿀 수 있습니다.

</details>

## 개인정보와 네트워크 접근

프로젝트는 내 컴퓨터에 남습니다. Glossa는 요청한 작업에만 인터넷을 사용합니다.

| 용도 | 보내는 곳 | 보내는 내용 |
| --- | --- | --- |
| PDF 식별, 참고문헌 조회 | Crossref, arXiv, OpenAlex, Semantic Scholar, PubMed | 식별자나 제목만 보내며 PDF 내용은 보내지 않습니다 |
| 문헌 탐색, 구독, 인용 네트워크, 철회 점검 | arXiv, Crossref, OpenAlex, Semantic Scholar | 검색어와 필터. 논문을 추가하면 오픈 액세스 PDF를 내려받습니다 |
| 번역 | 선택한 서비스(기본값 Bilibili Index-Translate) | 선택한 텍스트나 번역할 제목만 |
| AI 빠른 읽기, Agent | 설정한 모델 또는 연결한 ACP Agent | 메시지와 첨부한 맥락. 빠른 읽기는 논문의 제목, 저자, 게재처, 링크, 초록을 보냅니다 |
| 서브 Agent 위임 | 사용자가 활성화한 외부 Agent | 위임된 작업 내용과 공유 메모리(다중 Agent 협업을 켠 뒤에만) |
| 문법 검사 | 내 LanguageTool 서버 | 검사할 텍스트(설정한 뒤에만) |
| 의미 검색 | 내 임베딩 엔드포인트 | 제목, 메타데이터, 색인된 PDF 텍스트의 앞부분(설정한 뒤에만) |
| Zotero 가져오기 | api.zotero.org | 시스템 자격 증명 저장소에 보관된 API 키 |
| 클라우드 동기화 | 공식 서버 또는 내 서버 | 설정, 메모리, 구독, 프로젝트 파일. 동기화 비밀번호를 설정하면 기기에서 AES-256-GCM으로 암호화되어 서버에는 암호문만 저장됩니다(두 파일이 같은지는 서버가 알 수 있습니다) |
| R2 / S3 스냅샷 | 내 버킷 | 프로젝트 파일 |

맞춤법 검사, 전문 검색, 인용 형식 지정, 내보내기는 모두 오프라인으로 동작합니다. 동기화 데이터를 제3자에게 맡기고 싶지 않다면 [동기화 서버를 직접 운영](#자체-호스팅-동기화-서버)하세요.

## 자체 호스팅 동기화 서버

<img src="assets/readme/cloud-sync.jpg" alt="자체 호스팅과 공식 호스팅을 고를 수 있는 클라우드 동기화 설정" width="520" align="right">

동기화 서버는 본인 계정의 **Cloudflare Workers + D1 + R2**에서 실행됩니다.

[![Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Weifeng2Wu/glossa/tree/main/packages/sync-worker)

- **개인용**: `SYNC_TOKEN` 시크릿 하나를 설정하고, *설정 → 동기화 및 백업 → 클라우드 동기화*에 Worker 주소와 토큰을 입력합니다.
- **다중 사용자**: GitHub OAuth로 로그인하며, 사용자별 저장 공간이 분리되고 사용자별 할당량을 선택적으로 둘 수 있습니다.
- 사용자는 웹 포털에서 프로젝트와 기기를 관리하고, 관리자 페이지에서 서버 사용량을 볼 수 있습니다.

마이그레이션, 시크릿, 업그레이드 방법은 [packages/sync-worker/README.md](packages/sync-worker/README.md)를 참고하세요.

<br clear="right">

## 소스에서 빌드

Node.js 24, pnpm 11, Rust 툴체인과 사용하는 플랫폼의 [Tauri 사전 요구 사항](https://tauri.app/start/prerequisites/)이 필요합니다.

```sh
pnpm install
pnpm agent:setup     # 고정된 Agent 런타임 내려받기
pnpm tauri:dev       # 핫 리로드로 데스크톱 앱 실행
pnpm tauri:build     # 설치 파일 빌드
```

테스트: `pnpm --filter @glossa/desktop test`, `pnpm agent:test`, `pnpm --filter @glossa/sync-worker test`, 그리고 `apps/desktop/src-tauri`에서 `cargo test`.

| 경로 | 내용 |
| --- | --- |
| `apps/desktop` | 데스크톱 앱: `src/`는 Next.js 프론트엔드, `src-tauri/`는 Rust 백엔드 |
| `packages/academic-agent` | Glossa Agent 런타임과 기본 Skills |
| `packages/sync-worker` | 클라우드 동기화 서버와 웹 포털 |
| `docs/` | 디자인 시스템과 개발 문서 |

---

[MIT 라이선스](LICENSE) · [서드파티 고지](packages/academic-agent/THIRD_PARTY_NOTICES.md) · [Agent 로고 출처](apps/desktop/public/agent-logos/LICENSE.txt) · 인용 스타일 출처: [CSL 프로젝트](apps/desktop/public/csl/README.md) (CC BY-SA 3.0)
