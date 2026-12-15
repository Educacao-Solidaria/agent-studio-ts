# Changelog

Todas as mudanças notáveis do **Agent Studio TS** estão documentadas neste arquivo.

O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o versionamento segue [SemVer](https://semver.org/lang/pt-BR/).

## [1.0.0] - 2026-12-15

### Fase 1 — Fundação, CI/CD e Contratos
- Schemas Zod compartilhados na raiz (`src/types/domain.ts`, `src/types/nodes.ts`, `src/types/sse.ts`, `src/types/telemetry.ts`) e validação de fluxos (`src/validation/schemas.ts`).
- Design system em OKLCH (`apps/web/src/styles/globals.css`), auditoria `axe-core` WCAG 2.1 A/AA (`apps/web/e2e/a11y.spec.ts`) e regressão visual Playwright.
- Imagem Docker multi-stage com `nginx-unprivileged` (`USER 101`) e CSP estrita (`script-src 'self'`).

### Fase 2 — Canvas Visual & Host MCP
- Editor visual de grafos (`@xyflow/react`), formulários tipados por tipo de nó (`gateway`, `cache`, `rag`, `prompt`, `eval`, `custom`), templates e linter em tempo real.
- Suporte a subgrafos encapsulados, histórico de fluxo (undo/redo) e cliente MCP.

### Fase 3 — Chat, Streaming SSE, RAG & Credenciais
- `ChatPanel` com streaming SSE resiliente (`Last-Event-ID`), `StreamMetricsBar` (TTFT/TPS ao vivo), `FeedbackWidget` e citações RAG (`RagCitationList`).
- `RagBrowser` (agrupamento por documento, filtros e scores RRF/denso/esparso) e upload UTF-8 (`indexDocument`).
- `EnvManager` para edição, validação e importação/exportação `.env` com mascaramento de segredos.

### Fase 4 — Observabilidade, Evals & Qualidade
- `TraceWaterfall` (SVG puro CSP-safe), `EvalRadar` (fidelidade/relevância/contexto), `HallucinationViewer` e `ResponseDiffViewer`.
- `RequestHistoryTable`, `QualityAlerts` (metas 85%, 800 ms TTFT, 1% erro), `ExecutiveDashboard` e suíte E2E `observability.spec.ts`.

### Fase 5 — Runtime Config, Onboarding, Documentação & Release v1.0.0
- Injeção de configurações em runtime via `window.__AGENT_STUDIO_CONFIG__` e `/env.js` (`apps/web/docker/gen-env.sh`).
- `OnboardingTour` interativo com persistência em `localStorage` e atalhos de teclado.
- `docs/developer-manual.md`, `docs/design-system.md` e `docs/releases/v1.0.0.md` celebrando o marco de **400 PRs** no ecossistema.
