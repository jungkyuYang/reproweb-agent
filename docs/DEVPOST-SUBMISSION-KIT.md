# Open Agentic Web Challenge — Devpost Submission & 110s Demo Kit

> **Submission Deadline**: `2027-01-11 16:00 UTC` (KST `2027-01-12 01:00`)  
> **Mandatory Video Rule**: **Under 2 minutes** (Target: **1:50**), uploaded publicly on YouTube, **human entrant's own voice** (NO AI narration/avatar), live browser execution visible.

---

## 1. Devpost Submission Copy (Ready to Paste)

### Tagline (≤ 120 chars)
> WWAW MVP 0.3 diagnostic node that turns browser crashes into verified Playwright tests with sly_data secret isolation.

### Inspiration
Autonomous web agents are entering real browsers, yet when a page breaks—duplicate checkout submits, 401 refresh storms, or runtime crashes—agents fail silently or leak sensitive tokens into LLM prompts. We built an open, interoperable **QA & trust building block** for the Open Agentic Web: a WWAW MVP 0.3 browser-native diagnostic node that isolates raw traces in local `sly_data`, composes peer networks locally after visitor consent, and emits Gatekeeper-verified Playwright `.spec.ts` reproduction tests.

### What it does
**ReproWeb Agent** is a **WWAW MVP Profile 0.3** Open Agentic Website built on our open-source **ReproSnap** causal browser engine:
1. **Declarative WWAW MVP 0.3 Discovery & Execution**: Publishes `/agent-manifest.json`, `/reproweb.network.json` (`function` objects, acyclic `tools[]` graph, `max_steps`/`max_depth`/`timeout_ms`, per-agent `sly_data` allow policy), `/links.json`, `/agent-mcp.json`, and `/.well-known/agent-card.json`—and dynamically loads and validates the published graph in-browser (`Public bundle: 5/5 PASS`).
2. **Enforced `sly_data` Private Context Isolation**: Raw browser traces stay inside `SlyDataVault` (`sly_data.raw_trace`). Only `causal_privacy_analyzer` is allowed to read `raw_trace` locally to redact JWTs, Bearer tokens, API keys, cookies, emails, and cards; downstream `playwright_spec_builder` is policy-blocked from reading `raw_trace` and logs the enforcement proof.
3. **Honest Gatekeeper & Real LLM Self-Correction**:
   - In **Deterministic Sandbox Mode (Free, No Key)**, judges get instant, zero-friction verification with runnable Playwright `.spec.ts` output (valid route globs, RFC 2606 safe email placeholder, `Promise.all` + `waitForResponse` race assertions) and a real Web Crypto `SHA-256` audit seal issued only on Gatekeeper PASS.
   - In **Live BYOK / Mozilla Otari Mode**, the user's chosen LLM generates the Playwright spec; if `conformance_gatekeeper` catches a real defect (leaked secret, missing assertion, broken glob, missing race guard), it feeds the exact rejection reasons back for a real Round 2 LLM self-correction.
4. **RFC 2119 Compliant BYOK & Mozilla Otari Router**: Supports Mozilla Otari (US `api.otari.ai` / EU `eu.api.otari.ai` / custom Router Base URL), OpenAI, Anthropic, and Google Gemini (strictly via `x-goog-api-key` header — never URL query params), stores settings only in `sessionStorage` with a 1-click **Delete Saved Profile** button, and halts with a clear setup error if a BYOK key is omitted.
5. **Consent-Gated Peer Network Composition & Real MCP `2025-03-26`**: Visitors can discover any remote WWAW site's `agent-manifest.json`, inspect an explicit **Consent Gate** guaranteeing zero BYOK/`sly_data` leakage, and compose the peer `.network.json` locally in their browser. External clients can also call `/api/agent` via standard MCP `2025-03-26` Streamable HTTP (`initialize`, `tools/list`, `tools/call`).

