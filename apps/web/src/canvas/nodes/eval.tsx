import type { NodeProps } from "@xyflow/react";
import { Icon } from "../../components/icons.tsx";
import { Badge } from "../../components/ui/badge.tsx";
import { cn } from "../../lib/cn.ts";
import { formatCurrency, formatDuration, formatNumber } from "../../lib/format.ts";
import type { EvalMetricKey, EvalNodeConfig } from "../domain.ts";
import { NODE_LABELS, type StudioFlowNode } from "../flow.ts";
import { nodeCardClass, PortHandle, StatusBadge } from "../node-chrome.tsx";
import { NodeErrorNotice } from "../node-error.tsx";
import { useLiveStatus } from "../node-status.ts";
import { NODE_PORTS } from "../ports.ts";

export type EvalOutcome = "pass" | "fail";
export type EvalScoreKey = "faithfulness" | "relevance" | "accuracy";

export type EvalScores = Partial<Record<EvalScoreKey, number>> & {
  overall?: number;
  overallScore?: number;
  latencyMs?: number;
  costUsd?: number;
  passed?: boolean;
};

export type EvalNodeData = Partial<EvalNodeConfig> &
  EvalScores & { scores?: EvalScores; evalMetrics?: EvalScores };

export type EvalNodeProps = NodeProps<StudioFlowNode<EvalNodeData, "eval">>;

export type EvalScoreRow = {
  key: EvalScoreKey | "overall";
  label: string;
  score: number;
  passed: boolean;
};

export const EVAL_METRIC_LABELS: Record<EvalMetricKey, string> = {
  faithfulness: "Fidelidade",
  relevance: "Relevância",
  latency: "Latência",
  accuracy: "Acurácia",
  cost: "Custo",
};

const SCORE_KEYS: readonly EvalScoreKey[] = ["faithfulness", "relevance", "accuracy"];
const DEFAULT_MIN_PASS_SCORE = 0.8;

