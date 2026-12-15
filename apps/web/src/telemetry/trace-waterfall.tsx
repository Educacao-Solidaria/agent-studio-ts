import { useEffect, useMemo, useState } from "react";
import type { NodeExecutionSpan } from "../../../../src/types/telemetry.ts";
import { Badge, type BadgeProps } from "../components/ui/badge.tsx";
import { cn } from "../lib/cn.ts";
import { formatNumber } from "../lib/format.ts";
import { redactor } from "../lib/redact.ts";

export type SpanService = "gateway" | "cache" | "rag" | "llm" | "prompt" | "eval" | "custom";
export type SpanStatus = "ok" | "error" | "degraded";

export type TraceSpan = {
  spanId: string;
  name: string;
  service: SpanService;
  parentSpanId?: string;
  startTimeMs: number;
  endTimeMs: number;
  status: SpanStatus;
  attributes?: Record<string, string | number | boolean>;
};

export type WaterfallRow = {
  span: TraceSpan;
  depth: number;
  offsetMs: number;
  durationMs: number;
  offsetPct: number;
  widthPct: number;
};

const STATUS_BADGE: Record<SpanStatus, BadgeProps["variant"]> = {
  ok: "success",
  error: "danger",
  degraded: "warning",
};

const BAR_FILL: Record<SpanStatus, string> = {
  ok: "fill-primary",
  error: "fill-danger",
  degraded: "fill-warning",
};

const DEPTH_PAD = ["pl-0", "pl-3", "pl-6", "pl-9", "pl-12"] as const;

/** Converte spans de execução do estúdio para o formato do waterfall. */
export function fromExecutionSpans(spans: NodeExecutionSpan[]): TraceSpan[] {
  return spans.map((s) => ({
    spanId: s.spanId,
    name: s.nodeId,
    service: s.nodeType,
    parentSpanId: s.parentSpanId,
    startTimeMs: s.startTimeMs,
    endTimeMs: s.endTimeMs,
    status: s.status,
    attributes: s.error ? { error: s.error } : undefined,
  }));
}

/** Ordena spans em árvore pai-filho e calcula offsets e larguras proporcionais. */
export function buildWaterfallLayout(spans: TraceSpan[]): {
  traceStartMs: number;
  totalDurationMs: number;
  rows: WaterfallRow[];
} {
  if (spans.length === 0) return { traceStartMs: 0, totalDurationMs: 0, rows: [] };

  let traceStartMs = Infinity;
  let traceEndMs = 0;
  const byId = new Set(spans.map((s) => s.spanId));
  const children = new Map<string, TraceSpan[]>();

  for (const span of spans) {
    if (span.startTimeMs < traceStartMs) traceStartMs = span.startTimeMs;
    if (span.endTimeMs > traceEndMs) traceEndMs = span.endTimeMs;
    const parent =
      span.parentSpanId && byId.has(span.parentSpanId) ? span.parentSpanId : "__root__";
    const list = children.get(parent) ?? [];
    list.push(span);
    children.set(parent, list);
  }

  for (const list of children.values()) list.sort((a, b) => a.startTimeMs - b.startTimeMs);
  const totalDurationMs = Math.max(0, traceEndMs - traceStartMs);
  const rows: WaterfallRow[] = [];

  const visit = (parentId: string, depth: number) => {
    for (const span of children.get(parentId) ?? []) {
      const offsetMs = Math.max(0, span.startTimeMs - traceStartMs);
      const durationMs = Math.max(0, span.endTimeMs - span.startTimeMs);
      const offsetPct = totalDurationMs > 0 ? Math.min(100, (offsetMs / totalDurationMs) * 100) : 0;
      const widthPct =
        totalDurationMs > 0 ? Math.min(100 - offsetPct, (durationMs / totalDurationMs) * 100) : 100;
      rows.push({ span, depth, offsetMs, durationMs, offsetPct, widthPct });
      visit(span.spanId, depth + 1);
    }
  };
  visit("__root__", 0);

  return { traceStartMs, totalDurationMs, rows };
}

const fmtMs = (ms: number) => `${formatNumber(ms, { maximumFractionDigits: 1 })} ms`;

