# Manual do Desenvolvedor e Guia de Criação de Fluxos

Guia técnico de referência para desenvolver no **Agent Studio TS**, configurar variáveis em runtime, modelar fluxos de agentes e validar acessibilidade, CSP e snapshots visuais.

## 1. Arquitetura do Monorepo

- **Contratos e engine na raiz (`src/`)**:
  - `src/types/domain.ts`, `src/types/nodes.ts`, `src/types/sse.ts` e `src/types/telemetry.ts`: schemas Zod e tipos compartilhados (`ChatMessage`, `StudioNode`, `SSEEvent`, `NodeExecutionSpan`, `PipelineExecutionTrace`).
  - `src/validation/schemas.ts`: validação de configuração dos nós e pipelines.
  - `tests/*.test.ts`: suíte unitária executada via `npm test` na raiz (`node --test tests/*.test.ts`).
- **Aplicação Web (`apps/web/`)**:
  - `apps/web/src/canvas/`: editor visual de fluxos, formulários por nó e templates.
  - `apps/web/src/chat/`: `ChatPanel`, streaming SSE, `StreamMetricsBar` (TTFT/TPS), `FeedbackWidget` e citações RAG (`RagCitationList`).
  - `apps/web/src/rag/`: `RagBrowser` (navegador de documentos e chunks `SearchResult`) e `indexDocument` (`POST /api/v1/index`).
  - `apps/web/src/telemetry/`: `TraceWaterfall`, `EvalRadar`, `HallucinationViewer`, `RequestHistoryTable`, `ResponseDiffViewer`, `QualityAlerts` e `ExecutiveDashboard`.
  - `apps/web/src/credentials/`: `EnvManager` para edição e importação/exportação `.env` com redação de segredos.
  - `apps/web/src/components/`: componentes base UI e `OnboardingTour`.

## 2. Configuração em Runtime (`/env.js`) e CSP Estrita

O nginx de produção (`apps/web/docker/nginx.conf`) aplica `Content-Security-Policy` com `script-src 'self'` (sem `<script>` inline).

- `apps/web/index.html` carrega `/env.js` da própria origem antes de `/src/main.tsx`.
- `apps/web/public/env.js` define `window.__AGENT_STUDIO_CONFIG__` padrão; em containers, `apps/web/docker/gen-env.sh` gera `/srv/studio/env.js` a partir de variáveis de ambiente:
  - `VITE_GATEWAY_URL`: URL base ou caminho relativo do `flow-gateway-go` (padrão `""`, mesma origem `/v1/`).
  - `VITE_RAG_URL`: URL base ou caminho relativo do `brain-router-py` (padrão `""`, mesma origem `/api/`).
  - `VITE_DEFAULT_MODEL`: modelo padrão selecionado no chat.
  - `VITE_ENVIRONMENT`: `development`, `staging` ou `production`.
  - `VITE_ENABLE_TELEMETRY`: `"true"` ou `"false"`.
- `apps/web/src/lib/runtime-config.ts` aplica precedência `window.__AGENT_STUDIO_CONFIG__` > `import.meta.env` > defaults seguros, bloqueando esquemas inseguros (`javascript:`, `data:`, `vbscript:`, `file:`) e credenciais em URL.

## 3. Guia de Criação de Fluxos e Nós

1. **Escolha os nós do pipeline**: os tipos suportados pelo contrato são `gateway`, `cache`, `rag`, `prompt`, `eval` e `custom`.
2. **Conecte portas compatíveis**: o linter de pipeline valida ciclos, nós isolados, portas desconectadas e subgrafos encapsulados antes da execução.
3. **Integre execução e streaming SSE**:
   - Chat e ferramentas MCP: `POST /v1/chat/completions` com `stream: true` e header W3C `traceparent`.
   - Indexação e busca híbrida RAG: `POST /api/v1/index` (`.md`, `.txt`, `.json` até 2 MiB) e `POST /api/v1/search`.
4. **Inspecione telemetria e qualidade**: utilize `TraceWaterfall` para latência por span, `EvalRadar` e `HallucinationViewer` para fidelidade/embasamento e `QualityAlerts` para violações de meta (85% qualidade, 800 ms TTFT, 1% erro).

## 4. Acessibilidade (WCAG AA), Testes e Snapshots Visuais

- **WCAG 2.1 A/AA**: `apps/web/e2e/a11y.spec.ts` executa `axe-core` em todas as stories nos temas `light` e `dark` (contraste >= 4.5:1, `aria-label` alinhado ao texto visível, sem roles inválidos em listas).
- **Snapshots Visuais**: novas stories geram PNGs candidatos no job `visual` (`apps/web/e2e/visual/__snapshots__/`). Revise visualmente antes de commitar.

## 5. Comandos e Checklist de Contribuição

Na raiz do repositório:
- `npm test` — testes de contratos, schemas, linter de pipeline, SSE e drift-guard de documentação.

Em `apps/web/`:
- `pnpm lint` — formatação e lint via Biome.
- `pnpm typecheck` — verificação TypeScript (`tsc --noEmit`).
- `pnpm test` — suíte Vitest (unitários e componentes).
- `pnpm build` e `pnpm build-storybook` — builds de produção e catálogo Storybook.
- `pnpm test:e2e` e `pnpm test:visual` — suítes Playwright (a11y, streaming, observabilidade e regressão visual).

Mantenha cada PR coeso entre **100 e 500 LOC** (excluindo snapshots PNG binários) e nunca altere os cabeçalhos CSP ou rotas de proxy do nginx sem decisão explícita.
