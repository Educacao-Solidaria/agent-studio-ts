import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { ChatMessage, ToolCall } from "../../../../src/types/domain.ts";
import type { SSEEvent } from "../../../../src/types/sse.ts";
import { Icon } from "../components/icons.tsx";
import { Button } from "../components/ui/button.tsx";
import { Textarea } from "../components/ui/textarea.tsx";
import { cn } from "../lib/cn.ts";
import { redactor } from "../lib/redact.ts";
import {
  CacheBadge,
  CacheSavingsSummary,
  cacheOutcome,
  cacheSummary,
  missBaseline,
} from "./cache-badge.tsx";
import { CompletionSoundToggle, useCompletionSound } from "./completion-sound.tsx";
import { ExportChat } from "./export-chat.tsx";
import {
  type FeedbackEntry,
  FeedbackWidget,
  loadFeedback,
  saveFeedback,
} from "./feedback-widget.tsx";
import type { ModelPricing } from "./model-pricing.ts";
import { type ModelOption, ModelSelector } from "./model-selector.tsx";
import {
  citationsForTurn,
  type RagCitation,
  RagCitationDialog,
  RagCitationList,
} from "./rag-citations.tsx";
import { RawEventLog, RawModeToggle, useRawEvents } from "./raw-events.tsx";
import type { SSEOptions } from "./sse-reader.ts";
import { StopButton, useStreamControl } from "./stream-control.tsx";
import { StreamMetricsBar, useStreamMetrics } from "./stream-metrics.tsx";
import { StreamingText } from "./streaming-text.tsx";
import { type StreamUsage, TokenCounter } from "./token-counter.tsx";
import { indexToolResults, ToolCallCard, ToolCallCards } from "./tool-call-card.tsx";
import { TtftIndicator, useTtft } from "./ttft.tsx";
import { VirtualMessages } from "./virtual-messages.tsx";

export type ChatPanelProps = {
  /** Endpoint SSE do gateway (padrão: `/v1/chat/completions`). */
  endpoint?: string;
  /** Modelo enviado no payload ao gateway. */
  model?: string;
  /** Lista opcional de modelos exibida no seletor. */
  models?: readonly ModelOption[];
  /** Notifica troca de modelo no seletor. */
  onModelChange?: (model: string) => void;
  /** Citações RAG opcionais para exibição inline e modal de detalhes. */
  citations?: readonly RagCitation[];
  /** Histórico inicial (útil para restauração de sessão ou stories). */
  initialMessages?: readonly ChatMessage[];
  /** Cabeçalhos adicionais encaminhados no pedido SSE. */
  headers?: Record<string, string>;
  /** Opções avançadas de reconexão/leitura do `readSSE`. */
  sseOptions?: Omit<SSEOptions, "signal">;
  /** Mensagem de erro inicial opcional (ex.: falha restaurada). */
  initialError?: string | null;
  /** Ativa o efeito typewriter durante a resposta ao vivo (padrão: `true`). */
  typewriter?: boolean;
  /** Notifica alterações no histórico de mensagens. */
  onMessagesChange?: (messages: readonly ChatMessage[]) => void;
  className?: string;
};

const safeText = (text: string) => redactor().redact(text);

function mergeToolCall(
  list: ToolCall[] | undefined,
  ev: Extract<SSEEvent, { event: "tool_call" }>["data"],
): ToolCall[] {
  const prev = list ? [...list] : [];
  const existing = prev[ev.index];
  prev[ev.index] = existing
    ? {
        ...existing,
        function: {
          name: ev.name || existing.function.name,
          arguments: `${existing.function.arguments}${ev.arguments_delta}`,
        },
      }
    : { id: ev.id, type: "function", function: { name: ev.name, arguments: ev.arguments_delta } };
  return prev;
}

/**
 * Painel de chat interativo conectado ao gateway SSE: histórico virtualizado, texto em streaming
 * com efeito typewriter, contador de TTFT/tokens/custo, exportação e controles acessíveis.
 */
