# ReproWeb Agent — Product Story, Process & Verified Evidence

> **한 줄 요약**: 로컬 Chrome 확장(ReproSnap)에서 출발해, **"어떤 AI 코딩 에이전트든 표준 MCP/A2A 프로토콜로 브라우저 장애 트레이스를 보내면 Zero-Leak 마스킹과 Gatekeeper 검증을 마친 Playwright 재현 코드를 돌려받는 오픈 에이전틱 웹 진단 노드"**로 확장한 프로덕트입니다.

---

## 1. 왜 만들었는가 (Problem Origin)
- ReproSnap으로 브라우저 버그를 로컬에서 1클릭 캡처하는 문제는 풀었지만, **팀 단위 자동화나 원격 코딩 에이전트(MCP/A2A)**가 직접 호출해 검증된 재현 테스트를 받아볼 수 있는 표준 웹 노드가 없었습니다.
- 또한 대부분의 AI 데모 앱은 사용자가 직접 유료 API 키를 넣어야만 동작하고, AI가 만든 테스트 코드에 민감정보가 섞이거나 실행 불가능한 코드가 나오는 문제가 있었습니다.

## 2. 어떻게 만들고 진화시켰는가 (Process & Iterations)
1. **1단계 — 프레임워크 비의존 코어 격리 (`src/core/*`)**: 브라우저 UI(React)와 Vercel 서버리스(`/api/agent`)가 같은 진단·마스킹·코드 생성 로직을 쓰도록 순수 TypeScript 코어를 완전 분리했습니다.
2. **2단계 — 4-에이전트 파이프라인 + 2-Round Gatekeeper**: `repro_front_man → causal_privacy_analyzer → playwright_spec_builder → conformance_gatekeeper` 흐름을 구성하고, Zero-Leak 마스킹과 2라운드 검증을 통과한 결과물에만 **SHA-256 감사 봉인(`auditSealSha256`)**을 발급합니다.
3. **3단계 — BYOK + 무마찰 결정적 샌드박스 폴백**: OpenAI·Anthropic·Gemini·Mozilla Otari BYOK를 지원하되, 키가 없어도 100% 재현 가능한 샌드박스 엔진으로 자동 폴백시켜 누구나 1클릭·`curl` 1줄로 체험할 수 있게 만들었습니다.
4. **4단계 — 공개 서버리스 API 하드닝 & 에코시스템 연동**: 공개 `/api/agent`에 `100KB`/`200이벤트` `413` 상한, `405`/`400` 방어, `nosniff`/`no-store` 보안 헤더를 적용하고, 실제 ReproSnap 출력 포맷을 그대로 받아 Zero-Leak Playwright `.spec.ts`를 생성하는 **ReproSnap ↔ ReproWeb 상호운용 테스트**와 GitHub Actions CI를 잠갔습니다.

## 3. 증명된 성과 & 차별화 포인트 (Verified Evidence)
- **글로벌 챌린지 출품 & 프로덕션 배포**: Open Agentic Web Challenge(Cognizant · MIT NANDA · Mozilla Otari · AWS) 출품, `https://reproweb-agent.vercel.app` 라이브 운영(`HTTP 200` · HSTS · `nosniff`).
- **표준 프로토콜 준수**: WWAW MVP `/agent-manifest.json`, A2A `/.well-known/agent-card.json`, `/reproweb.network.json`, `/agent-mcp.json`, JSON-RPC 2.0 `/api/agent` 전수 검증.
- **자동화 테스트 & CI**: `tsc --noEmit` + **Vitest 22 / 22 PASS** (ReproSnap 상호운용·보안·BYOK·API 경계 포함) + `vite build` (`80.51 kB` gzip) + Playwright E2E + GitHub Actions CI.
