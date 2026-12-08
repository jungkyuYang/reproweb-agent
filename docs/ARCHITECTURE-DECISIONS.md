# ReproWeb Agent — Architecture Decision Records (설계 히스토리)

> **목적**: Open Agentic Web Challenge 출품 및 프로덕션 배포(`reproweb-agent.vercel.app`) 과정에서 내린 핵심 아키텍처 결정, 트레이드오프, 검증 기준을 기록한다.

---

## ADR-001. Pure-TS Core (`src/core/*`)와 UI·서버리스 런타임 완전 분리
- **문제**: 브라우저 UI(React)와 Vercel 서버리스 API(`/api/agent`) 양쪽에서 동일한 민감정보 마스킹·인과 체인 분석·Playwright 코드 생성·Gatekeeper 검증을 수행해야 한다.
- **결정**: 프레임워크 비의존 순수 TypeScript 모듈(`masking.ts`, `causal-chain.ts`, `playwright-gen.ts`, `spec-validator.ts`, `a2a-inspector.ts`)을 `src/core/`에 격리하고, `src/runtime/`과 `api/agent.ts`는 조합·입출력 어댑터 역할만 맡겼다.
- **결과**: 브라우저 없이도 핵심 로직 21개 단위 테스트가 **1.2초** 안에 실행되며, UI와 MCP API의 동작 불일치를 차단했다.

## ADR-002. BYOK 멀티 LLM 라우터 + 무마찰 결정적 샌드박스 폴백
- **문제**: 외부 심사위원·채용담당자·개발자가 API 키를 직접 발급받아 넣어야만 동작하는 AI 에이전트는 첫 방문 이탈률이 치명적이다.
- **결정**: `src/runtime/byok-router.ts`에서 Mozilla Otari · OpenAI · Anthropic · Gemini BYOK 헤더를 지원하되, 키가 없거나 외부 LLM이 실패하면 **결정적 샌드박스 엔진으로 자동 폴백**하도록 설계했다.
- **결과**: API 키 없이도 1클릭 체험과 `curl` JSON-RPC 2.0/MCP 호출이 100% 재현 가능.

## ADR-003. 2-Round 적대적 Gatekeeper + SHA-256 감사 봉인(`auditSealSha256`)
- **문제**: AI가 생성한 테스트 코드에 민감정보가 잔류하거나 구문·assertion이 부실한 채로 통과하는 문제가 잦다.
- **결정**: 4-에이전트 네트워크(`repro_front_man` → `causal_privacy_analyzer` → `playwright_spec_builder` → `conformance_gatekeeper`)를 거쳐 Zero-Leak 마스킹 건수와 Gatekeeper 2라운드 검증(`APPROVED_CHECKPOINT`)을 통과한 산출물에만 SHA-256 감사 봉인을 발급한다.

## ADR-004. 공개 `/api/agent` 서버리스 엔드포인트 방어 경계 (`413` · `405` · `nosniff`)
- **계기 (2026-12-08 하드닝)**: 공개 MCP/A2A 엔드포인트는 대용량 JSON 페이로드·과도한 이벤트 배열·비정상 메서드 남용에 노출될 수 있다.
- **결정**: 요청 본문 `100KB` 초과 및 `events[]` `200건` 초과 시 `413 Payload Too Large`, 비허용 메서드 `405`, 잘못된 JSON `400`, 응답 헤더 `X-Content-Type-Options: nosniff`·`Cache-Control: no-store`를 강제하고 `tests/api-agent.test.ts`와 `.github/workflows/ci.yml`로 잠갔다.
- **검증**: `tsc --noEmit` + Vitest **21/21 PASS** + `vite build` (`80.51 kB` gzip) + 라이브 프로덕션 `HTTP 200` 확인.
