import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { ChatMessage, ToolCall } from "../../../../src/types/domain.ts";
import type { SSEEvent } from "../../../../src/types/sse.ts";
import { Icon } from "../components/icons.tsx";
import { Button } from "../components/ui/button.tsx";
import { Textarea } from "../components/ui/textarea.tsx";
import { cn } from "../lib/cn.ts";
import { redactor } from "../lib/redact.ts";
import { looksLikeRawCode } from "./artifacts.ts";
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
  /** Instrução de sistema opcional (ex.: modo estudo ou atendimento local). */
  systemPrompt?: string;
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
  /** Callback opcional ao clicar em "Abrir no editor" em um bloco de código. */
  onOpenCode?: (messageId: string, blockIndex: number) => void;
  /** Conteúdo extra no cabeçalho (ex.: botão para alternar o visualizador lateral). */
  headerExtra?: ReactNode;
  /** Ações rápidas exibidas abaixo do estado vazio. */
  emptyActions?: ReactNode;
  /** Sugestão externa para preencher o campo de mensagem (ex.: chip inicial). */
  prefill?: { text: string; id: number } | null;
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

function CopyResponseButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function handleCopy() {
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      aria-label="Copiar resposta"
      onClick={() => void handleCopy()}
      className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon name={copied ? "success" : "copy"} size={12} />
      {copied ? "Copiado" : "Copiar"}
    </button>
  );
}

/**
 * Painel de chat interativo conectado ao gateway SSE: visual calmo estilo Antigravity, histórico
 * virtualizado, Markdown completo em streaming, destaque de código, métricas de TTFT/tokens/custo
 * e integração bidirecional com o visualizador lateral de arquivos.
 */
export function ChatPanel({
  endpoint = "/v1/chat/completions",
  model = "openrouter/mock-model",
  models,
  onModelChange,
  systemPrompt,
  citations,
  initialMessages = [],
  headers,
  sseOptions,
  initialError = null,
  typewriter = true,
  onMessagesChange,
  onOpenCode,
  headerExtra,
  emptyActions,
  prefill,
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
  const textareaRef = useRef<HTMLTextAreaElement>(null);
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

  useEffect(() => {
    if (!prefill) return;
    setDraft(prefill.text);
    textareaRef.current?.focus();
  }, [prefill]);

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
    const payloadMessages = [
      ...(systemPrompt?.trim() ? [{ role: "system" as const, content: systemPrompt.trim() }] : []),
      ...history.map((m) => ({
        role: m.role,
        content: m.content,
        ...(m.toolCalls?.length ? { tool_calls: m.toolCalls } : {}),
        ...(m.toolCallId ? { tool_call_id: m.toolCallId } : {}),
      })),
    ];
    const body = JSON.stringify({
      model: selectedModel,
      stream: true,
      messages: payloadMessages,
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
        "flex h-full min-h-0 min-w-0 flex-col bg-background text-foreground",
        className,
      )}
    >
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-border border-b bg-surface px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 id={headingId} className="shrink-0 font-semibold text-sm">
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
        <div className="flex flex-wrap items-center gap-1.5">
          {headerExtra}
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
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto p-6">
          <div className="flex size-11 items-center justify-center rounded-xl border border-border bg-surface text-primary">
            <Icon name="agent" size={22} />
          </div>
          <p className="max-w-md text-center text-muted-foreground text-sm">
            Envie uma mensagem para testar o fluxo conectado ao gateway.
          </p>
          {emptyActions}
        </div>
      ) : (
        <VirtualMessages
          items={visibleMessages}
          getKey={(m) => m.id}
          label="Histórico de mensagens"
          className="min-h-0 flex-1 px-4 py-4"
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
            const isRawCodeUser = isUser && looksLikeRawCode(item.content);
            return (
              <article
                aria-label={isUser ? "Mensagem do usuário" : "Resposta do agente"}
                className={cn("mb-5 flex min-w-0 flex-col", isUser ? "items-end" : "items-start")}
              >
                {isUser ? (
                  <div className="max-w-[90%] min-w-0 overflow-hidden rounded-2xl rounded-tr-sm border border-border bg-muted px-4 py-3 text-foreground text-sm">
                    {isRawCodeUser && onOpenCode ? (
                      <div className="grid gap-2">
                        <div className="flex items-center justify-between gap-2 border-border/70 border-b pb-1.5">
                          <span className="inline-flex items-center gap-1.5 font-medium font-mono text-[11px] text-muted-foreground">
                            <Icon name="code" size={12} />
                            Código enviado
                          </span>
                          <button
                            type="button"
                            onClick={() => onOpenCode(item.id, 0)}
                            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 font-medium text-[11px] text-foreground transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Icon name="fileCode" size={12} />
                            Abrir no editor
                          </button>
                        </div>
                        <pre className="max-h-56 overflow-auto whitespace-pre font-mono text-foreground text-xs leading-relaxed">
                          {item.content}
                        </pre>
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap break-words leading-relaxed">
                        {item.content}
                      </p>
                    )}
                  </div>
                ) : item.role === "tool" ? (
                  <div className="w-full min-w-0">
                    <ToolCallCard
                      id={item.toolCallId}
                      name={item.toolCallId ?? "tool"}
                      status="success"
                      result={item.content}
                    />
                  </div>
                ) : (
                  <div className="grid w-full min-w-0 gap-2.5 px-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex size-5 items-center justify-center rounded-md bg-accent text-accent-foreground">
                        <Icon name="agent" size={13} />
                      </span>
                      <span className="font-semibold text-foreground text-xs">Agente</span>
                      {!isLive && <CacheBadge outcome={cacheOutcome(item, baseline)} />}
                      {!isLive && item.content && <CopyResponseButton text={item.content} />}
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
                        onOpenCode={
                          onOpenCode ? (_c, _l, idx) => onOpenCode(item.id, idx) : undefined
                        }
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

      <footer className="grid shrink-0 gap-2 border-border border-t bg-surface px-4 py-2.5">
        <form
          onSubmit={onSubmit}
          className="flex items-end gap-2 rounded-xl border border-border bg-background p-2 focus-within:ring-2 focus-within:ring-ring"
        >
          <Textarea
            ref={textareaRef}
            aria-label="Mensagem para o agente"
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Digite sua mensagem (Enter envia, Shift+Enter quebra linha)..."
            className="min-h-11 resize-none border-0 bg-transparent px-2 py-1 focus-visible:ring-0"
          />
          {stream.streaming ? (
            <StopButton onStop={stream.stop} />
          ) : (
            <Button type="submit" size="sm" className="h-9 shrink-0" disabled={!draft.trim()}>
              <Icon name="run" size={14} />
              Enviar
            </Button>
          )}
        </form>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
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
      </footer>

      <RagCitationDialog citation={activeCitation} onClose={() => setActiveCitation(null)} />
    </section>
  );
}
