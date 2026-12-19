import { useCallback, useState } from "react";
import { parseAuthConfig } from "./auth/auth-gate.ts";
import { LoginGate } from "./auth/login-gate.tsx";
import { sampleEdges, sampleNodes } from "./canvas/sample-flow.ts";
import { type CanvasFocusRequest, StudioCanvas } from "./canvas/studio-canvas.tsx";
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
];

const STUDIO_TOUR_STEPS: readonly SpotlightStep[] = [
  {
    id: "prompt",
    target: '[data-id="prompt"]',
    secondaryTarget: '[data-tour="node-drawer"]',
    audioSrc: "/audio/tour/01-prompt.mp3",
    area: "Card 1/5 · Entrada",
    title: "1. Card Prompt",
    description:
      "Monta o texto final enviado ao agente combinando instruções fixas com dados dinâmicos. Clique no card para editar os campos no painel direito:",
    items: [
      "Template: molde do prompt com placeholders no formato {{pergunta}}.",
      "Variáveis: lista sincronizada automaticamente com os {{nomes}} usados no template, garantindo que nenhum dado obrigatório falte.",
    ],
  },
  {
    id: "cache",
    target: '[data-id="cache"]',
    secondaryTarget: '[data-tour="node-drawer"]',
    audioSrc: "/audio/tour/02-cache.mp3",
    area: "Card 2/5 · Rust",
    title: "2. Card Cache semântico",
    description:
      "Intercepta perguntas equivalentes em memória via similaridade vetorial SIMD antes de gastar tokens no LLM:",
    items: [
      "Limiar de similaridade: corte de cosseno (0–1). 0.85 equilibra economia e precisão; ≥0.92 é mais estrito.",
      "Máximo de entradas: limite de respostas em memória antes de descartar antigas.",
      "Validade (s): TTL de expiração em segundos (3600 = 1 h; 0 = sem expirar).",
      "Política de descarte: LRU (menos recente), LFU (menos frequente) ou FIFO (mais antiga).",
      "Ignorar cache (bypass): força consulta direta ao LLM para testes/debug.",
    ],
  },
  {
    id: "rag",
    target: '[data-id="rag"]',
    secondaryTarget: '[data-tour="node-drawer"]',
    audioSrc: "/audio/tour/03-rag.mp3",
    area: "Card 3/5 · Python / pgvector",
    title: "3. Card RAG híbrido",
    description:
      "Recupera trechos reais da sua base (PostgreSQL + pgvector) antes de chamar o modelo, reduzindo alucinações:",
    items: [
      "Coleção: nome lógico do índice consultado (mais coleções adicionais opcionais).",
      "Modo de busca: Híbrida (vetores + texto exato), Densa (só semântica) ou Esparsa (só palavras-chave).",
      "Top-k e Score mínimo: quantos chunks enviar ao modelo (1–100) e corte mínimo de relevância (0–1).",
      "Constante RRF (k): suavização da fusão Reciprocal Rank Fusion — padrão 60.",
      "Rerank / Top-N: segunda passada de reordenação semântica mais precisa antes do LLM.",
    ],
  },
  {
    id: "gateway",
    target: '[data-id="gateway"]',
    secondaryTarget: '[data-tour="node-drawer"]',
    audioSrc: "/audio/tour/04-gateway.mp3",
    area: "Card 4/5 · Go / OpenRouter",
    title: "4. Card Gateway",
    description:
      "Conecta o fluxo aos modelos da OpenRouter com alta concorrência, fallback automático e streaming SSE:",
    items: [
      "Modelo: ID ou alias -latest (ex.: ~openai/gpt-luna-latest).",
      "Temperatura & Top-p: controlam criatividade (0 = factual, 0.7 = equilibrado, >1 = criativo).",
      "Máximo de tokens: teto de tamanho e custo da resposta.",
      "Modelos de reserva: acionados automaticamente se o principal falhar ou sofrer rate limit.",
      "Streaming & Prompt de sistema: entrega progressiva via SSE (menor TTFT) e regras globais do agente.",
      "Tempo limite & Chave de API (referência): timeout em ms; a chave real fica segura no servidor (.env).",
    ],
  },
  {
    id: "eval",
    target: '[data-id="eval"]',
    secondaryTarget: '[data-tour="node-drawer"]',
    audioSrc: "/audio/tour/05-eval.mp3",
    area: "Card 5/5 · Qualidade",
    title: "5. Card Avaliação",
    description:
      "Audita automaticamente cada resposta gerada após o Gateway para garantir qualidade em produção:",
    items: [
      "Métricas: Fidelidade ao contexto RAG, Relevância, Latência, Acurácia e Custo.",
      "Nota mínima: corte (0–1) exigido para aprovar a resposta (ex.: 0.80).",
      "Alertar quando falhar: dispara aviso de SLA quando a nota cair abaixo do mínimo.",
    ],
  },
  {
    id: "chat",
    target: '[data-tour="tab-chat"]',
    audioSrc: "/audio/tour/06-chat.mp3",
    area: "Chat ao vivo",
    title: "6. Teste respostas reais da OpenRouter",
    description:
      "Clique aqui para conversar em streaming SSE usando a chave protegida no servidor, alternar entre GPT Luna Latest, Claude Haiku Latest, DeepSeek Flash Latest e Qwen4 35B, e acompanhar TTFT, tokens e custo.",
    shortcut: "Enter",
  },
  {
    id: "rag-tab",
    target: '[data-tour="tab-rag"]',
    audioSrc: "/audio/tour/07-rag-tab.mp3",
    area: "Base RAG",
    title: "7. Base RAG com TypeScript moderno",
    description:
      "Já indexamos 4 guias completos de TypeScript moderno (Funções, POO/Herança/SOLID, Tipos Avançados e Async/Strict) no PostgreSQL/pgvector para você testar com 1 clique ou enviar seus próprios .md/.txt/.json.",
  },
  {
    id: "status",
    target: '[data-tour="status-btn"]',
    secondaryTarget: '[data-tour="status-popover"]',
    audioSrc: "/audio/tour/08-status.mp3",
    area: "Saúde ao vivo",
    title: "8. Monitore os 3 serviços em tempo real",
    description:
      "Este indicador mostra se Gateway (Go), Cache semântico (Rust) e RAG (Python) estão respondendo normalmente.",
  },
  {
    id: "tutorial",
    target: '[data-tour="tutorial-btn"]',
    audioSrc: "/audio/tour/09-tutorial.mp3",
    area: "Ajuda",
    title: "9. Reabra este guia quando quiser",
    description:
      "Clique em Tutorial sempre que quiser revisar cada card e cada campo de configuração antes da sua entrevista. Sucesso!",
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

const CARD_STEP_IDS = new Set(["prompt", "cache", "rag", "gateway", "eval"]);
const CARD_STEP_INDEX = new Map<string, number>(
  STUDIO_TOUR_STEPS.flatMap((step, index) =>
    CARD_STEP_IDS.has(step.id) ? [[step.id, index]] : [],
  ),
);

function tabForStep(step: SpotlightStep | undefined): StudioTab {
  if (step?.id === "chat") return "chat";
  if (step?.id === "rag-tab") return "rag";
  return "canvas";
}

function StudioShell({ onLogout, showLogout }: { onLogout: () => void; showLogout: boolean }) {
  const [initialTour] = useState(() => {
    const saved = loadTourState();
    const stepIndex = Math.max(0, Math.min(STUDIO_TOUR_STEPS.length - 1, saved.step));
    const open = !saved.completed;
    const step = STUDIO_TOUR_STEPS[stepIndex];
    const cardId = open && step && CARD_STEP_IDS.has(step.id) ? step.id : null;
    return {
      open,
      stepIndex,
      tab: open ? tabForStep(step) : ("canvas" as StudioTab),
      showStatus: open && step?.id === "status",
      focusRequest: open
        ? ({ id: cardId, seq: 1, autoFrame: true } satisfies CanvasFocusRequest)
        : undefined,
    };
  });

  const [tab, setTab] = useState<StudioTab>(initialTour.tab);
  const [showStatus, setShowStatus] = useState(initialTour.showStatus);
  const [tourOpen, setTourOpen] = useState(initialTour.open);
  const [tourStepIndex, setTourStepIndex] = useState(initialTour.stepIndex);
  const [tourKey, setTourKey] = useState(0);
  const [focusRequest, setFocusRequest] = useState<CanvasFocusRequest | undefined>(
    initialTour.focusRequest,
  );
  const connectivity = useConnectivity(BACKEND_SERVICES);
  const upCount = connectivity.up.length;

  const handleTourNavigate = useCallback((nextIndex: number) => {
    const clamped = Math.max(0, Math.min(STUDIO_TOUR_STEPS.length - 1, nextIndex));
    const step = STUDIO_TOUR_STEPS[clamped];
    if (!step) return;
    setTourStepIndex(clamped);
    if (CARD_STEP_IDS.has(step.id)) {
      setTab("canvas");
      setShowStatus(false);
      setFocusRequest((prev) => ({ id: step.id, seq: (prev?.seq ?? 0) + 1, autoFrame: true }));
    } else if (step.id === "chat") {
      setTab("chat");
      setShowStatus(false);
      setFocusRequest((prev) => ({ id: null, seq: (prev?.seq ?? 0) + 1, autoFrame: false }));
    } else if (step.id === "rag-tab") {
      setTab("rag");
      setShowStatus(false);
      setFocusRequest((prev) => ({ id: null, seq: (prev?.seq ?? 0) + 1, autoFrame: false }));
    } else if (step.id === "status") {
      setShowStatus(true);
    } else {
      setTab("canvas");
      setShowStatus(false);
      setFocusRequest((prev) => ({ id: null, seq: (prev?.seq ?? 0) + 1, autoFrame: false }));
    }
  }, []);

  const handleCanvasNodeSelect = useCallback(
    (nodeId: string) => {
      if (!tourOpen) return;
      const idx = CARD_STEP_INDEX.get(nodeId);
      if (idx === undefined || idx === tourStepIndex) return;
      setShowStatus(false);
      setTourStepIndex(idx);
      saveTourState({ step: idx, completed: false });
      setFocusRequest((prev) => ({ id: nodeId, seq: (prev?.seq ?? 0) + 1, autoFrame: false }));
    },
    [tourOpen, tourStepIndex],
  );

  const closeTour = useCallback(() => {
    setTourOpen(false);
    setShowStatus(false);
    setFocusRequest(undefined);
  }, []);

  const reopenTour = () => {
    setTab("canvas");
    setShowStatus(false);
    setTourStepIndex(0);
    setFocusRequest((prev) => ({ id: "prompt", seq: (prev?.seq ?? 0) + 1, autoFrame: true }));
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
          <div
            data-tour="status-popover"
            className="absolute top-full right-gutter z-30 mt-2 w-72 rounded-lg border border-border bg-surface p-3 shadow-lg"
          >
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
            focusRequest={focusRequest}
            onNodeSelect={handleCanvasNodeSelect}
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
        stepIndex={tourStepIndex}
        onStepIndexChange={handleTourNavigate}
        onClose={closeTour}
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
