import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { SSEEvent } from "../../../../src/types/sse.ts";
import { Badge } from "../components/ui/badge.tsx";
import { cn } from "../lib/cn.ts";
import { formatNumber } from "../lib/format.ts";
import { estimateTokens } from "./token-counter.tsx";

export type StreamMetricsState = {
  status: "idle" | "streaming" | "done" | "stopped";
  tokens: number;
  elapsedMs: number;
  tps: number;
  ttftMs?: number;
  startedAt?: number;
  firstTokenAt?: number;
};

const IDLE: StreamMetricsState = { status: "idle", tokens: 0, elapsedMs: 0, tps: 0 };
const clock = () => performance.now();

/** Calcula tokens por segundo de forma segura contra divisão por zero. */
export function computeTps(tokens: number, elapsedMs: number): number {
  if (!Number.isFinite(tokens) || !Number.isFinite(elapsedMs) || tokens <= 0 || elapsedMs <= 0) {
    return 0;
  }
  return (tokens / elapsedMs) * 1000;
}

export type StreamMetricsRun = { observe: (event: SSEEvent) => void; stop: () => void };

/**
 * Mede tokens/s (TPS), tokens acumulados e duração em tempo real durante o stream SSE.
 * Isola envios concorrentes por contador (`latest`) e aceita métricas reais de `metadata`/`done`.
 */
export function useStreamMetrics(now: () => number = clock) {
  const [state, setState] = useState<StreamMetricsState>(IDLE);
  const latest = useRef(0);

  const start = useCallback((): StreamMetricsRun => {
    const mine = ++latest.current;
    const startedAt = now();
    let firstTokenAt: number | undefined;
    let text = "";
    let exactTokens: number | undefined;

    setState({ status: "streaming", tokens: 0, elapsedMs: 0, tps: 0, startedAt });

    const currentTokens = () => exactTokens ?? estimateTokens(text);
    const update = (next: StreamMetricsState) => {
      if (mine === latest.current) setState(next);
    };

    return {
      observe(event) {
        const at = now();
        if (event.event === "chunk") {
          if (event.data.delta_content) {
            firstTokenAt ??= at;
            text += event.data.delta_content;
          }
          const tokens = currentTokens();
          const elapsedMs = Math.max(0, at - (firstTokenAt ?? startedAt));
          update({
            status: "streaming",
            tokens,
            elapsedMs,
            tps: computeTps(tokens, elapsedMs),
            ttftMs: firstTokenAt !== undefined ? Math.max(0, firstTokenAt - startedAt) : undefined,
            startedAt,
            firstTokenAt,
          });
        } else if (event.event === "metadata") {
          if (event.data.completion_tokens > 0) exactTokens = event.data.completion_tokens;
          const tokens = currentTokens();
          const elapsedMs =
            event.data.total_duration_ms > 0
              ? event.data.total_duration_ms
              : Math.max(0, at - (firstTokenAt ?? startedAt));
          update({
            status: "streaming",
            tokens,
            elapsedMs,
            tps: computeTps(tokens, elapsedMs),
            ttftMs:
              event.data.ttft_ms > 0
                ? event.data.ttft_ms
                : firstTokenAt !== undefined
                  ? Math.max(0, firstTokenAt - startedAt)
                  : undefined,
            startedAt,
            firstTokenAt,
          });
        } else if (event.event === "done") {
          const tokens =
            exactTokens ??
            (event.data.total_tokens > 0 ? event.data.total_tokens : currentTokens());
          const elapsedMs =
            event.data.duration_ms > 0
              ? event.data.duration_ms
              : Math.max(0, at - (firstTokenAt ?? startedAt));
          update({
            status: "done",
            tokens,
            elapsedMs,
            tps: computeTps(tokens, elapsedMs),
            ttftMs: firstTokenAt !== undefined ? Math.max(0, firstTokenAt - startedAt) : undefined,
            startedAt,
            firstTokenAt,
          });
        } else if (event.event === "error") {
          const tokens = currentTokens();
          const elapsedMs = Math.max(0, at - (firstTokenAt ?? startedAt));
          update({
            status: "stopped",
            tokens,
            elapsedMs,
            tps: computeTps(tokens, elapsedMs),
            ttftMs: firstTokenAt !== undefined ? Math.max(0, firstTokenAt - startedAt) : undefined,
            startedAt,
            firstTokenAt,
          });
        }
      },
      stop() {
        const at = now();
        const tokens = currentTokens();
        const elapsedMs = Math.max(0, at - (firstTokenAt ?? startedAt));
        update({
          status: "stopped",
          tokens,
          elapsedMs,
          tps: computeTps(tokens, elapsedMs),
          ttftMs: firstTokenAt !== undefined ? Math.max(0, firstTokenAt - startedAt) : undefined,
          startedAt,
          firstTokenAt,
        });
      },
    };
  }, [now]);

  return { state, start };
}

/** Indicador acessível de TPS e métricas de streaming em tempo real. */
export function StreamMetricsBar({
  state,
  now = clock,
  className,
}: {
  state: StreamMetricsState;
  now?: () => number;
  className?: string;
}) {
  const [, redraw] = useReducer((f: number) => f + 1, 0);
  useEffect(() => {
    if (state.status !== "streaming") return;
    let frame = requestAnimationFrame(function loop() {
      redraw();
      frame = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(frame);
  }, [state.status]);

  if (state.status === "idle") return null;

  const liveElapsed =
    state.status === "streaming" && state.startedAt !== undefined
      ? Math.max(state.elapsedMs, now() - (state.firstTokenAt ?? state.startedAt))
      : state.elapsedMs;
  const tps = state.status === "streaming" ? computeTps(state.tokens, liveElapsed) : state.tps;
  const elapsedLabel =
    liveElapsed >= 1000
      ? `${formatNumber(liveElapsed / 1000, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s`
      : `${formatNumber(liveElapsed, { maximumFractionDigits: 0 })} ms`;

  const badgeVariant =
    state.status === "streaming" ? "primary" : state.status === "done" ? "success" : "neutral";
  const statusText =
    state.status === "streaming"
      ? "Ao vivo"
      : state.status === "done"
        ? "Concluído"
        : "Interrompido";

  return (
    <div
      role="status"
      aria-live="off"
      aria-label="Métricas do stream"
      className={cn(
        "inline-flex flex-wrap items-center gap-2 text-muted-foreground text-xs tabular-nums",
        className,
      )}
    >
      <Badge variant={badgeVariant}>{statusText}</Badge>
      <span className="font-medium text-foreground">
        {formatNumber(tps, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} tok/s
      </span>
      <span>{state.tokens} tokens</span>
      <span>{elapsedLabel}</span>
    </div>
  );
}
