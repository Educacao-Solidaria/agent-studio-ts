import { useEffect, useMemo, useState } from "react";
import { Badge } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import { cn } from "../lib/cn.ts";
import { formatNumber } from "../lib/format.ts";
import { redactor } from "../lib/redact.ts";

export type GroundingSpan = {
  id: string;
  start: number;
  end: number;
  supported: boolean;
  reason?: string;
  sourceId?: string;
  confidence?: number;
};

export type TextSegment = { key: string; text: string; span?: GroundingSpan };

/** Divide `text` em segmentos contíguos, ordenando e evitando sobreposições de `spans`. */
export function sliceSegments(text: string, spans: GroundingSpan[]): TextSegment[] {
  if (!text) return [];
  const sorted = [...spans]
    .map((s) => ({
      ...s,
      start: Math.max(0, Math.min(text.length, s.start)),
      end: Math.max(0, Math.min(text.length, s.end)),
    }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);

  const out: TextSegment[] = [];
  let cursor = 0;

  for (const span of sorted) {
    const start = Math.max(cursor, span.start);
    if (start >= span.end) continue;
    if (start > cursor) {
      out.push({ key: `plain-${cursor}`, text: text.slice(cursor, start) });
    }
    out.push({ key: span.id, text: text.slice(start, span.end), span });
    cursor = span.end;
  }
  if (cursor < text.length) {
    out.push({ key: `plain-${cursor}`, text: text.slice(cursor) });
  }
  return out;
}

/** Calcula proporção de embasamento (`0..1`) e contagem de trechos sem evidência. */
export function groundednessSummary(text: string, spans: GroundingSpan[]) {
  const segs = sliceSegments(text, spans);
  let unsupportedChars = 0;
  let unsupportedCount = 0;
  for (const seg of segs) {
    if (seg.span && !seg.span.supported) {
      unsupportedChars += seg.text.length;
      unsupportedCount += 1;
    }
  }
  const total = text.length;
  const ratio = total > 0 ? Math.max(0, (total - unsupportedChars) / total) : 1;
  return { unsupportedChars, unsupportedCount, ratio };
}

const pct = (v: number) => formatNumber(v, { style: "percent", maximumFractionDigits: 0 });

/** Visualizador de alucinações destacando trechos sem evidência em vermelho e sublinhado acessível. */
export function HallucinationViewer({
  text,
  spans,
  initialSpanId,
  className,
}: {
  text: string;
  spans: GroundingSpan[];
  initialSpanId?: string;
  className?: string;
}) {
  const [onlyUnsupported, setOnlyUnsupported] = useState(false);
  const segments = useMemo(() => sliceSegments(text, spans), [text, spans]);
  const summary = useMemo(() => groundednessSummary(text, spans), [text, spans]);

  const listedSpans = useMemo(
    () =>
      segments
        .map((s) => s.span)
        .filter((s): s is GroundingSpan => Boolean(s && (!onlyUnsupported || !s.supported))),
    [segments, onlyUnsupported],
  );

  const defaultId =
    initialSpanId ?? listedSpans.find((s) => !s.supported)?.id ?? listedSpans[0]?.id ?? "";
  const [selectedId, setSelectedId] = useState(defaultId);

  useEffect(() => {
    if (listedSpans.length > 0 && !listedSpans.some((s) => s.id === selectedId)) {
      setSelectedId(listedSpans[0]?.id ?? "");
    }
  }, [listedSpans, selectedId]);

  const active = listedSpans.find((s) => s.id === selectedId) ?? listedSpans[0];
  const redact = redactor();
  const ratioVariant =
    summary.ratio >= 0.85 ? "success" : summary.ratio >= 0.6 ? "warning" : "danger";

  return (
    <section
      aria-label="Verificação de evidências e alucinações"
      className={cn("grid gap-4 rounded-lg border border-border bg-surface p-4", className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold text-base">Verificação de Evidências</h2>
          <Badge variant={ratioVariant}>Embasamento: {pct(summary.ratio)}</Badge>
          <Badge variant={summary.unsupportedCount > 0 ? "danger" : "success"}>
            {summary.unsupportedCount} sem evidência
          </Badge>
        </div>
        <Button
          variant={onlyUnsupported ? "secondary" : "ghost"}
          size="sm"
          aria-pressed={onlyUnsupported}
          onClick={() => setOnlyUnsupported((v) => !v)}
        >
          Apenas sem evidência
        </Button>
      </header>

      {!text.trim() ? (
        <p className="py-6 text-center text-muted-foreground text-sm">Nenhum texto para análise.</p>
      ) : (
        <div className="grid gap-3">
          <article
            aria-label="Texto analisado"
            className="rounded-md border border-border bg-background p-3 text-sm leading-relaxed"
          >
            {segments.map((seg) => {
              const span = seg.span;
              if (!span || (onlyUnsupported && span.supported)) {
                return <span key={seg.key}>{seg.text}</span>;
              }
              const selected = span.id === active?.id;
              return (
                <button
                  key={seg.key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setSelectedId(span.id)}
                  className={cn(
                    "inline rounded px-1 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                    span.supported
                      ? "bg-success/10 text-foreground underline decoration-success/60 underline-offset-2"
                      : "bg-danger/15 font-medium text-foreground underline decoration-danger decoration-wavy decoration-2 underline-offset-2",
                    selected && "ring-2 ring-ring",
                  )}
                >
                  {seg.text}
                </button>
              );
            })}
          </article>

          {active && (
            <aside
              aria-label="Detalhes do trecho"
              className="grid gap-2 rounded-md border border-border bg-background p-3 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={active.supported ? "success" : "danger"}>
                  {active.supported ? "Com evidência" : "Sem evidência"}
                </Badge>
                {active.sourceId && <Badge variant="neutral">fonte: {active.sourceId}</Badge>}
                {active.confidence !== undefined && (
                  <Badge variant="neutral">confiança: {pct(active.confidence)}</Badge>
                )}
              </div>
              <p className="text-muted-foreground">
                {redact.redact(
                  active.reason ??
                    (active.supported
                      ? "Trecho corroborado pelo contexto recuperado."
                      : "Nenhuma evidência correspondente encontrada nos trechos recuperados."),
                )}
              </p>
            </aside>
          )}
        </div>
      )}
    </section>
  );
}