### How we built it
- **Shared Pure-TS Core (`src/core/`)**: `network-graph.ts`, `injection-guard.ts` (OWASP Agentic Security indirect prompt-injection detector), `peer-composer.ts`, `masking.ts` (ReproSnap-unified 11-rule redaction incl. Google `AIza`/Slack/Basic Auth/URL creds/query secrets), `causal-chain.ts`, `log-parser.ts`, `playwright-gen.ts` (`getByTestId` + `pageerror`), `audit-seal.ts` (tamper-evident `Verify Seal` + MCP `verify_audit_seal`), `spec-validator.ts`, and `a2a-inspector.ts` shared directly by both the React browser runtime and Vercel Serverless `/api/agent`.
- **5-Gate Self-Verification**: Strict `tsc --noEmit`, **Vitest 34/34 PASS**, `vite build`, Chromium **Playwright E2E 2/2 PASS**, and live production QA (`npm run verify:prod` covering all 6 WWAW 0.3 endpoints, strict CSP, and all 3 MCP `2025-03-26` tools).

---

## 2. 1분 50초(110초) 본인 음성 데모 영상 스크립트 & 큐시트

> **녹화 팁**: 마이크 또렷하게, BGM 끄기, 브라우저 1280×720(또는 1920×1080 125% 확대), 로딩/타이핑 구간 컷편집, **총 길이 1:45 ~ 1:55 엄수**.

| 구간 | 화면 조작 (Cue) | 본인 영어 대본 (읽기용 · 약 225단어) |
| :--- | :--- | :--- |
| **0:00 ~ 0:08**<br>*(3초 훅)* | 라이브 URL 메인 화면 풀샷 | *"Hi, I'm Jungkyu. When web agents crash in real browsers, they fail silently or leak tokens into prompts. **ReproWeb Agent** is a WWAW MVP 0.3 diagnostic node that turns browser crashes into verified Playwright tests with zero secret leaks."* |
| **0:08 ~ 0:26**<br>*(WWAW 0.3 번들 실증)* | 상단 `Public bundle: 5/5 PASS` → `agent-manifest.json`, `network.json`(`function` 객체·`tools[]`·`sly_data`), `links.json` 확인 | *"On load, the browser follows our published `agent-manifest.json` to `reproweb.network.json`, `links.json`, and `agent-mcp.json`—verifying acyclic `tools` routing, `function` schemas, and `sly_data` policies live."* |
| **0:26 ~ 0:44**<br>*(RFC 2119 BYOK & Otari)* | `BYOK / Mozilla Otari Settings` 열기 → US/EU Router Base URL 프리셋·키 미입력 Setup Error·`Delete Saved Profile` 1클릭 시연 | *"Users can bring their own key via Mozilla Otari US or EU, OpenAI, Anthropic, or Gemini—always via headers, never in URLs, deletable in one click—or test immediately in our free deterministic sandbox."* |
| **0:44 ~ 1:16**<br>*(라이브 Fetch 레이스 → 선언형 그래프 · `sly_data` · SHA-256)* | `Pay $49 (Double-Click)` 2회 클릭 → 중앙 선언형 그래프 실행 순서 & `sly_data` 차단 로그(`playwright_spec_builder · raw_trace: BLOCKED`) → 우측 `APPROVED_CHECKPOINT`, `Unmasked Leaks: 0`, `SHA-256 Audit Seal`, `Download .spec.ts` 확인 | *"Watch as I double-click Pay $49. It captures a live duplicate checkout race, isolates the raw trace in local `sly_data`, redacts the Bearer token before downstream agents run—proving `raw_trace` is blocked for the spec builder—and emits a runnable Playwright `.spec.ts` sealed with SHA-256."* |
| **1:16 ~ 1:36**<br>*(WWAW 0.3 Peer Composition & MCP)* | 하단 `Discover Peer (WWAW 0.3)` 클릭 → Consent Gate 확인 → `Approve Consent & Compose Locally` → `WWAW 0.3 GRAPH VALID` + `BYOK/sly_data Sent to Peer: NO` 확인 | *"For true Open Agentic Web interoperability, our Peer Composer discovers remote `agent-manifest.json` networks, shows an explicit consent gate guaranteeing zero BYOK or `sly_data` leakage, and validates the peer graph locally—while `/api/agent` serves real MCP 2025-03-26 Streamable HTTP."* |
| **1:36 ~ 1:50**<br>*(검증 & 마무리)* | 터미널 `tsc · Vitest 34/34 · vite build · Playwright E2E 2/2 · verify:prod PASS` 노출 | *"Built with shared pure TypeScript modules, OWASP prompt-injection guards, tamper-evident SHA-256 verification, 34 unit and protocol tests, and live Chromium E2E checks—100% open-source MIT. Thank you!"* |
