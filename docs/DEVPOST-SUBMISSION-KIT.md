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
1. **Declarative WWAW MVP 0.3 Discovery & Interactive Live SVG Topology**: Publishes `/agent-manifest.json`, `/reproweb.network.json` (`function` objects, acyclic `tools[]` graph, `max_steps`/`max_depth`/`timeout_ms`, per-agent `sly_data` allow policy), `/links.json` (with `imports[]` federated peer linking), `/agent-mcp.json`, and `/.well-known/agent-card.json`—and renders an interactive live **SVG Network Topology & `sly_data` Vault Boundary Visualizer** in-browser (`Public bundle: 5/5 PASS`).
2. **Enforced `sly_data` Private Context Isolation**: Raw browser traces stay inside `SlyDataVault` (`sly_data.raw_trace`). Only `causal_privacy_analyzer` is allowed to read `raw_trace` locally to redact JWTs, Bearer tokens, Google `AIza`/Slack/Stripe/Basic Auth/URL credentials, cookies, emails, and cards; downstream `playwright_spec_builder` is policy-blocked from reading `raw_trace` with a live red-shield enforcement proof right on the topology graph.
3. **Honest Gatekeeper, Real LLM Self-Correction & 1-Click Cryptographic Tamper Proof**:
   - In **Deterministic Sandbox Mode (Free, No Key)**, judges get instant, zero-friction verification with runnable Playwright `.spec.ts` output (`getByTestId`, `pageerror`, valid route globs, RFC 2606 safe email placeholder, `Promise.all` + `waitForResponse` race assertions) and a real Web Crypto `SHA-256` audit seal issued only on Gatekeeper PASS.
   - Click **`Simulate 1-Line Tamper`** beside `Verify Seal` to mutate 1 assertion line and immediately watch the SHA-256 verifier catch tampering (`Seal Mismatch!`), then click `Restore Authentic Spec` to re-verify (`Seal Verified ✓`).
   - In **Live BYOK / Mozilla Otari Mode**, the user's chosen LLM generates the Playwright spec; if `conformance_gatekeeper` catches a real defect (leaked secret, missing assertion, broken glob, missing race guard), it feeds the exact rejection reasons back for a real Round 2 LLM self-correction.
4. **RFC 2119 Compliant BYOK & Mozilla Otari Router**: Supports Mozilla Otari (US `api.otari.ai` / EU `eu.api.otari.ai` / custom Router Base URL), OpenAI, Anthropic, and Google Gemini (strictly via `x-goog-api-key` header — never URL query params), stores settings only in `sessionStorage` with a 1-click **Delete Saved Profile** button, and halts with a clear setup error if a BYOK key is omitted.
5. **Consent-Gated Federated Peer Composition, OWASP Prompt-Injection Defense & Real MCP `2025-03-26`**:
   - Ships with an independent published WWAW 0.3 specialist peer (`/peers/remediation-advisor/agent-manifest.json` → `patch_architect` → `idempotency_auditor`, `owasp_header_reviewer`). Composing it locally after explicit visitor consent dynamically attaches the Federated Peer node onto the live SVG Topology Graph with `BYOK=NO · sly_data=NO`.
   - Click **`Simulate Hostile Peer (Prompt Injection Defense)`** to see our OWASP Agentic Security guard catch indirect prompt injection & BYOK exfiltration attempts before network download and lock out unsafe composition.
   - External clients can call `/api/agent` via standard MCP `2025-03-26` Streamable HTTP (`initialize`, `tools/list`, `tools/call`: `diagnose_and_synthesize_repro`, `validate_wwaw_manifest`, `verify_audit_seal`).

### Official Judging Criteria Alignment (4 × 25%)
| Judging Criterion | Clickable Proof on Live URL (`https://reproweb-agent.vercel.app`) |
| :--- | :--- |
| **1. Technological Implementation** | Official Stage 1 `conformance/check_site.mjs` **PASS** (`S1–S2`, `M1–M5`, `L1`, `N1–N12` incl. `N10 network.grounded`, `R1 runtime.reference`, `P1 page.runs`, `P3 page.grounded`, `P6 page.key`), declarative acyclic graph + grounded `website_*` site actions (`website_diagnose_browser_trace`, `website_verify_audit_seal`), `SlyDataVault` policy block, real MCP `2025-03-26` + A2A `message/send` + SSRF protection (`18/18 verify:prod`), RFC 2119 browser-direct BYOK (visitor keys NEVER sent to our server) + strict CSP, **Vitest 49/49** & **Playwright E2E 6/6** (desktop + 390px mobile). |
| **2. Design** | Executive 3-column workbench + interactive live SVG Network Topology & `sly_data` Vault visualizer + clickable node policy inspector + 0px overflow on 375px mobile & 1440px desktop. |
| **3. Potential Impact** | Zero-friction real-world QA workflow: paste any raw stack trace/HTTP error or trigger a live checkout race → get a zero-leak, tamper-evident Playwright `.spec.ts` CI regression test in seconds. |
| **4. Quality of the Idea** | Combines **local `sly_data` privacy vault + federated specialist WWAW peer composition + interactive 1-line SHA-256 tamper proof + OWASP prompt-injection consent gate** as an open trust layer for the Agentic Web. |

