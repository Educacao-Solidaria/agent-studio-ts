import { useState } from "react";
import { Badge, type BadgeProps } from "../components/ui/badge.tsx";
import { cn } from "../lib/cn.ts";
import { formatNumber } from "../lib/format.ts";

export type EvalRadarAxis = {
  key: string;
  label: string;
  score: number;
  baseline?: number;
};

const CX = 180;
const CY = 160;
const RADIUS = 104;
const GRID_LEVELS = [0.25, 0.5, 0.75, 1] as const;

/** Limita um score ao intervalo `[0, 1]`, tratando `NaN`/`Infinity` como `0`. */
export function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Calcula a média geral dos scores normalizados. */
export function overallScore(axes: EvalRadarAxis[]): number {
  if (axes.length === 0) return 0;
  return axes.reduce((acc, a) => acc + clampScore(a.score), 0) / axes.length;
}

/** Coordenada polar para o vértice `index` (começando no topo, 12h). */
export function radarPoint(
  index: number,
  total: number,
  ratio: number,
  cx = CX,
  cy = CY,
  radius = RADIUS,
): { x: number; y: number } {
  const angle = -Math.PI / 2 + (2 * Math.PI * index) / Math.max(1, total);
  const r = radius * clampScore(ratio);
  return {
    x: Number((cx + r * Math.cos(angle)).toFixed(2)),
    y: Number((cy + r * Math.sin(angle)).toFixed(2)),
  };
}

/** Gera a string `points` de um `<polygon>` SVG para uma série de razões `[0..1]`. */
export function radarPolygonPoints(values: number[], cx = CX, cy = CY, radius = RADIUS): string {
  return values
    .map((v, i) => {
      const p = radarPoint(i, values.length, v, cx, cy, radius);
      return `${p.x},${p.y}`;
    })
    .join(" ");
}

const pct = (v: number) =>
  formatNumber(clampScore(v), { style: "percent", maximumFractionDigits: 0 });

/** Gráfico de radar SVG puro (CSP-safe) para métricas de fidelidade, relevância e contexto RAG. */
export function EvalRadar({
  axes,
  target = 0.85,
  title = "Radar de Avaliação",
  seriesLabel = "Atual",
  baselineLabel = "Referência",
  className,
}: {
  axes: EvalRadarAxis[];
  target?: number;
  title?: string;
  seriesLabel?: string;
  baselineLabel?: string;
  className?: string;
}) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const mean = overallScore(axes);
  const safeTarget = clampScore(target);
  const hasBaseline = axes.some((a) => a.baseline !== undefined);

  const badgeVariant: BadgeProps["variant"] =
    mean >= safeTarget ? "success" : mean >= safeTarget * 0.8 ? "warning" : "danger";

  return (
    <section
      aria-label={title}
      className={cn("grid gap-4 rounded-lg border border-border bg-surface p-4", className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold text-base">{title}</h2>
          <Badge variant={badgeVariant}>Média: {pct(mean)}</Badge>
          <Badge variant="neutral">Meta: {pct(safeTarget)}</Badge>
        </div>
        <div className="flex items-center gap-3 text-muted-foreground text-xs">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-full bg-primary" aria-hidden="true" />
            {seriesLabel}
          </span>
          {hasBaseline && (
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block size-2.5 rounded-full bg-muted-foreground"
                aria-hidden="true"
              />
              {baselineLabel}
            </span>
          )}
        </div>
      </header>

      {axes.length < 3 ? (
        <p className="py-6 text-center text-muted-foreground text-sm">
          São necessárias ao menos 3 métricas para o radar.
        </p>
      ) : (
        <div className="grid items-center gap-4 md:grid-cols-[22rem_1fr]">
          <svg
            role="img"
            aria-label={`${title}: média ${pct(mean)}`}
            viewBox="0 0 360 320"
            className="mx-auto w-full max-w-[22rem]"
          >
            {GRID_LEVELS.map((lvl) => (
              <polygon
                key={lvl}
                points={radarPolygonPoints(axes.map(() => lvl))}
                className="fill-none stroke-border stroke-1"
              />
            ))}
            <polygon
              points={radarPolygonPoints(axes.map(() => safeTarget))}
              strokeDasharray="4 3"
              className="fill-none stroke-warning stroke-1"
            />
            {axes.map((axis, i) => {
              const outer = radarPoint(i, axes.length, 1);
              const labelPos = radarPoint(i, axes.length, 1.24, CX, CY, RADIUS);
              const anchor =
                Math.abs(labelPos.x - CX) < 12 ? "middle" : labelPos.x > CX ? "start" : "end";
              return (
                <g key={axis.key}>
                  <line
                    x1={CX}
                    y1={CY}
                    x2={outer.x}
                    y2={outer.y}
                    className="stroke-border stroke-1"
                  />
                  <text
                    x={labelPos.x}
                    y={labelPos.y}
                    textAnchor={anchor}
                    dominantBaseline="central"
                    className={cn(
                      "fill-muted-foreground text-[11px]",
                      activeKey === axis.key && "fill-foreground font-semibold",
                    )}
                  >
                    {axis.label}
                  </text>
                </g>
              );
            })}
            {hasBaseline && (
              <polygon
                points={radarPolygonPoints(axes.map((a) => clampScore(a.baseline ?? 0)))}
                strokeDasharray="3 3"
                className="fill-muted-foreground/20 stroke-muted-foreground stroke-1"
              />
            )}
            <polygon
              points={radarPolygonPoints(axes.map((a) => clampScore(a.score)))}
              className="fill-primary/25 stroke-2 stroke-primary"
            />
            {axes.map((axis, i) => {
              const pt = radarPoint(i, axes.length, axis.score);
              const isSelected = activeKey === axis.key;
              return (
                <circle
                  key={axis.key}
                  cx={pt.x}
                  cy={pt.y}
                  r={isSelected ? 5 : 3.5}
                  className={cn("fill-primary", isSelected && "stroke-2 stroke-background")}
                />
              );
            })}
          </svg>

          <ul aria-label="Resumo das métricas de avaliação" className="grid gap-2">
            {axes.map((axis) => {
              const score = clampScore(axis.score);
              const passed = score >= safeTarget;
              const selected = activeKey === axis.key;
              return (
                <li key={axis.key}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setActiveKey(selected ? null : axis.key)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-xs transition-colors",
                      "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "border-primary bg-accent/50"
                        : "border-border bg-background hover:bg-muted",
                    )}
                  >
                    <span className="font-medium">{axis.label}</span>
                    <span className="flex items-center gap-2 font-mono tabular-nums">
                      {axis.baseline !== undefined && (
                        <span className="text-muted-foreground">ref {pct(axis.baseline)}</span>
                      )}
                      <Badge variant={passed ? "success" : "warning"}>{pct(score)}</Badge>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
