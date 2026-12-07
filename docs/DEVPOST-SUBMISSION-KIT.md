# Open Agentic Web Challenge — Devpost Submission & 110s Demo Kit

> **Submission Deadline**: `2027-01-11 16:00 UTC` (KST `2027-01-12 01:00`)  
> **Mandatory Video Rule**: **Under 2 minutes** (Target: **1:50**), uploaded publicly on YouTube, **human entrant's own voice** (NO AI narration/avatar), live browser execution visible.

---

## 1. Devpost Submission Copy (Ready to Paste)

### Tagline (≤ 120 chars)
> Open Agentic Web diagnostic node that turns browser crashes into verified Playwright tests with zero-leak local masking.

### Inspiration
Autonomous web agents are rapidly entering real browsers, yet when a page breaks—duplicate checkout submits, 401 refresh storms, or strict CSP null crashes—agents fail silently or leak sensitive tokens into prompts. We wanted to build an open, interoperable **QA & trust building block** for the Open Agentic Web: a browser-native diagnostic node that any user or peer A2A agent can call to turn a messy failure trace into a deterministic, gatekeeper-verified Playwright reproduction test without ever exposing secrets.

### What it does
**ReproWeb Agent** is a conforming Open Agentic Website built on top of our open-source **ReproSnap** causal browser engine:
1. **Standard Discovery & Live Self-Conformance**: Exposes `/agent-manifest.json` (`awp_version: "0.2"`), `/.well-known/agent-card.json` (A2A), `/reproweb.network.json`, `/agent-mcp.json`, and a live `/api/agent` JSON-RPC 2.0 / MCP endpoint with open CORS headers—and verifies all 4 conformance artifacts live in-browser on load (`4/4 PASS`).
2. **Zero-Leak Local Privacy Masking**: Redacts JWTs, Bearer tokens, API keys, AWS/GitHub tokens, emails, and credit card patterns locally in pure TypeScript *before* any LLM reasoning.
3. **Adversarial 2-Round Gatekeeper Loop**:
   - **Round 1**: Synthesizes a draft Playwright `.spec.ts` from the 2.5-second causal window.
   - **Adversarial Gate**: If a duplicate POST race condition was observed, `conformance_gatekeeper` **rejects Round 1 (`REJECT_ROUND_1`)** if deterministic `page.route()` call-count assertions are missing.
   - **Round 2**: `playwright_spec_builder` hardens the spec with `page.route()` + `expect(observedCalls).toBe(1)` and passes **`APPROVED_CHECKPOINT`** with 0 unmasked leaks.
4. **BYOK + Zero-Friction Deterministic Fallback**: Supports user-supplied keys (`Mozilla Otari`, `OpenAI`, `Anthropic`, `Google Gemini`) stored strictly in `sessionStorage`, plus a deterministic sandbox fallback so judges can test immediately without API keys.
5. **Interactive Bug Trigger, Real Bug-Log Parser & A2A Peer Inspector**: Judges can double-click **`Pay $49`** right inside the UI to trigger a live 409 race capture, **OR paste any real stack trace / URL / HTTP 4xx–5xx error log** (or send it via `POST /api/agent` JSON-RPC 2.0) to auto-parse, redact secrets, and generate a tailored downloadable `.spec.ts` + `AuditRun` JSON—plus inspect any remote Open Agentic Website's `/.well-known/agent-card.json`.

### How we built it
- **Pure-TS Domain Core (`src/core/`)**: Decoupled, framework-free modules (`masking.ts`, `causal-chain.ts`, `log-parser.ts`, `playwright-gen.ts`, `spec-validator.ts`, `a2a-inspector.ts`) with full unit test coverage in Vitest.
- **Browser-Native Runtime + Serverless MCP (`src/runtime/`, `api/agent.ts`)**: Runs the 4-agent network (`repro_front_man` → `causal_privacy_analyzer` → `playwright_spec_builder` → `conformance_gatekeeper`) in-browser or via `POST /api/agent` (JSON-RPC 2.0, supporting both structured traces and arbitrary `url` + `errorLog` inputs).
- **4-Gate Self-Verification**: Verified with strict `tsc --noEmit`, `vitest` (19/19 including security, multi-provider BYOK, and raw-log parser tests), `vite build`, and headless Chromium Playwright E2E (`0` console errors, `0` page errors), with cryptographic `SHA-256` audit seals on every `POST /api/agent` run.

