import { useState } from "react";
import { parseAuthConfig } from "./auth/auth-gate.ts";
import { LoginGate } from "./auth/login-gate.tsx";
import { sampleEdges, sampleNodes } from "./canvas/sample-flow.ts";
import { StudioCanvas } from "./canvas/studio-canvas.tsx";
import { ChatPanel } from "./chat/chat-panel.tsx";
import type { ModelOption } from "./chat/model-selector.tsx";
import { BACKEND_SERVICES } from "./components/backend-services.ts";
import { useConnectivity } from "./components/offline-banner.tsx";
import { loadTourState, saveTourState } from "./components/onboarding-tour.tsx";
import { ServiceStatus } from "./components/service-status.tsx";
import { type SpotlightStep, SpotlightTour } from "./components/spotlight-tour.tsx";
import { Button } from "./components/ui/button.tsx";
import { RagWorkspace } from "./rag/rag-workspace.tsx";

type StudioTab = "canvas" | "chat" | "rag";

const STUDIO_MODELS: readonly ModelOption[] = [
  {
    id: "~openai/gpt-luna-latest",
    label: "GPT Luna Latest",
    provider: "OpenAI",
    pricing: { prompt: 0.0000001, completion: 0.0000005, contextLength: 1_050_000 },
  },
  {
    id: "~anthropic/claude-haiku-latest",
    label: "Claude Haiku Latest",
    provider: "Anthropic",
    pricing: { prompt: 0.0000001, completion: 0.0000005, contextLength: 1_000_000 },
  },
  {
    id: "~deepseek/deepseek-flash-latest",
    label: "DeepSeek Flash Latest",
    provider: "DeepSeek",
    pricing: { prompt: 0.000000034, completion: 0.0000006, contextLength: 1_048_576 },
  },
  {
    id: "qwen/qwen4-35b-a3b",
    label: "Qwen4 35B A3B",
    provider: "Qwen",
    pricing: { prompt: 0.00000002, completion: 0.00000015, contextLength: 1_048_576 },
  },
  {
    id: "~google/gemini-flash-latest",
    label: "Gemini Flash Latest",
    provider: "Google",
    pricing: { prompt: 0.0000015, completion: 0.0000075, contextLength: 1_048_576 },
  },
];

const STUDIO_TOUR_STEPS: readonly SpotlightStep[] = [
  {
    id: "canvas",
    target: '[data-tour="canvas-area"]',
    area: "Fluxo (Canvas)",
    title: "1. Pipeline visual pré-configurado",
    description:
      "Aqui você monta e edita o fluxo completo: Prompt → Cache semântico (Rust) e RAG híbrido (Python/pgvector) → Gateway OpenRouter (Go) → Avaliação. Clique em qualquer nó para ver seus parâmetros reais.",
    shortcut: "Ctrl+K",
  },
  {
    id: "chat",
    target: '[data-tour="tab-chat"]',
    area: "Chat ao vivo",
    title: "2. Teste respostas reais da OpenRouter",
    description:
      "Clique aqui para conversar em streaming SSE usando a chave protegida no servidor, alternar entre GPT Luna Latest, Claude Haiku Latest, DeepSeek Flash Latest, Qwen4 35B e Gemini Flash Latest, e acompanhar TTFT, tokens e custo.",
    shortcut: "Enter",
  },
  {
    id: "rag",
    target: '[data-tour="tab-rag"]',
    area: "Base RAG",
    title: "3. Indexe e busque seus documentos",
    description:
      "Envie arquivos .md, .txt ou .json para o PostgreSQL/pgvector e teste a busca híbrida (vetorial + texto com RRF). Já indexamos um guia de exemplo para você testar com 1 clique.",
  },
  {
    id: "status",
    target: '[data-tour="status-btn"]',
    area: "Saúde ao vivo",
    title: "4. Monitore os 3 serviços em tempo real",
    description:
      "Este indicador mostra se Gateway (Go), Cache semântico (Rust) e RAG (Python) estão respondendo normalmente.",
  },
  {
    id: "tutorial",
    target: '[data-tour="tutorial-btn"]',
    area: "Ajuda",
    title: "5. Reabra este guia quando quiser",
    description:
      "Se precisar rever qualquer etapa, basta clicar em Tutorial aqui no topo. Bom teste!",
  },
];

