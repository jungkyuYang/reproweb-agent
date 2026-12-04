# ReproWeb Agent — Open Agentic Web Diagnostic Node

> **Open Agentic Web Challenge (Cognizant · MIT NANDA · Mozilla Otari · AWS)** submission built on the open-source [ReproSnap](https://github.com/jungkyuYang/reprosnap) causal browser debugging engine.

## What It Does
**ReproWeb Agent** is a conforming **Open Agentic Website** that turns raw browser failure traces (DOM clicks, failed network calls, console errors) into **Gatekeeper-verified Playwright (`.spec.ts`) reproduction tests** with **Zero-Leak local secret masking**.

## Open Agentic Web Conformance Artifacts
* `/agent-manifest.json` — WWAW MVP `awp_version: "0.2"` manifest
* `/.well-known/agent-card.json` — A2A Agent Card (`skills`, `securitySchemes`: `byok_header` + `public_sandbox`)
* `/reproweb.network.json` — 4-agent network (`repro_front_man`, `causal_privacy_analyzer`, `playwright_spec_builder`, `conformance_gatekeeper`)
* `/agent-mcp.json` — MCP tool definition
* `/api/agent` — CORS-enabled JSON-RPC 2.0 / MCP serverless endpoint (`vercel.json` configured)
* **Live Self-Conformance Bar** — Fetches and validates all 4 artifacts in-browser on load.

## Architecture (Reusable Pure-TS Building Blocks)
* `src/core/masking.ts` — Local Zero-Leak secret & PII redaction (JWT, Bearer, API keys, AWS/GH tokens, emails, cards)
* `src/core/causal-chain.ts` — 2.5-second causal window extractor & duplicate POST race detector
* `src/core/playwright-gen.ts` — Deterministic Playwright `.spec.ts` synthesizer + Gatekeeper validator
* `src/core/spec-validator.ts` — Stage 1 Conformance validator
* `src/core/a2a-inspector.ts` — A2A Peer Discovery & Interoperability Inspector
* `src/runtime/byok-router.ts` — BYOK router (Mozilla Otari / OpenAI / Anthropic / Gemini) with zero-friction deterministic sandbox fallback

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
