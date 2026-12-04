# ReproWeb Agent 작업 지침

- 이 저장소는 **Open Agentic Web Challenge** 출품작이자 **ReproSnap 생태계의 재사용 가능한 오픈소스 진단 노드**다.
- 핵심 도메인 로직(`src/core/*`)은 프레임워크에 종속되지 않는 순수 TypeScript 모듈로 유지하고 단위 테스트 100% 통과를 강제한다.
- 모든 외부 LLM 호출(BYOK / Mozilla Otari) 전에 반드시 `maskSecrets()`로 로컬 시크릿·PII를 마스킹한다. API 키는 `sessionStorage`에만 임시 보관하며 서버에 영구 저장하지 않는다.
- 커밋·배포 전 필수 QA 게이트:
  1. `npm run typecheck` (`tsc --noEmit`)
  2. `npm test` (`vitest run` — 코어·런타임·Stage 1 Conformance 검증 포함)
  3. `npm run build` (`vite build` — `dist/` 내 4종 표준 파일 포함 확인)
