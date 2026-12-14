# ReproWeb Agent — Product Story, Process & Verified Evidence

> **한 줄 요약**: 로컬 Chrome 확장(ReproSnap)에서 출발해, **"WWAW MVP Profile 0.3 표준을 따르는 브라우저 선언형 진단 노드로, 원시 트레이스를 로컬 `sly_data`에 격리하고 Zero-Leak 마스킹·Consent-Gated Peer Composition·실제 MCP `2025-03-26`을 거쳐 SHA-256 감사 봉인이 찍힌 Playwright `.spec.ts`를 반환하는 오픈 에이전틱 웹 빌딩 블록"**입니다.

---

## 1. 왜 만들었는가 (Problem Origin)
- ReproSnap으로 브라우저 버그를 로컬에서 1클릭 캡처하는 문제는 풀었지만, **원격 웹 에이전트·MCP 클라이언트·타 오리진 에이전틱 웹사이트**가 표준 규약으로 연결해 검증된 재현 테스트를 받아볼 수 있는 오픈 노드가 없었습니다.
- 또한 많은 AI 데모가 유료 API 키 없이는 체험할 수 없거나, 선언 파일(`.network.json`)을 장식용으로만 두고 실제로는 하드코딩된 챗봇을 돌리거나, AI가 만든 테스트 코드에 민감정보가 잔류하는 문제가 있었습니다.

## 2. 어떻게 만들고 진화시켰는가 (Process & Iterations)
1. **1단계 — 프레임워크 비의존 코어 단일화 (`src/core/*`)**: 브라우저 UI(React)와 Vercel 서버리스(`/api/agent`)가 **동일한 순수 TypeScript 코어**(`masking.ts`, `causal-chain.ts`, `log-parser.ts`, `playwright-gen.ts`, `network-graph.ts`, `peer-composer.ts`, `spec-validator.ts`, `audit-seal.ts`)를 직접 import해 동작 불일치를 제거했습니다.
2. **2단계 — WWAW MVP 0.3 선언형 그래프 + `sly_data` 격리 + Consent-Gated Peer Composition**:
   - `public/reproweb.network.json`을 WWAW 0.3 표준(`function` 객체, `repro_front_man.tools[]` 비순환 그래프, `max_steps`/`max_depth`/`timeout_ms`, 에이전트별 `sly_data` allow 규칙)으로 구성하고 `public/links.json`을 공개했습니다.
   - `src/runtime/agent-runner.ts`가 매니페스트→네트워크 JSON을 동적으로 로드·검증하고 `SlyDataVault`로 `playwright_spec_builder`의 `raw_trace` 접근을 실제 차단·기록합니다.
   - `src/core/peer-composer.ts`로 타 오리진 `agent-manifest.json` 탐색 → 명시적 Consent Gate → 호출자 브라우저 로컬 조합(`credentials: 'omit'`, BYOK·`sly_data` 비전달 보장)을 구현했습니다.
3. **3단계 — RFC 2119 준수 BYOK(Mozilla Otari US/EU · OpenAI · Anthropic · Gemini) + 눈속임 없는 Gatekeeper**:
   - Gemini API 키를 URL이 아닌 `x-goog-api-key` 헤더로 전송하고, Router Base URL 설정·1클릭 프로필 삭제·키 누락 시 명확한 `ByokSetupError` 중단을 구현했습니다.
   - 무료 체험용 `Deterministic Sandbox`와 `Live BYOK`를 명확히 구분하고, **실제 BYOK LLM 출력이 Gatekeeper에서 반려될 때만 Round 2 자가 수정**을 수행하며, 통과 시에만 Web Crypto `SHA-256` 감사 봉인을 발급합니다.
4. **4단계 — 진짜 MCP `2025-03-26` Streamable HTTP & 보안 하드닝**:
   - `/api/agent`가 `initialize`, `notifications/initialized`, `tools/list`, `tools/call`(`diagnose_and_synthesize_repro`, `validate_wwaw_manifest`)을 표준 JSON-RPC 2.0 / MCP 포맷으로 처리하고, `100KB`/`200이벤트` `413` 상한·`nosniff`·`no-store`·`Content-Security-Policy` 헤더를 적용했습니다.

## 3. 증명된 성과 & 차별화 포인트 (Verified Evidence)
- **글로벌 챌린지 출품 & 프로덕션 배포**: Open Agentic Web Challenge(Cognizant · MIT NANDA · Mozilla Otari · AWS) 출품, `https://reproweb-agent.vercel.app` 라이브 운영.
- **표준 프로토콜 준수**: WWAW MVP 0.3 `/agent-manifest.json`, `/reproweb.network.json`, `/links.json`, `/agent-mcp.json`, `/.well-known/agent-card.json`, MCP `2025-03-26` `/api/agent` 6종 엔드포인트 전수 검증.
- **자동화 테스트 & CI**: `tsc --noEmit` + **Vitest 34 / 34 PASS** (WWAW 0.3 그래프/사이클, OWASP 간접 프롬프트 인젝션 방어, Peer Composition, RFC 2119 BYOK, 실제 MCP 3종 도구, ReproSnap 11종 마스킹·상호운용, Tamper-Evident SHA-256 검증) + `vite build` (`89.43 kB` gzip) + **Playwright E2E 2 / 2 PASS** + `npm run verify:prod` 라이브 프로덕션 실측 + GitHub Actions CI.
