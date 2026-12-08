# ReproWeb Agent — 이력서·포트폴리오 등재 전 퀄리티 업그레이드 명세서

> **작성일**: 2026-12-08  
> **목적**: AI 에이전트·MCP·A2A·Vercel 서버리스 풀스택 역량을 증명하는 **ReproWeb Agent (`reproweb-agent.vercel.app`)**를 이력서 6쪽·포트폴리오에 올리기 전에 필요한 운영 안정성·보안·문서화 보강 항목을 명시한다.

---

## 1. 현재 이미 확보된 강점 (절대 훼손 금지)
- **Vercel 프로덕션 배포** (`https://reproweb-agent.vercel.app`) 및 Open Agentic Web Challenge(Cognizant · MIT NANDA · Mozilla Otari · AWS) 출품작.
- **자동화 테스트 실측 (2026-12-08)**: `npm test` (`vitest run`) **7개 스위트 · 19 / 19 PASS** (2.2초) + Playwright E2E(`e2e/`) 구성.
- **클린 TypeScript 아키텍처**: `src/core/`(masking, causal-chain, playwright-gen, spec-validator, a2a-inspector), `src/runtime/`(byok-router, agent-runner), `api/agent.ts`(JSON-RPC 2.0 / MCP 서버리스 엔드포인트), 4종 표준 매니페스트(`/agent-manifest.json`, `/.well-known/agent-card.json`, `/reproweb.network.json`, `/agent-mcp.json`).

---

## 2. 이력서·면접 관점에서 현재 부족한 점 (Gap Analysis)

| 영역 | 현재 상태 (2026-12-08 실측) | 채용담당자·CTO가 봤을 때의 약점 |
|---|---|---|
| **README 첫인상 (링크·배지·화면 부재)** | README에 Live Demo URL(`https://reproweb-agent.vercel.app`) 링크·스크린샷·CI 배지가 없음 | 이력서에서 GitHub를 눌러도 라이브 데모를 바로 체험할 수 없음 |
| **GitHub Actions CI 부재** | `.github/workflows/` 없음 | TypeScript `typecheck` + Vitest 19건 + Playwright E2E가 자동 검증되는지 외부에서 확인 불가 |
| **`/api/agent` 프로덕션 방어 (Payload/Rate Limit)** | `api/agent.ts`가 요청 바디 크기 상한·메서드/컨텐츠타입 방어·구조화 에러 코드에 대한 테스트 보강 필요 | 백엔드/풀스택 면접에서 "공개 `/api/agent` 엔드포인트 남용·대용량 페이로드 공격은 어떻게 막았나요?" 역질문 취약 |
| **ReproSnap v0.3.3 실제 연동 검증** | 샘플 trace 위주 검증, 실제 ReproSnap 출력 JSON/Markdown을 그대로 넣었을 때의 통합 테스트 보강 필요 | 두 프로젝트가 진짜 에코시스템으로 연결되는지 실증하면 스토리 설득력이 2배 상승 |

---

## 3. 개발 작업 목록 (P0 → P1)

### 🔴 P0 — 이력서 6쪽 등재 전 필수 완료

#### P0-1. README 상단 Live Demo 링크 · 스크린샷 · 아키텍처 요약 추가
- **구현 내용**:
  - 최상단에 **Live Demo (`https://reproweb-agent.vercel.app`)**, **CI Badge**, **Vitest 19/19 PASS** 배지 배치.
  - `scripts/capture-devpost-screenshots.mjs`로 캡처한 핵심 화면 1~2장을 `docs/screenshots/`에 저장해 README에 임베드.
  - `curl` 1줄로 `/api/agent` JSON-RPC 2.0 MCP 호출을 바로 테스트해 볼 수 있는 Quick Try 예제 추가.
- **완료 기준**: 채용담당자/면접관이 README에서 1클릭으로 라이브 앱 체험 및 `curl` 테스트 가능.

#### P0-2. GitHub Actions CI 구축 (`.github/workflows/ci.yml`)
- **구현 내용**:
  - `push` / `pull_request` 시 `npm run typecheck && npm test && npm run build && npm run test:e2e` 자동 실행.
- **완료 기준**: `main` 브랜치 CI GREEN.

#### P0-3. `/api/agent` 서버리스 방어 로직 보강 & 단위 테스트 추가
- **구현 내용**:
  - `api/agent.ts`에 최대 payload 크기 제한(예: 256KB 초과 시 HTTP `413` + JSON-RPC error), 잘못된 JSON/미지원 method 방어(`400`/`405`), 보안 응답 헤더(`X-Content-Type-Options: nosniff`, `Cache-Control: no-store`) 적용.
  - `tests/api-agent.test.ts`에 대용량/악성 입력/비정상 메서드 테스트 케이스 추가.
- **완료 기준**: `npm test`에서 보안·경계 테스트 포함 전체 PASS.

---

### 🟡 P1 — 에코시스템 실증 · 사용성·성공률 벤치마크

#### P1-1. ReproSnap `v0.3.3` 실제 출력물 호환 & 자동 생성 성공률 벤치마크
- **구현 내용**:
  - `reprosnap`의 실제 `snapshot.json` / `bug-context.md` 포맷 5종을 fixture로 넣어 `ReproWeb Agent`가 Zero-Leak 마스킹 + Gatekeeper 검증 완료 Playwright `.spec.ts`를 생성하는 통합 테스트 및 **수정 없이 바로 실행 통과하는 성공률(N/5건)** 실측 기록.

#### P1-2. 라이브 체험 지표 · 사용성 평가 · 비용/속도 실측
- **측정·기록 항목**:
  - `npm run verify:live` 4종 표준 매니페스트 + `/api/agent` HTTP 200 응답 및 **p95 응답 지연(ms)** 실측.
  - Vercel Analytics 기준 라이브 데모 방문자 수·샘플 실행 건수·BYOK vs 샌드박스 폴백 비율 측정.
  - 개발자 3~5명 대상 사용성 점검(첫 화면에서 10초 안에 트레이스 입력→Playwright 코드 생성까지 이해되는지) 후 UI 개선 내역 기록.

---

## 4. 검증 명령어 (이력서 반영 전 최종 게이트)
```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
npm run verify:live
```

## 5. P0 완료 시 `career-manager` 이력서 6쪽에 반영할 검증 문장 (초안)
> **ReproWeb Agent (`reproweb-agent.vercel.app`) — MCP/A2A 기반 브라우저 장애 진단·Playwright 생성 노드** (`TypeScript · React · Vite · Vercel Serverless · MCP · A2A · Vitest · Playwright`)
> - Open Agentic Web Challenge 출품작. JSON-RPC 2.0/MCP 엔드포인트(`/api/agent`), 4-에이전트 파이프라인, BYOK 멀티 LLM 라우터(OpenAI · Anthropic · Gemini · Mozilla Otari) 및 Zero-Leak 로컬 마스킹 구현.
> - `/api/agent` 페이로드·보안 경계 방어 및 **Vitest 19+ PASS · Playwright E2E · GitHub Actions CI** 검증.
