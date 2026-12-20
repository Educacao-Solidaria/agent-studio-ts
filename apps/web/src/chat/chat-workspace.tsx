import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChatMessage } from "../../../../src/types/domain.ts";
import { Icon, type IconName } from "../components/icons.tsx";
import { Button } from "../components/ui/button.tsx";
import { cn } from "../lib/cn.ts";
import { extractArtifacts } from "./artifacts.ts";
import { ChatPanel } from "./chat-panel.tsx";
import { CodeWorkbench } from "./code-workbench.tsx";
import type { ModelOption } from "./model-selector.tsx";

type StudioModeId = "free" | "study" | "support";

type StudioMode = {
  id: StudioModeId;
  label: string;
  icon: IconName;
  systemPrompt?: string;
  starters: readonly string[];
};

const FREE_MODE: StudioMode = {
  id: "free",
  label: "Livre",
  icon: "sparkles",
  starters: [
    "Explique o que é RAG híbrido com um exemplo prático",
    "Crie um exemplo de função TypeScript com type guard",
  ],
};

const MODES: readonly StudioMode[] = [
  FREE_MODE,
  {
    id: "study",
    label: "Estudo de Programação",
    icon: "code",
    systemPrompt: [
      "Você é um mentor sênior de programação e TypeScript moderno.",
      "Responda em português com Markdown bem estruturado (títulos ##, listas curtas, tabelas quando útil).",
      "Prefira código autocontido sem dependências externas npm/pip para rodar imediatamente no sandbox lateral.",
      "Sempre que gerar código, coloque o nome do arquivo na primeira linha como comentário (ex.: // calculadora.ts ou # app.py) para abrir automaticamente no visualizador lateral.",
      "Se criar um servidor HTTP em Node/TS, use http de node:http e escute em process.env.PORT (host 127.0.0.1).",
      "Explique o porquê das decisões e evite blocos gigantes sem divisão.",
    ].join(" "),
    starters: [
      "Crie uma calculadora moderna em TypeScript com testes",
      "Explique interface vs abstract class com exemplos de código",
      "Refatore um switch grande usando Record e discriminated union",
    ],
  },
  {
    id: "support",
    label: "Atendimento Local",
    icon: "store",
    systemPrompt: [
      "Você é um agente de atendimento de um negócio local (ex.: clínica, barbearia ou restaurante) cordial, claro e objetivo.",
      "Responda em português usando Markdown limpo para facilitar a leitura.",
      "Quando útil para o teste, gere também um resumo estruturado em JSON (ex.: // atendimento.json), um endpoint HTTP testável sem dependências externas (usando process.env.PORT) ou roteiro em Markdown (// fluxo.md) para o operador executar/inspecionar no painel lateral.",
    ].join(" "),
    starters: [
      "Simule o atendimento de uma clínica odontológica agendando limpeza",
      "Crie um fluxo de atendimento WhatsApp para barbearia em Markdown",
      "Gere um payload JSON de agendamento para integração com agenda",
    ],
  },
];

export type ChatWorkspaceProps = {
  endpoint?: string;
  model?: string;
  models?: readonly ModelOption[];
};

/**
 * Área de trabalho split-pane estilo Antigravity: conversa limpa em Markdown à esquerda e
 * visualizador de código/arquivos gerados ou colados à direita.
 */
export function ChatWorkspace({ endpoint, model, models }: ChatWorkspaceProps) {
  const [modeId, setModeId] = useState<StudioModeId>("free");
  const [messages, setMessages] = useState<readonly ChatMessage[]>([]);
  const [showWorkbench, setShowWorkbench] = useState(true);
  const [activeArtifactId, setActiveArtifactId] = useState<string | null>(null);
  const [prefill, setPrefill] = useState<{ text: string; id: number } | null>(null);
  const prefillSeq = useRef(0);
  const prevCount = useRef(0);

  const activeMode = MODES.find((m) => m.id === modeId) ?? FREE_MODE;
  const artifacts = useMemo(() => extractArtifacts(messages), [messages]);

  useEffect(() => {
    if (artifacts.length > prevCount.current) {
      const newest = artifacts[artifacts.length - 1];
      if (newest) setActiveArtifactId(newest.id);
    } else if (artifacts.length === 0) {
      setActiveArtifactId(null);
    } else if (activeArtifactId && !artifacts.some((a) => a.id === activeArtifactId)) {
      setActiveArtifactId(artifacts[artifacts.length - 1]?.id ?? null);
    }
    prevCount.current = artifacts.length;
  }, [artifacts, activeArtifactId]);

  const handleOpenCode = useCallback((messageId: string, blockIndex: number) => {
    setShowWorkbench(true);
    setActiveArtifactId(`${messageId}-code-${blockIndex}`);
  }, []);

  const handleStarter = (text: string) => {
    setPrefill({ text, id: ++prefillSeq.current });
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-background">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-border border-b bg-background px-4 py-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
            Modo:
          </span>
          {MODES.map((mode) => {
            const selected = mode.id === modeId;
            return (
              <button
                key={mode.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setModeId(mode.id)}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 font-medium text-xs transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                  selected
                    ? "border-primary bg-accent text-accent-foreground"
                    : "border-border bg-surface text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon name={mode.icon} size={13} />
                {mode.label}
              </button>
            );
          })}
        </div>
        <span className="hidden text-muted-foreground text-xs md:inline">
          Códigos e arquivos do chat abrem automaticamente no painel direito.
        </span>
      </div>

      <div
        className={cn(
          "grid min-h-0 w-full flex-1 overflow-hidden",
          showWorkbench ? "lg:grid-cols-[minmax(24rem,44%)_minmax(0,1fr)]" : "grid-cols-1",
        )}
      >
        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-col overflow-hidden",
            showWorkbench ? "border-border lg:border-r" : "mx-auto w-full max-w-4xl",
          )}
        >
          <ChatPanel
            endpoint={endpoint}
            model={model}
            models={models}
            systemPrompt={activeMode.systemPrompt}
            onMessagesChange={setMessages}
            onOpenCode={handleOpenCode}
            prefill={prefill}
            headerExtra={
              <Button
                type="button"
                variant={showWorkbench ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={showWorkbench}
                onClick={() => setShowWorkbench((prev) => !prev)}
                className="h-8 gap-1.5 px-2.5 text-xs"
              >
                <Icon name="panelRight" size={14} />
                Arquivos{artifacts.length > 0 ? ` (${artifacts.length})` : ""}
              </Button>
            }
            emptyActions={
              <div className="flex max-w-lg flex-wrap justify-center gap-2">
                {activeMode.starters.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => handleStarter(starter)}
                    className="rounded-full border border-border bg-surface px-3 py-1.5 text-foreground text-xs transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            }
          />
        </div>

        {showWorkbench && (
          <CodeWorkbench
            artifacts={artifacts}
            activeId={activeArtifactId}
            onSelect={setActiveArtifactId}
            onClose={() => setShowWorkbench(false)}
            className="hidden lg:flex"
          />
        )}
      </div>
    </div>
  );
}
