# ReproWeb Agent — Architecture Decision Records (설계 히스토리)

> **목적**: Open Agentic Web Challenge 출품 및 프로덕션 배포(`reproweb-agent.vercel.app`) 과정에서 내린 핵심 아키텍처 결정, 2026-12-14 WWAW MVP 0.3 감사 기반 리빌드 내역, 트레이드오프와 검증 기준을 기록한다.

---

## ADR-001. Pure-TS Core (`src/core/*`) 단일 원본 — UI와 `/api/agent` 100% 공유
- **문제**: 브라우저 UI(React)와 Vercel 서버리스 API(`/api/agent`)가 복붙 코드로 분기되면 마스킹 규칙(`set-cookie` 등), 인과 윈도우, Gatekeeper 검증, SHA-256 봉인이 서로 어긋난다.
- **결정**: 모든 핵심 로직(`masking.ts`, `causal-chain.ts`, `log-parser.ts`, `playwright-gen.ts`, `network-graph.ts`, `peer-composer.ts`, `spec-validator.ts`, `audit-seal.ts`)을 `src/core/` 순수 TS 모듈로 격리하고, `src/runtime/agent-runner.ts`와 `api/agent.ts`가 **동일한 `src/core/*` 모듈을 직접 import**한다.
- **결과**: 34개 Vitest 테스트와 브라우저/서버리스 양쪽의 출력·마스킹(ReproSnap 통합 11규칙)·OWASP 간접 프롬프트 인젝션 방어·SHA-256 감사 봉인 검증(`verify_audit_seal`)이 100% 일치.

## ADR-002. 진짜 선언형 WWAW MVP 0.3 런타임 + `sly_data` 격리 + Consent-Gated Peer Composition
- **계기 (2026-12-14 WWAW 0.3 감사)**: `reproweb.network.json`이 장식용으로만 존재하고 `function`이 문자열이며 `tools[]` 간선이 비어 있으면 공식 로더와 상호운용될 수 없다.
- **결정**:
  1. `public/reproweb.network.json`을 WWAW MVP 0.3 / Neuro SAN 표준(`function` 객체, `repro_front_man.tools[]` 유향 비순환 그래프, `max_steps`/`max_depth`/`timeout_ms`, 에이전트별 `sly_data` allow 정책)으로 교정하고 `public/links.json`을 추가했다.
  2. `src/runtime/agent-runner.ts`가 실행 시 매니페스트→네트워크 JSON을 동적으로 로드·검증하고 `SlyDataVault`로 `playwright_spec_builder`의 `raw_trace` 접근을 실제로 차단·기록한다.
  3. `src/core/peer-composer.ts`로 타 오리진 WWAW 네트워크의 `agent-manifest.json` 디스커버리 → 명시적 사용자 동의(Consent Gate) → 호출자 브라우저 내 로컬 조합(`credentials: 'omit'`, BYOK·`sly_data` 비전달 보장)을 구현했다.

## ADR-003. BYOK RFC 2119 준수 & 눈속임 없는 정직한 Gatekeeper 루프
- **계기 (2026-12-14 WWAW 0.3 감사)**: Gemini 키의 URL 쿼리스트링(`?key=`) 전송, Router Base URL 및 저장 프로필 삭제 부재, 키 누락 시 조용한 폴백은 WWAW MVP 0.3 RFC 2119 MUST/MUST NOT 위반이며, 샌드박스에서 의도적으로 약한 초안을 만든 뒤 고치는 연출은 심사 신뢰도를 해친다.
- **결정**:
  1. Gemini는 `x-goog-api-key` HTTP 헤더(브라우저 CORS 200 실측 검증)만 사용하고, Otari US/EU 및 커스텀 Router Base URL 입력과 `Delete Saved Profile` 버튼을 제공한다.
  2. 무료 체험(`Deterministic Sandbox`)과 유료 키(`Live BYOK`)를 명확히 분리해, BYOK 선택 후 키가 없으면 `ByokSetupError`로 중단한다.
  3. 가짜 2라운드 연출을 폐기하고, **실제 BYOK LLM이 생성한 Playwright 코드가 `conformance_gatekeeper`에서 실제 결함으로 반려될 때만** Round 2 LLM 자가 수정을 실행한다. `SHA-256` 감사 봉인은 브라우저와 `/api/agent` 양쪽 모두 `APPROVED_CHECKPOINT` 통과 시에만 발급한다.

## ADR-004. 실제 MCP `2025-03-26` Streamable HTTP & 공개 엔드포인트 보안 경계
- **결정**: `/api/agent`가 `initialize`, `notifications/initialized`, `tools/list`, `tools/call` (`diagnose_and_synthesize_repro`, `validate_wwaw_manifest`, `verify_audit_seal`)을 표준 JSON-RPC 2.0 / MCP 응답(`content[]` + `structuredContent`)으로 처리하고, 미지원 메서드에는 `-32601`을 반환한다. `100KB`·`200 events` 상한(`413`), `nosniff`, `no-store`, `vercel.json` CSP 헤더를 강제한다.
- **검증**: `tsc --noEmit` + Vitest **34/34 PASS** + `vite build` + Playwright E2E **2/2 PASS** + `npm run verify:prod` 라이브 프로덕션 전수 통과.
