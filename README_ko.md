<div align="center">

# Glossa

**로컬 우선 연구 워크벤치: 논문을 읽고, 문헌을 관리하고, 원고를 쓰고, 점검하고, 발표합니다.**

Glossa는 PDF 읽기, 참고문헌 라이브러리, LaTeX / Markdown / Typst 작성, Agent, Git을 하나의 데스크톱 앱에 모았습니다. 모든 내용은 `.bib`, `.md`, `.tex`, PDF 같은 일반 프로젝트 파일로 저장되므로 익숙한 도구와 모델, 데이터를 그대로 사용할 수 있습니다.

[![Desktop build](https://github.com/Weifeng2Wu/glossa/actions/workflows/desktop-build.yml/badge.svg)](https://github.com/Weifeng2Wu/glossa/actions/workflows/desktop-build.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/Weifeng2Wu/glossa?style=flat)](https://github.com/Weifeng2Wu/glossa)

[다운로드](https://github.com/Weifeng2Wu/glossa/releases/latest) · [기능](#기능) · [시작하기](#시작하기) · [개인정보](#개인정보와-네트워크-접근) · [소스에서 빌드](#소스에서-빌드)

[English](README.md) | [简体中文](README_zh.md) | **한국어**

</div>

![밝은 테마와 어두운 테마의 Glossa 및 Agent 인라인 수정 검토](assets/readme/theme-preview.jpg)

## 기능

### 읽기

- **PDF 읽기**: 하이라이트, 밑줄, Markdown 메모, 찾기, 목차, 선택 영역 번역을 지원합니다. 메모는 PDF 옆에 Markdown으로 저장되며 PDF 원본은 수정하지 않습니다.
- **영역 캡처**: 그림이나 표 위를 드래그하면(또는 `C`) 이미지로 저장하고 출처 인용과 함께 원고에 삽입합니다.
- **문헌 노트**: 논문의 하이라이트를 한 번에 `notes/<key>.md`로 정리합니다. 각 발췌에는 쪽 번호가 포함된 인용이 붙어 원고에 바로 쓸 수 있습니다.

### 참고문헌 관리

- **라이브러리는 곧 `.bib` 파일**이며 별도 데이터베이스가 없습니다. 프로젝트 어디에 있는 PDF든 Crossref, arXiv, OpenAlex, Semantic Scholar, PubMed로 백그라운드에서 식별합니다.
- **가져오기**: Zotero, EndNote, Mendeley에서 내보낸 BibTeX, RIS, CSL JSON, PubMed `.nbib`를 첨부 PDF와 함께 가져오며 중복은 건너뜁니다. Web API로 Zotero 라이브러리를 직접 가져올 수도 있습니다(단방향, 로컬의 읽기 상태와 태그는 유지).
- **정리와 검색**: 읽기 상태, 태그, 컬렉션, 저장된 검색, `author:hinton year:2018-2020` 같은 필드 검색, PDF 본문 검색, 선택한 임베딩 모델을 이용한 **의미 검색**을 지원합니다.
- **최신 동향 파악**: arXiv / OpenAlex 구독, 논문의 인용 네트워크와 인용 문장, 철회 알림과 피인용 수를 제공합니다.
- **깔끔하게 유지**: 상태 점검으로 중복 항목, 필수 필드 누락, 인용되지 않은 항목, 이미 출판된 프리프린트를 찾습니다.
- 파일 트리와 라이브러리는 같은 논문을 보여 줍니다. 양쪽 모두 읽기 상태 점과 같은 작업을 제공하며, 「라이브러리에서 보기」 / 「파일 트리에서 보기」로 서로 이동할 수 있습니다.

### 작성

- **LaTeX**: 엔진 자동 선택, 컴파일러 감지, SyncTeX. **Typst**: 공식 컴파일러 원클릭 다운로드. **Markdown**: 실시간 미리보기, 위키 링크, 백링크, 지식 그래프.
- **어디서나 인용**: `\cite{}`와 `[@key]` 자동 완성. Markdown 미리보기에서 선택한 스타일로 서식이 적용된 인용을 보여 줍니다.
- **맞춤법과 문법**: 오프라인 영어 맞춤법 검사와 빠른 수정, 직접 설정한 LanguageTool 서버를 통한 문법 검사.
- 마인드맵, Excalidraw 드로잉, 학술 포스터(PPTX, SVG, PDF, 이미지로 내보내기).

### 점검과 발표

- **Markdown 원고 내보내기**: HTML, PDF, LaTeX로 내보내며 인용은 APA, IEEE, Nature, Chicago, GB/T 7714 또는 프로젝트의 `.csl` 스타일로 서식을 적용하고 인용한 문헌의 참고문헌 목록을 붙입니다. LaTeX 내보내기는 학술지 템플릿을 사용할 수 있습니다.
- **투고 전 원고 점검**: 연결되지 않은 `\ref`, 참조되지 않거나 캡션이 없는 그림과 표, 없는 이미지 파일, 알 수 없는 인용 키, 남아 있는 TODO, 단어 수와 쪽수 제한, 이중 맹검 심사를 깨는 저자 정보를 확인합니다. 그림, 표, 수식의 번호 목록도 제공합니다.
- **작성 진행 상황**: 문서별 단어 목표, 일별 작성량, 이전 커밋과의 문단 단위 비교.

### 동기화와 백업

- 내장 **Git**: 변경 사항, 차이 비교, 커밋, 푸시와 풀, GitHub 게시, 선택적인 자동 백업 커밋.
- **R2 / S3 스냅샷**: 직접 소유한 버킷에 백업하고 기록 확인과 복원을 지원합니다. [설정 및 복원 안내](docs/CLOUD_BACKUP.md)를 참고하세요.

### Agent와 협업

- 내장 **Glossa Agent**에 OpenAI, Anthropic, Gemini 호환 API를 설정하거나, ACP로 **Claude Code, Codex, OpenCode, Antigravity**를 각자의 계정으로 연결합니다.
- Agent의 수정은 소스와 PDF 옆에 인라인 차이로 표시되며 하나씩 수락하거나 거절할 수 있습니다.
- 폴더, ZIP, Markdown 파일, GitHub URL에서 학술 작성 **Skills**(논문 구성, 문장 다듬기, 투고 형식, 심사 답변)를 가져옵니다.

![ACP로 로컬 Agent를 연결하기 전 확인 창](assets/readme/acp-connection.jpg)

그 밖에 밝은 테마와 어두운 테마 14종, 글꼴과 단축키 설정, 분할 레이아웃, 명령 팔레트(`Ctrl/Cmd+Shift+P`), 내장 터미널을 제공합니다. 인터페이스는 한국어, 영어, 중국어를 지원합니다.

## 시작하기

1. **설치**: [GitHub Releases](https://github.com/Weifeng2Wu/glossa/releases/latest)에서 운영체제에 맞는 설치 파일을 내려받습니다.

   macOS에서는 DMG를 열고 Glossa를 응용 프로그램 폴더로 드래그합니다. 현재 버전은 서명 및 공증 전이므로 macOS가 앱이 손상되었다고 표시할 수 있습니다. 공식 릴리스에서 받은 파일인지 확인한 뒤 터미널에서 실행합니다.

   ```sh
   sudo xattr -dr com.apple.quarantine "/Applications/Glossa.app"
   open "/Applications/Glossa.app"
   ```

2. **프로젝트 폴더 열기**: LaTeX, Markdown, Typst 논문 또는 PDF만 있는 폴더도 열 수 있습니다. Glossa가 컴파일러를 감지하고 없으면 설치를 안내합니다.
3. **라이브러리 만들기**: PDF를 창에 끌어다 놓거나 「라이브러리 → ⋯ → Zotero, EndNote 등에서 가져오기…」로 기존 문헌을 가져옵니다.
4. **Agent 설정(선택)**: 내장 Agent에 엔드포인트, 모델, API 키를 입력하거나 설정에서 로컬 Agent를 선택합니다.
5. **작성**: `Ctrl/Cmd+Shift+J`로 인용, `Ctrl/Cmd+Shift+B`로 컴파일, `Ctrl/Cmd+Alt+K`로 원고 점검, `Ctrl/Cmd+Alt+E`로 내보내기를 합니다. 저장하거나 동기화하려면 Git으로 커밋하고 푸시합니다.

## 개인정보와 네트워크 접근

프로젝트는 항상 사용자의 컴퓨터에 남아 있습니다. Glossa는 요청한 기능을 사용할 때만 네트워크에 접속합니다.

| 내용 | 전송 대상 | 시점 |
| --- | --- | --- |
| 논문 메타데이터 | Crossref, arXiv, OpenAlex, Semantic Scholar, PubMed | PDF 식별과 문헌 조회 시. 식별자나 제목만 보내며 PDF 내용은 보내지 않습니다 |
| 구독, 인용 네트워크, 철회 확인 | arXiv, OpenAlex, Semantic Scholar | 해당 기능을 열거나 실행할 때 |
| 문법 검사 | 직접 설정한 LanguageTool 서버 | 설정 후 「문법 검사」를 실행할 때만 |
| 의미 검색 | 직접 설정한 임베딩 엔드포인트 | 설정 후 검색할 때. 제목, 메타데이터, 색인된 PDF 본문 앞부분 |
| Zotero 동기화 | api.zotero.org | 동기화할 때. API 키는 시스템 자격 증명 저장소에 보관됩니다 |
| Agent, 번역, 백업 | 직접 설정한 서비스 | 사용할 때 |

맞춤법 검사, 본문 검색, 인용 서식, 내보내기는 완전히 오프라인으로 동작합니다.

## 소스에서 빌드

Node.js 24, pnpm 11, Rust 툴체인(및 플랫폼별 [Tauri 사전 요구 사항](https://tauri.app/start/prerequisites/))이 필요합니다.

```sh
pnpm install
pnpm agent:setup     # 고정된 Agent 런타임 내려받기
pnpm tauri:dev       # 핫 리로드로 데스크톱 앱 실행
pnpm tauri:build     # 설치 파일 빌드
```

테스트: `pnpm --filter @glossa/desktop test`, `pnpm agent:test`, 그리고 `apps/desktop/src-tauri`에서 `cargo test`.

---

[MIT 라이선스](LICENSE) · [서드파티 고지](packages/academic-agent/THIRD_PARTY_NOTICES.md) · [Agent 로고 출처](apps/desktop/public/agent-logos/LICENSE.txt) · 인용 스타일 출처: [CSL 프로젝트](apps/desktop/public/csl/README.md)(CC BY-SA 3.0)