### Challenges we ran into
Ensuring zero-leak security while keeping browser-side BYOK flexible across providers—and designing an adversarial gate that genuinely catches weak generated tests instead of rubber-stamping LLM output.

### Accomplishments that we're proud of
- Full Stage 1 Open Agentic Web + A2A + MCP conformance verified live in-browser and via CORS-enabled endpoints.
- Genuine 2-round adversarial rejection → hardening loop visible side-by-side in the UI.
- 100% deterministic sandbox fallback so any judge or peer agent gets instant, repeatable verification with zero setup.

---

## 2. 1분 50초(110초) 본인 음성 데모 영상 스크립트 & 큐시트

> **녹화 팁**: 마이크 또렷하게, BGM 끄기, 브라우저 1280×720(또는 1920×1080 125% 확대), 로딩/타이핑 구간 컷편집, **총 길이 1:45 ~ 1:55 엄수**.

| 구간 | 화면 조작 (Cue) | 본인 영어 대본 (읽기용 · 약 220단어) |
| :--- | :--- | :--- |
| **0:00 ~ 0:08**<br>*(3초 훅)* | 라이브 URL 메인 화면 풀샷 | *"Hi, I'm Jungkyu. Web agents fail silently in real browsers—and worse, they leak tokens into prompts. **ReproWeb Agent** is an Open Agentic Web node that turns any browser crash into a verified Playwright test with zero secret leaks."* |
| **0:08 ~ 0:25**<br>*(Stage 1 스펙 즉시 증명)* | 상단 `Stage 1 Conformance: 4/4 PASS` 배지 마우스 호버 → `agent-manifest.json` 및 `agent-card.json` 탭 잠깐 보여주기 | *"Right at the top, our runtime fetches and validates all four Open Agentic Web standards live in the browser: `agent-manifest.json` v0.2, A2A `agent-card.json`, our 4-agent `network.json`, and our MCP endpoint."* |
| **0:25 ~ 0:40**<br>*(BYOK & 로컬 프라이버시)* | 좌측 `BYOK / LLM Provider Settings` 드롭다운 열기 (Mozilla Otari · OpenAI · Gemini · Sandbox) | *"Users can bring their own key via Mozilla Otari, OpenAI, or Gemini—stored only in sessionStorage—or run immediately in our deterministic sandbox fallback with zero setup."* |
| **0:40 ~ 1:15**<br>*(라이브 버그 발생 → 적대적 Round 1 반려 → Round 2 통과)* | `Pay $49 (Double-Click)` 버튼 2회 연타 → 중앙 타임라인 `REJECT_ROUND_1`(빨간색) & `HARDEN_SPEC_R2` & `APPROVED_CHECKPOINT`(초록색) 강조 → 우측 `Round 1 · Rejected Draft` vs `Round 2 · Hardened PASS` 탭 전환 | *"Watch what happens when I double-click Pay $49. It captures a live 409 checkout race with a raw API key. First, our local masker redacts secrets before any reasoning. Next, our adversarial gatekeeper actually **rejects Round 1** because the draft lacks a network call-count guard. In Round 2, the builder injects `page.route` and `expect(observedCalls).toBe(1)`, passing with zero leaked secrets. You can compare the rejected Round 1 draft and the hardened Round 2 spec side-by-side."* |
| **1:15 ~ 1:35**<br>*(Real Log Parser · A2A Peer Inspector · Export)* | 실제 에러 로그 입력창 & `Download .spec.ts` · `Export Audit JSON` 보여준 뒤 하단 `Inspect A2A Card` 클릭 → `Score: 100/100 · A2A COMPATIBLE` 확인 | *"Judges can also paste any real stack trace or HTTP error to download a custom `.spec.ts`, and because the Open Agentic Web is about interoperability, our built-in A2A Peer Inspector validates any remote site's `agent-card.json`."* |
| **1:35 ~ 1:50**<br>*(Under-the-hood & 마무리)* | 터미널/README에서 4중 QA 통과 (`typecheck · vitest 19/19 · vite build · Playwright E2E PASS`) 5초 노출 | *"Built with pure TypeScript modules, 19 unit, BYOK, and security tests, SHA-256 audit seals, and its own Chromium Playwright E2E gate—100% open-source MIT. Thank you!"* |
