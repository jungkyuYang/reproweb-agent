# ReproWeb Agent — WWAW MVP 0.3 Diagnostic Node

[![Live Demo](https://img.shields.io/badge/Live%20Demo-reproweb--agent.vercel.app-0f766e?style=for-the-badge&logo=vercel&logoColor=white)](https://reproweb-agent.vercel.app)
[![CI](https://github.com/jungkyuYang/reproweb-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/jungkyuYang/reproweb-agent/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](./LICENSE)

> **Open Agentic Web Challenge (Cognizant · MIT NANDA · Mozilla Otari · AWS)** submission built on the open-source [ReproSnap](https://github.com/jungkyuYang/reprosnap) causal browser debugging engine.

![ReproWeb Agent Live WWAW 0.3 Topology, sly_data Vault Isolation & Verified Playwright Spec](docs/screenshots/01-hero-live-race.png)

## How can I try it without an API key?

Open the [live demo](https://reproweb-agent.vercel.app/) and confirm **Sandbox (Free)** is active. Select **Run Sample Checkout Race** to process the bundled trace. Inspect the generated Playwright spec and its SHA-256 audit seal. This sample uses a deterministic local runtime and requires no account, API key, or real checkout.

## Quick Try (`/api/agent` MCP 2025-03-26 Streamable HTTP)
```bash
curl -sS https://reproweb-agent.vercel.app/api/agent
curl -sS -X POST https://reproweb-agent.vercel.app/api/agent \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

> **Story, Process & ADRs**: See [Product Story & Evidence](docs/PRODUCT-STORY-AND-EVIDENCE.md) and [Architecture Decision Records](docs/ARCHITECTURE-DECISIONS.md) (`Vitest 47/47 PASS`, `Playwright E2E 6/6 PASS` across desktop & 390px mobile, `npm run verify:prod` **18/18 PASS**, Official Stage 1 `conformance/check_site.mjs` **PASS**).

## What It Does
**ReproWeb Agent** is a **WWAW MVP Profile 0.3** Open Agentic Website that turns raw browser failure traces (DOM clicks, failed network calls, console errors) into **Gatekeeper-verified, SHA-256 tamper-evident Playwright (`.spec.ts`) reproduction tests** with an **interactive live SVG Network Topology & `sly_data` Vault Boundary visualizer**, **consent-gated Federated Peer Composition** (including an independent published specialist peer `/peers/remediation-advisor/` + 1-click OWASP hostile-peer prompt-injection defense), and a **standard MCP `2025-03-26` Streamable HTTP** server.

## Open Agentic Web (WWAW MVP 0.3) Conformance Artifacts
* `/agent-manifest.json` — WWAW MVP 0.3 manifest (`networks[]`, `llm_router`, `linking.exports` at `/reproweb`, `agent_mcp`, `links_url`)
* `/reproweb.network.json` — Declarative 4-agent network (`function` objects, acyclic `tools[]` graph, `max_steps`/`max_depth`/`timeout_ms`, per-agent `sly_data` allow policy) dynamically loaded and executed by `src/runtime/agent-runner.ts`
* `/links.json` — WWAW MVP 0.3 `nsdeploy-link/v1` peer link directory (exports `reproweb`, imports `remediation_advisor`)
* `/peers/remediation-advisor/agent-manifest.json` — Independent WWAW MVP 0.3 federated specialist peer (`patch_architect` → `idempotency_auditor`, `owasp_header_reviewer`) composable in 1 click without transmitting caller BYOK or `sly_data`
* `/agent-mcp.json` — MCP `2025-03-26` Streamable HTTP tool catalog (`diagnose_and_synthesize_repro`, `validate_wwaw_manifest`, `verify_audit_seal`)
* `/.well-known/agent-card.json` — Optional A2A Agent Card (`skills`, `securitySchemes`: `byok_header` + `public_sandbox`)
* `/api/agent` — Real MCP `2025-03-26` (`initialize`, `notifications/initialized`, `tools/list`, `tools/call`) + REST endpoint sharing `src/core/*` directly
* **Live Self-Conformance Bar** — Fetches and validates all 5 public artifacts in-browser on load (`Public bundle: 5/5 PASS`).

## Architecture (Reusable Pure-TS Building Blocks)
* `src/core/network-graph.ts` — Declarative WWAW 0.3 graph parser, `function` object check, DFS cycle detector, bounded execution config, and `SlyDataVault` policy enforcer
* `src/core/injection-guard.ts` — OWASP Agentic Security indirect prompt-injection detector & sanitizer for untrusted browser logs and remote Peer manifests/networks
* `src/core/peer-composer.ts` — WWAW 0.3 consent-gated remote peer discovery (`agent-manifest.json` exact network match + prompt-injection scan) and client-side local composition with BYOK/`sly_data` isolation proofs
* `src/core/masking.ts` — ReproSnap-unified Zero-Leak redaction (JWT, Bearer/Basic auth, URL credentials, OpenAI/Anthropic/Google `AIza`/Slack/Stripe/GitHub/AWS keys, query/JSON secrets, cookies, emails, cards)
* `src/core/causal-chain.ts` — 2.5-second causal window extractor & duplicate request race detector
* `src/core/playwright-gen.ts` — Runnable Playwright `.spec.ts` synthesizer (`getByTestId`, `pageerror`, valid URL globs, RFC 2606 email placeholder, `Promise.all` + `waitForResponse`) + deterministic Gatekeeper validator
* `src/core/audit-seal.ts` — Shared Web Crypto `SHA-256` audit seal generator + tamper-evident verifier (`Verify Seal` UI & `verify_audit_seal` MCP tool)
* `src/core/spec-validator.ts` — 5-check public bundle validator (follows published manifest paths, validates entry agent, graph edges, cycles, `sly_data`, `links.json`, MCP, A2A)
* `src/runtime/byok-router.ts` — RFC 2119 compliant BYOK router (`Mozilla Otari` US/EU + custom Router Base URL, `OpenAI`, `Anthropic`, `Gemini` via `x-goog-api-key` header — never URL params; missing key halts with setup error; saved profile deletable in 1 click) + free Deterministic Sandbox mode

## Quick Start
```bash
npm install
npm run typecheck
npm test
npm run build
npm run test:e2e
npm run dev
```

## License
MIT