const validScore = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
const nonNeg = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
const formatScore = (score: number) =>
  formatNumber(score, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Resume configuração, scores pós-geração (fidelidade e relevância) e aprovação do nó Eval. */
export function summarizeEvalConfig(config?: EvalNodeData) {
  const seen = new Set<EvalMetricKey>();
  const metrics = Array.isArray(config?.metrics)
    ? config.metrics.filter(
        (item): item is EvalMetricKey =>
          typeof item === "string" &&
          Object.hasOwn(EVAL_METRIC_LABELS, item) &&
          !seen.has(item as EvalMetricKey) &&
          Boolean(seen.add(item as EvalMetricKey)),
      )
    : [];

  const minPassScore = validScore(config?.minPassScore)
    ? config.minPassScore
    : DEFAULT_MIN_PASS_SCORE;
  const alertOnFailure = config?.alertOnFailure !== false;
  const from = <K extends keyof EvalScores>(k: K) => [
    config?.evalMetrics?.[k],
    config?.scores?.[k],
    config?.[k],
  ];

  const scoreRows: EvalScoreRow[] = SCORE_KEYS.flatMap((key) => {
    const score = from(key).find(validScore) ?? null;
    return score === null
      ? []
      : [{ key, label: EVAL_METRIC_LABELS[key], score, passed: score >= minPassScore }];
  });

  const explicitOverall = [...from("overallScore"), ...from("overall")].find(validScore) ?? null;
  const overallScore =
    explicitOverall ??
    (scoreRows.length > 0
      ? scoreRows.reduce((sum, row) => sum + row.score, 0) / scoreRows.length
      : null);
  if (scoreRows.length === 0 && overallScore !== null) {
    scoreRows.push({
      key: "overall",
      label: "Score geral",
      score: overallScore,
      passed: overallScore >= minPassScore,
    });
  }

  const explicitPassed = from("passed").find((v): v is boolean => typeof v === "boolean");
  const passed = explicitPassed ?? (overallScore !== null ? overallScore >= minPassScore : null);
  const outcome: EvalOutcome | null = passed === null ? null : passed ? "pass" : "fail";
  const scoredKeys = new Set<string>(scoreRows.map((row) => row.key));
  const pickNonNeg = (k: "latencyMs" | "costUsd") =>
    from(k).find((v): v is number => nonNeg(v) !== null) ?? null;

  return {
    metrics,
    remainingMetrics: metrics.filter((metric) => !scoredKeys.has(metric)),
    minPassScore,
    alertOnFailure,
    overallScore,
    scoreRows,
    outcome,
    latencyMs: pickNonNeg("latencyMs"),
    costUsd: pickNonNeg("costUsd"),
  };
}

/**
 * Nó visual avaliador de qualidade de respostas. Registrado automaticamente por `canvas/node-types.ts`.
 * Exibe scores de fidelidade e relevância calculados após a geração, nota mínima e aprovação.
 */
export function EvalNode({ id, data, selected }: EvalNodeProps) {
  const { state: contract, error, lastExecutionDurationMs: durationMs, config } = data;
  const status = useLiveStatus(id) ?? { state: contract, error, durationMs };
  const { inputs, outputs } = NODE_PORTS.eval;
  const s = summarizeEvalConfig(config);

  return (
    <div className={nodeCardClass(selected, status.state, "w-64")}>
      {inputs.map((port, i) => (
        <PortHandle key={port.id} port={port} type="target" index={i} count={inputs.length} />
      ))}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Icon name="success" size={14} className="shrink-0 text-primary" />
          <span className="truncate font-medium text-sm">{NODE_LABELS.eval}</span>
        </div>
        <StatusBadge state={status.state} />
      </div>
      <div className="mt-1.5 grid gap-1.5 border-t pt-1.5 text-xs">
        <div className="flex items-center justify-between gap-1.5">
          <span className="truncate text-muted-foreground tabular-nums">
            Nota mín. {formatScore(s.minPassScore)} ·{" "}
            {s.alertOnFailure ? "Alerta ativo" : "Sem alerta"}
          </span>
          {s.outcome === "pass" && <Badge variant="success">Aprovado</Badge>}
          {s.outcome === "fail" && (
            <Badge variant={s.alertOnFailure ? "danger" : "warning"}>Reprovado</Badge>
          )}
        </div>
        {s.scoreRows.length > 0 ? (
          <div className="grid gap-1">
            {s.scoreRows.map((row) => (
              <div key={row.key} className="grid gap-0.5">
                <div className="flex items-center justify-between gap-2 tabular-nums">
                  <span className="text-muted-foreground">{row.label}</span>
                  <span className="font-medium text-surface-foreground">
                    {formatScore(row.score)}
                  </span>
                </div>
                <div
                  role="img"
                  aria-label={`${row.label}: ${Math.round(row.score * 100)}%`}
                  className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className={cn(
                      "h-full",
                      row.passed ? "bg-success" : s.alertOnFailure ? "bg-danger" : "bg-warning",
                    )}
                    style={{ width: `${Math.round(row.score * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <span className="truncate text-muted-foreground">
            {s.metrics.length > 0 ? "Aguardando scores pós-geração" : "Métricas não definidas"}
          </span>
        )}
        {(s.remainingMetrics.length > 0 || s.latencyMs !== null || s.costUsd !== null) && (
          <div className="flex flex-wrap items-center gap-1">
            {s.remainingMetrics.map((metric) => (
              <Badge key={metric} variant="neutral" className="text-[11px]">
                {EVAL_METRIC_LABELS[metric]}
              </Badge>
            ))}
            {s.latencyMs !== null && (
              <span className="text-muted-foreground tabular-nums">
                {formatDuration(s.latencyMs)}
              </span>
            )}
            {s.costUsd !== null && (
              <span className="text-muted-foreground tabular-nums">
                {formatCurrency(s.costUsd)}
              </span>
            )}
          </div>
        )}
      </div>
      <NodeErrorNotice
        nodeId={id}
        nodeType="eval"
        error={status.error}
        errorStack={status.errorStack}
      />
      {status.durationMs !== undefined && (
        <p className="mt-1 text-muted-foreground text-xs">{formatDuration(status.durationMs)}</p>
      )}
      {outputs.map((port, i) => (
        <PortHandle key={port.id} port={port} type="source" index={i} count={outputs.length} />
      ))}
    </div>
  );
}

export default EvalNode;