### How we built it
- **Shared Pure-TS FSD 2.1 Core (`src/entities/repro-trace/`, `src/features/agent-runtime/`, `src/shared/lib/`)**: `network-graph.ts`, `injection-guard.ts` (OWASP Agentic Security indirect prompt-injection detector), `peer-composer.ts`, `masking.ts` (ReproSnap-unified 12-rule redaction incl. PEM private keys, Perplexity/xAI/Linear/Supabase/Resend, Google `AIza`/Slack/Basic Auth/URL creds/query secrets), `causal-chain.ts`, `log-parser.ts`, `playwright-gen.ts` (`getByTestId` + `pageerror`), `audit-seal.ts` (tamper-evident `Verify Seal` + MCP `verify_audit_seal`), `spec-validator.ts`, and `a2a-inspector.ts` shared directly by both the React browser runtime and Vercel Serverless `/api/agent`.
- **6-Gate Self-Verification**: Strict `tsc --noEmit`, **Vitest 49/49 PASS**, `vite build`, Chromium **Playwright E2E 6/6 PASS** (desktop + 390px mobile), live production QA (`npm run verify:prod` **18/18 PASS** covering WWAW 0.3 + federated peer endpoints, strict CSP, MCP `2025-03-26`, A2A `message/send`, and SSRF blocking), and Cognizant's official Stage 1 conformance suite (`node conformance/check_site.mjs` **PASS**).

---

## 2. 1분 50초(110초) 본인 음성 데모 영상 스크립트 & 큐시트

> **녹화 팁**: 마이크 또렷하게, BGM 끄기, 브라우저 1280×720(또는 1920×1080 125% 확대), 로딩/타이핑 구간 컷편집, **총 길이 1:45 ~ 1:55 엄수**.

| 구간 | 화면 조작 (Cue) | 본인 영어 대본 (읽기용 · 약 230단어) |
| :--- | :--- | :--- |
| **0:00 ~ 0:08**<br>*(3초 훅)* | 라이브 URL 메인 화면 풀샷 | *"Hi, I'm Jungkyu. When web agents crash in real browsers, they fail silently or leak tokens into prompts. **ReproWeb Agent** is a WWAW MVP 0.3 diagnostic node that turns browser crashes into tamper-evident Playwright tests with zero secret leaks."* |
| **0:08 ~ 0:24**<br>*(WWAW 0.3 번들 & SVG 토폴로지)* | 상단 `Public bundle: 5/5 PASS` → 중앙 `Live WWAW 0.3 Network Topology & sly_data Vault` 노드 클릭 | *"On load, the browser verifies our published `agent-manifest.json`, `reproweb.network.json`, `links.json`, and `agent-mcp.json` live, and renders the declarative DAG with an explicit browser-local `sly_data` vault boundary."* |
| **0:24 ~ 0:42**<br>*(RFC 2119 BYOK & Otari)* | `BYOK / Mozilla Otari Settings` → US/EU 프리셋 · 키 미입력 Setup Error · `Delete Saved Profile` 1클릭 | *"Visitors can bring their own key via Mozilla Otari US or EU, OpenAI, Anthropic, or Gemini—always via headers, never in URLs, deletable in one click—or test immediately in our free deterministic sandbox."* |
| **0:42 ~ 1:14**<br>*(라이브 레이스 → 토폴로지 · 1-Line Tamper Proof)* | `Pay $49 (Double-Click)` 2회 클릭 → SVG 토폴로지 `✕ raw_trace DENIED ✓` + `APPROVED_CHECKPOINT` → `Simulate 1-Line Tamper` 클릭(`Seal Mismatch!`) → `Restore Authentic Spec`(`Seal Verified ✓`) | *"Watch as I double-click Pay $49. It captures a real checkout 409 race, redacts the Bearer token inside local `sly_data`—blocking `raw_trace` from the spec builder—and seals the runnable Playwright `.spec.ts` with SHA-256. Mutating even one line instantly triggers a tamper alert."* |
| **1:14 ~ 1:38**<br>*(Federated Peer Composition & Hostile Peer Defense)* | 하단 `Discover Peer` (기본값 `remediation_advisor`) → `Approve Consent & Compose Locally` → 상단 SVG에 `Peer: remediation_advisor COMPOSED ✓` 연결 확인 → `Simulate Hostile Peer` 클릭(`INJECTION RISK` 차단) | *"Next, our Consent-Gated Peer Composer discovers an independent WWAW 0.3 specialist peer, composes it locally onto the live graph with zero BYOK or `sly_data` leakage, and automatically blocks hostile prompt-injection peers before download—while `/api/agent` serves real MCP 2025-03-26 Streamable HTTP."* |
| **1:38 ~ 1:50**<br>*(검증 & 마무리)* | 터미널 `Vitest 49/49 · Playwright E2E 6/6 · verify:prod 18/18 · Official Stage 1 Conformance PASS` 노출 | *"Backed by 49 unit and protocol tests, 6 desktop and mobile E2E checks, 18 live production checks, and a full Stage 1 conformance pass—100% open-source MIT. Thank you!"* |
