# ReproWeb Agent (`reproweb-agent`) — `REVIEW.md` & Feature Map 검증 정본

> 도입일: `2026-12-24` · 기준: `central-control` `LOOP-ENGINEERING-STANDARD.md` §2.5 (0–100 리스크 스코어 · Feature Map & Control CLI · `/interrogate` 실행 증명) + `product-ux-clarity` v2.58.0 (`DhPKyznFANf` 20대 표준 화면 인벤토리)
> 대상 서비스: `reproweb-agent` (Live `https://reproweb-agent.vercel.app`, Open Agentic Web Challenge 단독 출품 레포 · Vite + React + TS + FSD 2.1 + Vercel MCP API)

---

## 1. 리뷰 실행 불변식 (Review Protocol)

1. **생성자 ≠ 검증자 (Cross-Model & Same-or-Higher Tier)**: 코드를 작성한 모델보다 하위 모델로 리뷰하지 않는다.
2. **실행 증명된 결함만 채택 (`/interrogate`)**: 추측성 코멘트를 배제하고 `npm run typecheck`·`npm test`·`npm run build`·`npm run verify:prod`로 증명된 결함만 채택한다.
3. **무인 Auto-Merge 금지 (Mixed-Initiative)**: Vercel 프로덕션 배포·대회 제출물(`agent-manifest.json`, `/api/agent`)·보안 경계 변경은 사용자 확인을 거친다(타 대회 중복 출품 금지).

---

## 2. 결정론적 리스크 스코어링 매트릭스 (0–100점)

| 리스크 요인 | 가중치 | 구체 트리거 경로 | 필수 검증 조건 |
| :--- | :---: | :--- | :--- |
| **SSRF 방어 · OWASP 적대적 피어 · Zero-Leak 마스킹** | **+40** | `api/agent.ts`, `src/entities`, `src/shared` | `npm test` 전 통과 + 축약/8·16진 IPv4·IPv6 SSRF 차단 + PEM/2026 키 마스킹 확인 |
| **WWAW MVP 0.3 · MCP 2025-03-26 · A2A 매니페스트 정합** | **+35** | `public/agent-manifest.json`, `public/reproweb.network.json`, `public/links.json`, `public/agent-mcp.json`, `public/.well-known`, `public/peers` | `npm run verify:live` / `npm run verify:prod` 18/18 ALL PASS |
| **FSD 2.1 계층 경계 · TypeScript · Vite 빌드** | **+25** | `src/app`, `src/pages`, `src/widgets`, `src/features`, `src/entities`, `src/shared`, `eslint.config.mjs`, `vite.config.ts` | `npm run typecheck && npm run build` + `qa:architecture` 0위반 |
| **E2E · 반응형(390px) · SEO/AXO · 404** | **+15** | `index.html`, `src/styles.css`, `public/404.html`, `public/llms.txt`, `e2e` | `npm run test:e2e` + 390/1440px 0px 오버플로 확인 |

- **🟢 Green (0–25점)**: 문서·카피·스타일 보정 → `npm run typecheck && npm test`.
- **🟡 Yellow (26–60점)**: UI·FSD·위젯 변경 → `npm run typecheck && npm test && npm run build`.
- **🔴 Red (61–100점)**: `api/agent.ts`·SSRF·WWAW/MCP 매니페스트·BYOK 변경 → 전체 테스트 + `test:e2e` + `verify:prod` + 사용자 명시 승인.

---

## 3. Feature Map & Control CLI (코드 경로 ↔ 사용자 과업 ↔ 검증 명령 1:1 매핑)

| 사용자 과업 (Feature) | 정본 코드 경로 | 절대 불변식 (Invariant) | 필수 실행 검증 명령 (Control CLI) |
| :--- | :--- | :--- | :--- |
| **MCP `2025-03-26` API · SSRF/OWASP 방어 · BYOK 라우터** | `api/agent.ts`, `vercel.json` | 405/보안 헤더 강제 · 사설 IP/축약 IPv4 SSRF 차단 · 비객체 JSON 안전 처리 | `npm test` |
| **WWAW MVP 0.3 공개 매니페스트 · Federated Peer** | `public/agent-manifest.json`, `public/reproweb.network.json`, `public/links.json`, `public/agent-mcp.json`, `public/.well-known`, `public/peers` | 매니페스트↔네트워크↔진입 에이전트 1:1 일치 · 변조 탐지 SHA-256 통과 | `npm run verify:prod` |
| **FSD 2.1 브라우저 런타임 · 1-Click 데모 · SVG 토폴로지** | `index.html`, `src/main.tsx`, `src/app`, `src/pages`, `src/widgets`, `src/features`, `src/entities`, `src/shared`, `eslint.config.mjs` | FSD ESLint 0위반 · `sly_data` Vault 격리 · 무료 무로그인 즉시 체험 | `npm run typecheck && npm run build && npm run test:e2e` |
| **SEO · AXO · 404 복구 정적 에셋** | `public/404.html`, `public/llms.txt`, `public/robots.txt`, `public/sitemap.xml`, `public/og-card.png` | AXO 100/100 · 브랜드 404 복구 경계 유지 | `npm run build` |

---

## 4. 20대 표준 화면 인벤토리 전수 판정 (`product-ux-clarity` v2.58.0 · `DhPKyznFANf`)

| 여정 | 표준 화면 (한/영) | 판정 | 근거 코드 경로 / 의도적 제외 사유 |
| :--- | :--- | :---: | :--- |
| **① 진입 (5)** | `01 스플래시` · `02 온보딩` · `03 권한 요청` · `04 로그인` · `05 회원가입` | **의도적 제외 (Guest-First · 대회 심사 무장벽)** | 심사위원이 로그인·API 키 없이 즉시 `1-Click Full WWAW 0.3 Demo` 실행 필수(선행 로그인 벽 전면 금지) |
| **② 탐색 (5)** | `06 홈 피드` · `08 목록` · `09 상세` | **포함** | `src/pages` · `src/widgets`(실시간 SVG 토폴로지·시크릿 마스킹 감사 로그·Federated Peer 결과 상세) |
| **② 탐색 (5)** | `07 검색` · `10 알림함` | **의도적 제외** | 단일 진단 워크벤치 구조(카탈로그 검색·푸시 알림 불필요) |
| **③ 전환 (5)** | `11 장바구니` · `12 결제` · `13 주문 완료` · `14 주문 내역` · `15 마이페이지` | **의도적 제외** | 오픈소스 해커톤 에이전트 진단 노드(직접 결제/계정 없음; JSON/Playwright/PR 마크다운 내보내기로 완결) |
| **④ 예외·상태 (5)** | `16 설정` · `17 로딩` · `18 빈 화면` · `19 오류 화면` · `20 오프라인` | **전원 포함** | 선택 BYOK(Mozilla Otari/OpenAI) 설정 패널 · 진단 스트리밍 로딩 상태 · 입력 전 빈 상태 + 1클릭 샘플 · SSRF/비-JSON 200/네트워크 오류 복구 & 재시도 · 로컬 오프라인 결정론적 엔진 폴백 & `public/404.html` |
