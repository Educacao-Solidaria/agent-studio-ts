import type { NodeProps } from "@xyflow/react";
import { Icon } from "../../components/icons.tsx";
import { Badge } from "../../components/ui/badge.tsx";
import { formatDuration, formatNumber } from "../../lib/format.ts";
import type { CacheNodeConfig } from "../domain.ts";
import { NODE_LABELS, type StudioFlowNode } from "../flow.ts";
import { nodeCardClass, PortHandle, StatusBadge } from "../node-chrome.tsx";
import { NodeErrorNotice } from "../node-error.tsx";
import { useLiveStatus } from "../node-status.ts";
import { NODE_PORTS } from "../ports.ts";

export type CacheOutcome = "hit" | "miss" | "bypass";

export type CacheNodeData = Partial<CacheNodeConfig> & {
  hits?: number;
  misses?: number;
  stats?: { hits?: number; misses?: number };
  cacheMetrics?: { hit?: boolean; similarityScore?: number; latencySavedMs?: number };
  lastOutcome?: CacheOutcome;
};

export type CacheNodeProps = NodeProps<StudioFlowNode<CacheNodeData, "cache">>;

const DEFAULT_THRESHOLD = 0.85;
const DEFAULT_MAX_ENTRIES = 10_000;
const DEFAULT_TTL_SECONDS = 3600;
const POLICIES = new Set<CacheNodeConfig["evictPolicy"]>(["lru", "lfu", "fifo"]);

const nonNegInt = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;

function formatTtl(ttlSeconds: number) {
  if (ttlSeconds === 0) return "Sem TTL";
  if (ttlSeconds < 60) return `TTL ${formatNumber(ttlSeconds)} s`;
  if (ttlSeconds < 3600) return `TTL ${formatNumber(Math.round(ttlSeconds / 60))} min`;
  return `TTL ${formatNumber(ttlSeconds / 3600, { maximumFractionDigits: 1 })} h`;
}

/** Resume configuração, estado de bypass e métricas hit/miss do nó de cache semântico. */
export function summarizeCacheConfig(config?: CacheNodeData) {
  const rawThreshold = config?.similarityThreshold;
  const similarityThreshold =
    typeof rawThreshold === "number" &&
    Number.isFinite(rawThreshold) &&
    rawThreshold >= 0 &&
    rawThreshold <= 1
      ? rawThreshold
      : DEFAULT_THRESHOLD;
  const maxEntries =
    typeof config?.maxEntries === "number" &&
    Number.isFinite(config.maxEntries) &&
    config.maxEntries > 0
      ? Math.floor(config.maxEntries)
      : DEFAULT_MAX_ENTRIES;
  const ttlSeconds = nonNegInt(config?.ttlSeconds, DEFAULT_TTL_SECONDS);
  const evictPolicy =
    typeof config?.evictPolicy === "string" &&
    POLICIES.has(config.evictPolicy as CacheNodeConfig["evictPolicy"])
      ? config.evictPolicy
      : "lru";
  const bypass = config?.bypass === true;

  const hits = nonNegInt(config?.hits ?? config?.stats?.hits, 0);
  const misses = nonNegInt(config?.misses ?? config?.stats?.misses, 0);
  const total = hits + misses;
  const hitRate = total > 0 ? Math.round((hits / total) * 100) : null;

  let lastOutcome: CacheOutcome | null = null;
  if (bypass) {
    lastOutcome = "bypass";
  } else if (
    config?.lastOutcome === "hit" ||
    config?.lastOutcome === "miss" ||
    config?.lastOutcome === "bypass"
  ) {
    lastOutcome = config.lastOutcome;
  } else if (typeof config?.cacheMetrics?.hit === "boolean") {
    lastOutcome = config.cacheMetrics.hit ? "hit" : "miss";
  }

  const rawScore = config?.cacheMetrics?.similarityScore;
  const similarityScore =
    typeof rawScore === "number" && Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= 1
      ? rawScore
      : null;

  return {
    similarityThreshold,
    maxEntries,
    ttlSeconds,
    evictPolicy,
    bypass,
    hits,
    misses,
    hitRate,
    lastOutcome,
    similarityScore,
  };
}

/**
 * Nó visual do Semantic Cache. Registrado automaticamente por `canvas/node-types.ts`.
 * Exibe limiar de similaridade, política de descarte, TTL, modo de bypass e proporção hit/miss.
 */
export function CacheNode({ id, data, selected }: CacheNodeProps) {
  const { state: contract, error, lastExecutionDurationMs: durationMs, config } = data;
  const status = useLiveStatus(id) ?? { state: contract, error, durationMs };
  const { inputs, outputs } = NODE_PORTS.cache;
  const summary = summarizeCacheConfig(config);

  return (
    <div className={nodeCardClass(selected, status.state, "w-64")}>
      {inputs.map((port, i) => (
        <PortHandle key={port.id} port={port} type="target" index={i} count={inputs.length} />
      ))}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Icon name="flow" size={14} className="shrink-0 text-primary" />
          <span className="truncate font-medium text-sm">{NODE_LABELS.cache}</span>
        </div>
        <StatusBadge state={status.state} />
      </div>
      <div className="mt-1.5 grid gap-1 border-t pt-1.5 text-xs">
        <div className="flex items-center justify-between gap-1.5">
          <span className="truncate text-muted-foreground tabular-nums">
            Limiar{" "}
            {formatNumber(summary.similarityThreshold, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{" "}
            · {summary.evictPolicy.toUpperCase()} · {formatTtl(summary.ttlSeconds)}
          </span>
          {summary.lastOutcome === "bypass" && (
            <Badge variant="warning" className="shrink-0">
              Bypass
            </Badge>
          )}
          {summary.lastOutcome === "hit" && (
            <Badge variant="success" className="shrink-0">
              Hit
            </Badge>
          )}
          {summary.lastOutcome === "miss" && (
            <Badge variant="neutral" className="shrink-0">
              Miss
            </Badge>
          )}
        </div>
        {summary.bypass ? (
          <span className="truncate text-muted-foreground">Cache ignorado (bypass ativo)</span>
        ) : (
          <div className="grid gap-1">
            <div className="flex items-center justify-between gap-2 text-muted-foreground tabular-nums">
              <span>
                Hit {formatNumber(summary.hits)} · Miss {formatNumber(summary.misses)}
              </span>
              {summary.hitRate !== null ? (
                <span className="font-medium text-surface-foreground">
                  {formatNumber(summary.hitRate / 100, { style: "percent" })}
                </span>
              ) : (
                summary.similarityScore !== null && (
                  <span>
                    Sim.{" "}
                    {formatNumber(summary.similarityScore, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                )
              )}
            </div>
            <div
              role="img"
              aria-label={
                summary.hitRate !== null
                  ? `Taxa de acerto do cache: ${summary.hitRate}%`
                  : "Sem consultas ao cache"
              }
              className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
            >
              <div className="h-full bg-success" style={{ width: `${summary.hitRate ?? 0}%` }} />
            </div>
          </div>
        )}
      </div>
      <NodeErrorNotice
        nodeId={id}
        nodeType="cache"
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

export default CacheNode;
