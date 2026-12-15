import { Badge, type BadgeProps } from "../components/ui/badge.tsx";
import { cn } from "../lib/cn.ts";
import { formatCurrency, formatNumber } from "../lib/format.ts";

export type ServiceHealth = "ok" | "degraded" | "down";

export type ExecutiveService = {
  name: string;
  role: string;
  status: ServiceHealth;
  p95Ms: number;
};

export type ExecutiveMetrics = {
  periodLabel?: string;
  totalRequests: number;
  cacheHitRate: number;
  costSavedUsd: number;
  totalCostUsd: number;
  p95LatencyMs: number;
  avgTtftMs: number;
  errorRate: number;
  qualityScore: number;
  services: ExecutiveService[];
};

const SERVICE_BADGE: Record<ServiceHealth, BadgeProps["variant"]> = {
  ok: "success",
  degraded: "warning",
  down: "danger",
};

const SERVICE_LABEL: Record<ServiceHealth, string> = {
  ok: "Operacional",
  degraded: "Degradado",
  down: "Indisponível",
};

const pct = (v: number) => formatNumber(v, { style: "percent", maximumFractionDigits: 1 });
const int = (v: number) => formatNumber(v, { maximumFractionDigits: 0 });

/** Calcula indicadores consolidados de economia, saúde de serviços e conformidade SLA. */
export function summarizeExecutive(metrics: ExecutiveMetrics) {
  const grossCost = metrics.totalCostUsd + metrics.costSavedUsd;
  const netSavingsPct = grossCost > 0 ? metrics.costSavedUsd / grossCost : 0;
  const healthyServices = metrics.services.filter((s) => s.status === "ok").length;
  const slaHealthy = metrics.avgTtftMs <= 800 && metrics.errorRate <= 0.01;
  return { netSavingsPct, healthyServices, slaHealthy };
}

/** Dashboard executivo consolidado com custo, economia de cache, SLA, qualidade e saúde dos serviços. */
export function ExecutiveDashboard({
  metrics,
  className,
}: {
  metrics: ExecutiveMetrics;
  className?: string;
}) {
  const summary = summarizeExecutive(metrics);
  const qualityOk = metrics.qualityScore >= 0.85;

  return (
    <section
      aria-label="Dashboard executivo do ecossistema de IA"
      className={cn("grid gap-4 rounded-lg border border-border bg-surface p-4", className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold text-base">Dashboard Executivo de IA</h2>
          {metrics.periodLabel && <Badge variant="neutral">{metrics.periodLabel}</Badge>}
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={summary.slaHealthy ? "success" : "warning"}>
            {summary.slaHealthy ? "SLA Saudável" : "Atenção SLA"}
          </Badge>
          <Badge variant="neutral">
            {summary.healthyServices}/{metrics.services.length} serviços ativos
          </Badge>
        </div>
      </header>

      <ul aria-label="Indicadores executivos" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <li className="grid gap-1 rounded-md border border-border bg-background p-3">
          <span className="text-muted-foreground text-xs">Economia com Cache</span>
          <span className="font-semibold text-lg tabular-nums">
            {formatCurrency(metrics.costSavedUsd)}
          </span>
          <span className="font-mono text-muted-foreground text-xs tabular-nums">
            Hit: {pct(metrics.cacheHitRate)} · {pct(summary.netSavingsPct)} economia
          </span>
        </li>

        <li className="grid gap-1 rounded-md border border-border bg-background p-3">
          <span className="text-muted-foreground text-xs">Custo &amp; Volume</span>
          <span className="font-semibold text-lg tabular-nums">
            {formatCurrency(metrics.totalCostUsd)}
          </span>
          <span className="font-mono text-muted-foreground text-xs tabular-nums">
            {int(metrics.totalRequests)} requisições
          </span>
        </li>

        <li className="grid gap-1 rounded-md border border-border bg-background p-3">
          <span className="text-muted-foreground text-xs">Latência &amp; SLA</span>
          <span className="font-semibold text-lg tabular-nums">
            TTFT {int(metrics.avgTtftMs)} ms
          </span>
          <span className="font-mono text-muted-foreground text-xs tabular-nums">
            p95: {int(metrics.p95LatencyMs)} ms · Erro: {pct(metrics.errorRate)}
          </span>
        </li>

        <li className="grid gap-1 rounded-md border border-border bg-background p-3">
          <span className="text-muted-foreground text-xs">Qualidade RAG</span>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-lg tabular-nums">{pct(metrics.qualityScore)}</span>
            <Badge variant={qualityOk ? "success" : "warning"}>
              {qualityOk ? "Na meta" : "Abaixo"}
            </Badge>
          </div>
          <span className="font-mono text-muted-foreground text-xs">Meta mínima: 85%</span>
        </li>
      </ul>

      <div className="grid gap-2">
        <h3 className="font-medium text-muted-foreground text-xs">Saúde dos Serviços</h3>
        <ul aria-label="Saúde dos serviços" className="grid gap-2 sm:grid-cols-2">
          {metrics.services.map((svc) => (
            <li
              key={svc.name}
              className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate font-mono font-semibold text-xs">{svc.name}</p>
                <p className="truncate text-muted-foreground text-xs">{svc.role}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-muted-foreground text-xs tabular-nums">
                  {int(svc.p95Ms)} ms
                </span>
                <Badge variant={SERVICE_BADGE[svc.status]}>{SERVICE_LABEL[svc.status]}</Badge>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