const readEnv = (key: "VITE_STUDIO_AUTH_USER" | "VITE_STUDIO_AUTH_HASH") => {
  const value: unknown = import.meta.env[key];
  return typeof value === "string" ? value : undefined;
};

const authConfig = parseAuthConfig({
  VITE_STUDIO_AUTH_USER: readEnv("VITE_STUDIO_AUTH_USER"),
  VITE_STUDIO_AUTH_HASH: readEnv("VITE_STUDIO_AUTH_HASH"),
});

function StudioShell({ onLogout, showLogout }: { onLogout: () => void; showLogout: boolean }) {
  const [tab, setTab] = useState<StudioTab>("canvas");
  const [showStatus, setShowStatus] = useState(false);
  const [tourOpen, setTourOpen] = useState(() => !loadTourState().completed);
  const [tourKey, setTourKey] = useState(0);
  const connectivity = useConnectivity(BACKEND_SERVICES);
  const upCount = connectivity.up.length;

  const reopenTour = () => {
    setTab("canvas");
    saveTourState({ step: 0, completed: false });
    setTourKey((k) => k + 1);
    setTourOpen(true);
  };

  return (
    <main className="flex h-dvh flex-col">
      <header className="relative flex flex-wrap items-center justify-between gap-3 border-b bg-surface px-gutter py-2.5">
        <div className="min-w-0">
          <h1 className="font-semibold text-lg leading-tight">Agent Studio</h1>
          <p className="text-muted-foreground text-xs">Canvas visual de agentes e host MCP.</p>
        </div>

        <nav aria-label="Áreas do Agent Studio" className="flex items-center gap-1">
          <Button
            data-tour="tab-canvas"
            variant={tab === "canvas" ? "primary" : "ghost"}
            size="sm"
            aria-pressed={tab === "canvas"}
            onClick={() => setTab("canvas")}
          >
            Fluxo (Canvas)
          </Button>
          <Button
            data-tour="tab-chat"
            variant={tab === "chat" ? "primary" : "ghost"}
            size="sm"
            aria-pressed={tab === "chat"}
            onClick={() => setTab("chat")}
          >
            Chat ao vivo
          </Button>
          <Button
            data-tour="tab-rag"
            variant={tab === "rag" ? "primary" : "ghost"}
            size="sm"
            aria-pressed={tab === "rag"}
            onClick={() => setTab("rag")}
          >
            Base RAG
          </Button>
        </nav>

        <div className="flex items-center gap-2">
          <Button
            data-tour="status-btn"
            variant="secondary"
            size="sm"
            onClick={() => setShowStatus((prev) => !prev)}
          >
            Status ({upCount}/{BACKEND_SERVICES.length})
          </Button>
          <Button data-tour="tutorial-btn" variant="ghost" size="sm" onClick={reopenTour}>
            Tutorial
          </Button>
          {showLogout ? (
            <Button variant="ghost" size="sm" onClick={onLogout}>
              Sair
            </Button>
          ) : null}
        </div>

        {showStatus ? (
          <div className="absolute top-full right-gutter z-30 mt-2 w-72 rounded-lg border border-border bg-surface p-3 shadow-lg">
            <ServiceStatus services={BACKEND_SERVICES} connectivity={connectivity} />
          </div>
        ) : null}
      </header>

      {tab === "canvas" ? (
        <div data-tour="canvas-area" className="relative flex min-h-0 flex-1 flex-col">
          <StudioCanvas
            className="min-h-0 flex-1"
            initialNodes={sampleNodes}
            initialEdges={sampleEdges}
            draftId="studio-default"
          />
        </div>
      ) : tab === "chat" ? (
        <div className="min-h-0 flex-1 overflow-hidden p-gutter">
          <ChatPanel
            endpoint="/v1/chat/completions"
            model="~openai/gpt-luna-latest"
            models={STUDIO_MODELS}
            className="mx-auto h-full max-w-4xl"
          />
        </div>
      ) : (
        <RagWorkspace />
      )}

      <SpotlightTour
        key={tourKey}
        steps={STUDIO_TOUR_STEPS}
        open={tourOpen}
        onClose={() => setTourOpen(false)}
      />
    </main>
  );
}

export function App() {
  return (
    <LoginGate config={authConfig}>
      {(auth) => <StudioShell showLogout={auth.enabled} onLogout={auth.logout} />}
    </LoginGate>
  );
}