export function ChatPanel({
  endpoint = "/v1/chat/completions",
  model = "openrouter/mock-model",
  models,
  onModelChange,
  citations,
  initialMessages = [],
  headers,
  sseOptions,
  initialError = null,
  typewriter = true,
  onMessagesChange,
  className,
}: ChatPanelProps) {
  const headingId = useId();
  const [selectedModel, setSelectedModel] = useState(model);
  const [selectedPricing, setSelectedPricing] = useState<ModelPricing>();
  const [activeCitation, setActiveCitation] = useState<RagCitation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [...initialMessages]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(() =>
    initialError ? safeText(initialError) : null,
  );
  const [usage, setUsage] = useState<StreamUsage>();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [raw, setRaw] = useState(false);
  const [feedback, setFeedback] = useState<Record<string, FeedbackEntry>>(() => loadFeedback());
  const rawEvents = useRawEvents();
  const seq = useRef(initialMessages.length);
  const onChangeRef = useRef(onMessagesChange);
  onChangeRef.current = onMessagesChange;

  const stream = useStreamControl();
  const ttft = useTtft();
  const metrics = useStreamMetrics();
  const sound = useCompletionSound();

  useEffect(() => {
    setSelectedModel(model);
    setSelectedPricing(undefined);
  }, [model]);

  useEffect(() => {
    onChangeRef.current?.(messages);
  }, [messages]);

  const sendMessage = async () => {
    const prompt = draft.trim();
    if (!prompt || stream.streaming) return;
    const startedAt = performance.now();
    const userMsg: ChatMessage = {
      id: `msg-${++seq.current}`,
      role: "user",
      content: prompt,
      timestamp: Date.now(),
    };
    const assistantId = `msg-${++seq.current}`;
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      timestamp: Date.now(),
      metadata: { model: selectedModel },
    };
    const history = [...messages, userMsg];

    setDraft("");
    setError(null);
    setUsage(undefined);
    setActiveId(assistantId);
    setMessages([...history, assistantMsg]);

    const measure = ttft.start();
    const metricsRun = metrics.start();
    const body = JSON.stringify({
      model: selectedModel,
      stream: true,
      messages: history.map((m) => ({
        role: m.role,
        content: m.content,
        ...(m.toolCalls?.length ? { tool_calls: m.toolCalls } : {}),
        ...(m.toolCallId ? { tool_call_id: m.toolCallId } : {}),
      })),
    });
    const reqHeaders = { "Content-Type": "application/json", ...headers };

    const patchAssistant = (fn: (m: ChatMessage) => ChatMessage) =>
      setMessages((cur) => cur.map((m) => (m.id === assistantId ? fn(m) : m)));

    let failed = false;
    try {
      const outcome = await stream.run(
        { url: endpoint, method: "POST", headers: reqHeaders, body },
        (ev) => {
          measure.observe(ev);
          metricsRun.observe(ev);
          rawEvents.record(ev);
          if (ev.event === "chunk") {
            patchAssistant((m) => ({
              ...m,
              content: m.content + ev.data.delta_content,
              metadata: { ...m.metadata, model: ev.data.model },
            }));
          } else if (ev.event === "tool_call") {
            patchAssistant((m) => ({ ...m, toolCalls: mergeToolCall(m.toolCalls, ev.data) }));
          } else if (ev.event === "metadata") {
            const { prompt_tokens, completion_tokens, cached, ttft_ms, total_tokens } = ev.data;
            const durationMs = ev.data.total_duration_ms;
            setUsage({ prompt_tokens, completion_tokens, cached });
            patchAssistant((m) => ({
              ...m,
              metadata: {
                ...m.metadata,
                model: ev.data.model,
                cached,
                ttftMs: ttft_ms,
                durationMs,
                totalTokens: total_tokens,
              },
            }));
          } else if (ev.event === "error") {
            failed = true;
            setError(safeText(ev.data.message));
          }
        },
        sseOptions,
      );
      if (outcome === "stopped" || failed) {
        measure.stop();
        metricsRun.stop();
      } else sound.notify(performance.now() - startedAt);
    } catch (err) {
      measure.stop();
      metricsRun.stop();
      setError(
        safeText(err instanceof Error ? err.message : "Falha na comunicação com o gateway."),
      );
    } finally {
      setMessages((cur) =>
        cur.filter(
          (m) => m.id !== assistantId || m.content !== "" || (m.toolCalls?.length ?? 0) > 0,
        ),
      );
      setActiveId((cur) => (cur === assistantId ? null : cur));
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void sendMessage();
    }
  };

  const clear = () => {
    if (stream.streaming) return;
    setMessages([]);
    setUsage(undefined);
    setError(null);
    setActiveCitation(null);
    rawEvents.clear();
  };

  const toolResults = indexToolResults(messages);
  const linkedToolIds = new Set(
    messages.flatMap((m) => (m.toolCalls ?? []).filter(Boolean).map((tc) => tc.id)),
  );
  const visibleMessages = messages.filter(
    (m) => !(m.role === "tool" && m.toolCallId && linkedToolIds.has(m.toolCallId)),
  );
  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
  const baseline = missBaseline(messages);
  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant")?.content ?? "";

  return (
    <section
      ref={stream.scopeRef}
      aria-labelledby={headingId}
      className={cn(
        "flex h-full min-h-0 flex-col rounded-lg border border-border bg-background text-foreground",
        className,
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b bg-surface px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <h2 id={headingId} className="font-semibold text-sm">
            Chat do Agente
          </h2>
          <ModelSelector
            value={selectedModel}
            models={models}
            disabled={stream.streaming}
            onChange={(next, pricing) => {
              setSelectedModel(next);
              setSelectedPricing(pricing);
              onModelChange?.(next);
            }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RawModeToggle raw={raw} onChange={setRaw} />
          <ExportChat messages={messages} />
          <Button
            variant="ghost"
            size="sm"
            disabled={stream.streaming || !messages.length}
            onClick={clear}
          >
            Limpar
          </Button>
        </div>
      </header>

      {raw ? (
        <RawEventLog events={rawEvents.events} className="min-h-0 flex-1 px-4 py-3" />
      ) : visibleMessages.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center p-6">
          <p className="text-center text-muted-foreground text-sm">
            Envie uma mensagem para testar o fluxo conectado ao gateway.
          </p>
        </div>
      ) : (
        <VirtualMessages
          items={visibleMessages}
          getKey={(m) => m.id}
          label="Histórico de mensagens"
          className="min-h-0 flex-1 px-4 py-3"
        >
          {(item) => {
            const isUser = item.role === "user";
            const isLive = stream.streaming && item.id === activeId;
            const msgIndex = !isUser && item.role !== "tool" ? messages.indexOf(item) : -1;
            const msgCitations = citations?.length
              ? citations
              : msgIndex >= 0
                ? citationsForTurn(messages, msgIndex)
                : [];
            return (
              <article
                aria-label={isUser ? "Mensagem do usuário" : "Resposta do agente"}
                className={cn("mb-3 flex flex-col", isUser ? "items-end" : "items-start")}
              >
                <div
                  className={cn(
                    "max-w-[85%] rounded-lg px-3.5 py-2.5 text-sm shadow-xs",
                    isUser
                      ? "bg-primary text-primary-foreground"
                      : "w-full border border-border bg-surface text-foreground",
                  )}
                >
                  {isUser ? (
                    <p className="whitespace-pre-wrap">{item.content}</p>
                  ) : item.role === "tool" ? (
                    <ToolCallCard
                      id={item.toolCallId}
                      name={item.toolCallId ?? "tool"}
                      status="success"
                      result={item.content}
                    />
                  ) : (
                    <div className="grid gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-muted-foreground text-xs">Agente</span>
                        {!isLive && <CacheBadge outcome={cacheOutcome(item, baseline)} />}
                      </div>
                      {item.toolCalls && item.toolCalls.length > 0 && (
                        <ToolCallCards
                          toolCalls={item.toolCalls}
                          results={toolResults}
                          streaming={isLive}
                        />
                      )}
                      {(item.content || isLive || !item.toolCalls?.length) && (
                        <StreamingText
                          text={item.content}
                          streaming={isLive}
                          instant={!typewriter || !isLive}
                          citations={msgCitations}
                          onCitationClick={setActiveCitation}
                        />
                      )}
                      {!isLive && msgCitations.length > 0 && (
                        <RagCitationList citations={msgCitations} onSelect={setActiveCitation} />
                      )}
                      {!isLive && (
                        <FeedbackWidget
                          messageId={item.id}
                          value={feedback[item.id]}
                          onChange={(entry) => {
                            setFeedback((prev) => {
                              const next = { ...prev };
                              if (entry) next[item.id] = entry;
                              else delete next[item.id];
                              saveFeedback(next);
                              return next;
                            });
                          }}
                        />
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          }}
        </VirtualMessages>
      )}

      {error && (
        <p
          role="alert"
          className="mx-4 mb-2 rounded-md border border-danger bg-surface px-3 py-2 text-danger text-sm"
        >
          {error}
        </p>
      )}

      <footer className="grid gap-2 border-t bg-surface px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <TtftIndicator state={ttft.state} />
            <StreamMetricsBar state={metrics.state} />
            <CacheSavingsSummary summary={cacheSummary(messages)} />
            <TokenCounter
              model={selectedModel}
              pricing={selectedPricing}
              usage={usage}
              prompt={lastUser}
              completion={lastAssistant}
            />
          </div>
          <CompletionSoundToggle sound={sound} />
        </div>
        <form onSubmit={onSubmit} className="flex items-end gap-2">
          <Textarea
            aria-label="Mensagem para o agente"
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Digite sua mensagem (Enter envia, Shift+Enter quebra linha)..."
            className="min-h-11 resize-none"
          />
          {stream.streaming ? (
            <StopButton onStop={stream.stop} />
          ) : (
            <Button type="submit" size="md" disabled={!draft.trim()}>
              <Icon name="run" size={16} />
              Enviar
            </Button>
          )}
        </form>
      </footer>

      <RagCitationDialog citation={activeCitation} onClose={() => setActiveCitation(null)} />
    </section>
  );
}
