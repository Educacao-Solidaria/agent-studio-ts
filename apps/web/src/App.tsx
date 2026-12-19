import { useState } from "react";
import { parseAuthConfig } from "./auth/auth-gate.ts";
import { LoginGate } from "./auth/login-gate.tsx";
import { sampleEdges, sampleNodes } from "./canvas/sample-flow.ts";
import { StudioCanvas } from "./canvas/studio-canvas.tsx";
import { ChatPanel } from "./chat/chat-panel.tsx";
import type { ModelOption } from "./chat/model-selector.tsx";
import { BACKEND_SERVICES } from "./components/backend-services.ts";
import { useConnectivity } from "./components/offline-banner.tsx";
import {
  loadTourState,
  OnboardingTour,
  saveTourState,
  type TourStep,
} from "./components/onboarding-tour.tsx";
import { ServiceStatus } from "./components/service-status.tsx";
import { Button } from "./components/ui/button.tsx";
import { RagWorkspace } from "./rag/rag-workspace.tsx";

type StudioTab = "canvas" | "chat" | "rag";

const STUDIO_MODELS: readonly ModelOption[] = [
  {
    id: "openai/gpt-4o-mini",
    label: "GPT-4o mini",
    provider: "OpenAI",
    pricing: { prompt: 0.00000015, completion: 0.0000006, contextLength: 128_000 },
  },
  {
    id: "google/gemini-2.0-flash-001",
    label: "Gemini 2.0 Flash",
    provider: "Google",
    pricing: { prompt: 0.0000001, completion: 0.0000004, contextLength: 1_000_000 },
  },
  {
    id: "anthropic/claude-3.5-haiku",
    label: "Claude 3.5 Haiku",
    provider: "Anthropic",
    pricing: { prompt: 0.0000008, completion: 0.000004, contextLength: 200_000 },
  },
  {
    id: "deepseek/deepseek-chat-v3-0324",
    label: "DeepSeek V3",
    provider: "DeepSeek",
    pricing: { prompt: 0.00000027, completion: 0.0000011, contextLength: 128_000 },
  },
];

const STUDIO_TOUR_STEPS: TourStep[] = [
  {
    id: "canvas",
    area: "Fluxo (Canvas)",
    title: "1. Entenda o pipeline visual",
    description:
      "Este fluxo já vem pré-configurado: Prompt → Cache semântico (Rust) e RAG híbrido (Python/pgvector) → Gateway OpenRouter (Go) → Avaliação. Clique em qualquer nó para editar seus parâmetros.",
    shortcut: "Ctrl+K",
  },
  {
    id: "chat",
    area: "Chat ao vivo",
    title: "2. Converse direto com a OpenRouter",
    description:
      "Abra a aba Chat ao vivo para testar respostas em streaming SSE usando a chave configurada no servidor (sem expor o segredo no navegador), com TTFT, tokens e custo estimados.",
    shortcut: "Enter",
  },
  {
    id: "rag",
    area: "Base RAG",
    title: "3. Indexe e busque documentos",
    description:
      "Na aba Base RAG você pode enviar arquivos .md, .txt ou .json e testar a busca híbrida (vetorial + lexical com RRF). Já indexamos um guia de exemplo para você testar com 1 clique.",
  },
  {
    id: "health",
    area: "Saúde ao vivo",
    title: "4. Monitore os 3 serviços",
    description:
      "No canto superior direito (botão Status), acompanhe em tempo real se Gateway (Go), Cache semântico (Rust) e RAG (Python) estão respondendo normalmente.",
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
    saveTourState({ step: 0, completed: false });
    setTourOpen(true);
    setTourKey((k) => k + 1);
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
            variant={tab === "canvas" ? "primary" : "ghost"}
            size="sm"
            aria-pressed={tab === "canvas"}
            onClick={() => setTab("canvas")}
          >
            Fluxo (Canvas)
          </Button>
          <Button
            variant={tab === "chat" ? "primary" : "ghost"}
            size="sm"
            aria-pressed={tab === "chat"}
            onClick={() => setTab("chat")}
          >
            Chat ao vivo
          </Button>
          <Button
            variant={tab === "rag" ? "primary" : "ghost"}
            size="sm"
            aria-pressed={tab === "rag"}
            onClick={() => setTab("rag")}
          >
            Base RAG
          </Button>
        </nav>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setShowStatus((prev) => !prev)}>
            Status ({upCount}/{BACKEND_SERVICES.length})
          </Button>
          <Button variant="ghost" size="sm" onClick={reopenTour}>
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

      {tourOpen ? (
        <div className="border-b bg-background px-gutter py-2">
          <OnboardingTour
            key={tourKey}
            steps={STUDIO_TOUR_STEPS}
            defaultOpen={true}
            onComplete={() => setTourOpen(false)}
          />
        </div>
      ) : null}

      {tab === "canvas" ? (
        <StudioCanvas
          className="min-h-0 flex-1"
          initialNodes={sampleNodes}
          initialEdges={sampleEdges}
          draftId="studio-default"
        />
      ) : tab === "chat" ? (
        <div className="min-h-0 flex-1 overflow-hidden p-gutter">
          <ChatPanel
            endpoint="/v1/chat/completions"
            model="openai/gpt-4o-mini"
            models={STUDIO_MODELS}
            className="mx-auto h-full max-w-4xl"
          />
        </div>
      ) : (
        <RagWorkspace />
      )}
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
