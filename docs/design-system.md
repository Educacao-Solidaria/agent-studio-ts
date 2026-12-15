# Design System, Tokens e Guia de Componentes

Guia de referência visual e de acessibilidade do **Agent Studio TS** (`apps/web/`).

## 1. Design Tokens (`apps/web/src/styles/globals.css`)

Os tokens de cor usam espaço **OKLCH** em `:root` (tema claro) e alternam automaticamente via `@media (prefers-color-scheme: dark)` ou atributo explícito `[data-theme="dark"]` / `[data-theme="light"]`, expostos ao Tailwind pelo bloco `@theme inline`:

- **Superfícies e texto**: `--background`, `--foreground`, `--surface`, `--surface-foreground`, `--muted`, `--muted-foreground`
- **Ação e destaque**: `--primary`, `--primary-foreground`, `--accent`, `--accent-foreground`
- **Semântica e alertas**: `--success`, `--success-foreground`, `--warning`, `--warning-foreground`, `--danger`, `--danger-foreground`
- **Contornos e foco**: `--border`, `--input`, `--ring`

### Regras de Contraste (WCAG 2.1 AA >= 4,5:1)
- Utilize pares semânticos completos em componentes sólidos (ex.: `bg-danger text-danger-foreground`).
- Em fundos translúcidos (`bg-danger/15`, `bg-warning/10`), aplique `text-foreground` para preservar contraste >= 4,5:1 nos temas `light` e `dark`, combinando marcadores não cromáticos (sublinhado ondulado, prefixos `+`/`-` ou badges).

## 2. Foco, Teclado e CSP Estrita

- Todos os controles interativos usam `focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring`.
- O `aria-label` de botões com texto visível deve conter o rótulo visível (WCAG 2.5.3).
- Gráficos (`EvalRadar`, `TraceWaterfall`) usam SVG puro com classes Tailwind, compatível com `script-src 'self'` sem `style` inline inseguro.

## 3. Catálogo de Componentes Base (`apps/web/src/components/ui/`)

- `badge.tsx` (`badge.stories.tsx`): selos semânticos (`neutral`, `primary`, `success`, `warning`, `danger`).
- `button.tsx` (`button.stories.tsx`): botões `primary`, `secondary` e `ghost` nos tamanhos `sm`, `md` e `lg`.
- `input.tsx` e `textarea.tsx`: campos de formulário com estados `aria-invalid`.
- `dialog.tsx`, `dropdown-menu.tsx` e `tooltip.tsx`: overlays acessíveis com foco gerenciado (`overlays.stories.tsx`).

## 4. Componentes de Domínio e Stories

- **Onboarding**: `apps/web/src/components/onboarding-tour.tsx` (`OnboardingTour`)
- **Chat & Streaming**: `apps/web/src/chat/chat-panel.tsx`, `stream-metrics.tsx`, `feedback-widget.tsx`
- **RAG & Credenciais**: `apps/web/src/rag/rag-browser.tsx`, `apps/web/src/credentials/env-manager.tsx`
- **Observabilidade & Evals**: `apps/web/src/telemetry/trace-waterfall.tsx`, `eval-radar.tsx`, `hallucination-viewer.tsx`, `request-history.tsx`, `response-diff.tsx`, `quality-alerts.tsx`, `executive-dashboard.tsx`
