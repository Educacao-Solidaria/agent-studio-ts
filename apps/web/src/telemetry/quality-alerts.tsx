import { useMemo, useState } from "react";
import { Icon } from "../components/icons.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import { cn } from "../lib/cn.ts";
import { formatNumber } from "../lib/format.ts";

export type QualitySnapshot = {
  accuracy?: number;
  faithfulness?: number;
  relevance?: number;
  groundedness?: number;
  ttftMs?: number;
  errorRate?: number;
};

export type QualityTargets = {
  minScore?: number;
  maxTtftMs?: number;
  maxErrorRate?: number;
};

export type AlertSeverity = "warning" | "critical";

export type QualityAlert = {
  id: string;
  metric: string;
  title: string;
  detail: string;
  severity: AlertSeverity;
};

const SCORE_METRICS: Array<{ key: keyof QualitySnapshot; label: string }> = [
  { key: "accuracy", label: "Acurácia" },
  { key: "faithfulness", label: "Fidelidade" },
  { key: "relevance", label: "Relevância" },
  { key: "groundedness", label: "Embasamento" },
];

const pct = (v: number) => formatNumber(v, { style: "percent", maximumFractionDigits: 1 });

/** Avalia métricas de qualidade e SLA contra metas configuráveis (padrão: 85%, 800 ms, 1%). */
export function evaluateQualityAlerts(
  snapshot: QualitySnapshot,
  targets: QualityTargets = {},
): QualityAlert[] {
  const minScore = targets.minScore ?? 0.85;
  const maxTtftMs = targets.maxTtftMs ?? 800;
  const maxErrorRate = targets.maxErrorRate ?? 0.01;
  const alerts: QualityAlert[] = [];

  for (const { key, label } of SCORE_METRICS) {
    const val = snapshot[key];
    if (typeof val !== "number" || !Number.isFinite(val)) continue;
    if (val < minScore) {
      alerts.push({
        id: `quality-${key}`,
        metric: key,
        title: `${label} abaixo da meta`,
        detail: `Atual: ${pct(val)} · Meta mínima: ${pct(minScore)}`,
        severity: val < minScore * 0.85 ? "critical" : "warning",
      });
    }
  }

  if (
    typeof snapshot.ttftMs === "number" &&
    Number.isFinite(snapshot.ttftMs) &&
    snapshot.ttftMs > maxTtftMs
  ) {
    alerts.push({
      id: "sla-ttft",
      metric: "ttftMs",
      title: "TTFT acima do limite de SLA",
      detail: `Atual: ${formatNumber(snapshot.ttftMs, { maximumFractionDigits: 0 })} ms · Limite: ${maxTtftMs} ms`,
      severity: snapshot.ttftMs > maxTtftMs * 1.5 ? "critical" : "warning",
    });
  }

  if (
    typeof snapshot.errorRate === "number" &&
    Number.isFinite(snapshot.errorRate) &&
    snapshot.errorRate > maxErrorRate
  ) {
    alerts.push({
      id: "sla-error-rate",
      metric: "errorRate",
      title: "Taxa de erro acima do SLA",
      detail: `Atual: ${pct(snapshot.errorRate)} · Limite: ${pct(maxErrorRate)}`,
      severity: snapshot.errorRate > maxErrorRate * 2 ? "critical" : "warning",
    });
  }

  return alerts;
}

/** Lista de notificações visuais para violações de qualidade e SLA com reconhecimento acessível. */
export function QualityAlerts({
  snapshot,
  targets,
  onDismiss,
  className,
}: {
  snapshot: QualitySnapshot;
  targets?: QualityTargets;
  onDismiss?: (id: string) => void;
  className?: string;
}) {
  const [dismissed, setDismissed] = useState<Record<string, boolean>>({});
  const allAlerts = useMemo(() => evaluateQualityAlerts(snapshot, targets), [snapshot, targets]);
  const visible = useMemo(() => allAlerts.filter((a) => !dismissed[a.id]), [allAlerts, dismissed]);

  const acknowledge = (id: string) => {
    setDismissed((prev) => ({ ...prev, [id]: true }));
    onDismiss?.(id);
  };

  return (
    <section
      aria-label="Alertas de qualidade e SLA"
      aria-live="polite"
      className={cn("grid gap-3 rounded-lg border border-border bg-surface p-4", className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold text-base">Alertas de Qualidade</h2>
          <Badge variant={visible.length > 0 ? "danger" : "success"}>
            {visible.length > 0 ? `${visible.length} ativos` : "Dentro da meta"}
          </Badge>
        </div>
        {allAlerts.length > visible.length && (
          <Button variant="ghost" size="sm" onClick={() => setDismissed({})}>
            Reexibir reconhecidos
          </Button>
        )}
      </header>

      {visible.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          {allAlerts.length === 0
            ? "Todas as métricas de acurácia, fidelidade e SLA estão dentro das metas."
            : "Todos os alertas ativos foram reconhecidos."}
        </p>
      ) : (
        <ul className="grid gap-2">
          {visible.map((alert) => {
            const isCrit = alert.severity === "critical";
            return (
              <li key={alert.id}>
                <div
                  role="alert"
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2",
                    isCrit ? "border-danger bg-danger/10" : "border-warning bg-warning/10",
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    <Icon
                      name="warning"
                      size={16}
                      className={cn("mt-0.5 shrink-0", isCrit ? "text-danger" : "text-warning")}
                    />
                    <div className="grid gap-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={isCrit ? "danger" : "warning"}>
                          {isCrit ? "Crítico" : "Atenção"}
                        </Badge>
                        <span className="font-medium text-foreground text-xs">{alert.title}</span>
                      </div>
                      <p className="font-mono text-muted-foreground text-xs">{alert.detail}</p>
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={`Reconhecer alerta: ${alert.title}`}
                    onClick={() => acknowledge(alert.id)}
                  >
                    Reconhecer
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