/** Visualizador em cascata (waterfall) de latência com barras SVG seguras para CSP estrita. */
export function TraceWaterfall({
  spans,
  traceId,
  initialSpanId,
  className,
}: {
  spans: TraceSpan[];
  traceId?: string;
  initialSpanId?: string;
  className?: string;
}) {
  const [statusFilter, setStatusFilter] = useState<"" | SpanStatus>("");
  const layout = useMemo(() => buildWaterfallLayout(spans), [spans]);
  const rows = useMemo(
    () => (statusFilter ? layout.rows.filter((r) => r.span.status === statusFilter) : layout.rows),
    [layout.rows, statusFilter],
  );
  const [selectedId, setSelectedId] = useState(initialSpanId ?? rows[0]?.span.spanId ?? "");

  useEffect(() => {
    if (rows.length > 0 && !rows.some((r) => r.span.spanId === selectedId)) {
      setSelectedId(rows[0]?.span.spanId ?? "");
    }
  }, [rows, selectedId]);

  const active = rows.find((r) => r.span.spanId === selectedId) ?? rows[0];
  const redact = redactor();

  return (
    <section
      aria-label="Waterfall de latência"
      className={cn("grid gap-4 rounded-lg border border-border bg-surface p-4", className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold text-base">Waterfall de Latência</h2>
          {traceId && <Badge variant="neutral">trace: {traceId}</Badge>}
          <Badge variant="neutral">{rows.length} spans</Badge>
          <Badge variant="primary">{fmtMs(layout.totalDurationMs)}</Badge>
        </div>
        {spans.length > 0 && (
          <select
            aria-label="Filtrar spans por status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "" | SpanStatus)}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">Todos os status</option>
            <option value="ok">ok</option>
            <option value="degraded">degraded</option>
            <option value="error">error</option>
          </select>
        )}
      </header>

      {rows.length === 0 ? (
        <p className="py-6 text-center text-muted-foreground text-sm">
          {spans.length === 0
            ? "Nenhum span registrado neste trace."
            : "Nenhum span corresponde ao filtro."}
        </p>
      ) : (
        <ul aria-label="Spans do trace" className="grid gap-1.5">
          {rows.map((row) => {
            const { span, depth, offsetMs, durationMs, offsetPct, widthPct } = row;
            const selected = span.spanId === active?.span.spanId;
            const pad = DEPTH_PAD[Math.min(depth, DEPTH_PAD.length - 1)];
            return (
              <li key={span.spanId}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setSelectedId(span.spanId)}
                  className={cn(
                    "grid w-full items-center gap-2 rounded-md border px-3 py-2 text-left transition-colors sm:grid-cols-[15rem_1fr_auto]",
                    "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "border-primary bg-accent/50"
                      : "border-border bg-background hover:bg-muted",
                  )}
                >
                  <span className={cn("flex min-w-0 items-center gap-1.5", pad)}>
                    <Badge variant={STATUS_BADGE[span.status]}>{span.service}</Badge>
                    <span className="truncate font-mono text-xs">{span.name}</span>
                  </span>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 1000 16"
                    preserveAspectRatio="none"
                    className="h-4 w-full rounded bg-muted"
                  >
                    <rect
                      x={offsetPct * 10}
                      y={2}
                      width={Math.max(12, widthPct * 10)}
                      height={12}
                      rx={3}
                      className={BAR_FILL[span.status]}
                    />
                  </svg>
                  <span className="font-mono text-muted-foreground text-xs tabular-nums">
                    +{fmtMs(offsetMs)} · {fmtMs(durationMs)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {active && (
        <aside
          aria-label="Detalhes do span"
          className="grid gap-2 rounded-md border border-border bg-background p-3"
        >
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="font-semibold">{active.span.name}</span>
            <Badge variant={STATUS_BADGE[active.span.status]}>{active.span.status}</Badge>
            <Badge variant="neutral">id: {active.span.spanId}</Badge>
            {active.span.parentSpanId && (
              <Badge variant="neutral">pai: {active.span.parentSpanId}</Badge>
            )}
            <span className="ml-auto text-muted-foreground tabular-nums">
              +{fmtMs(active.offsetMs)} · {fmtMs(active.durationMs)}
            </span>
          </div>
          {active.span.attributes && Object.keys(active.span.attributes).length > 0 && (
            <dl className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs">
              {Object.entries(active.span.attributes).map(([k, v]) => (
                <div key={k} className="flex gap-1">
                  <dt className="text-muted-foreground">{k}:</dt>
                  <dd>{redact.redact(String(v))}</dd>
                </div>
              ))}
            </dl>
          )}
        </aside>
      )}
    </section>
  );
}
