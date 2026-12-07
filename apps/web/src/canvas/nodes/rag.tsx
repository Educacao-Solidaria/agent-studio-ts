import type { NodeProps } from "@xyflow/react";
import { Icon } from "../../components/icons.tsx";
import { cn } from "../../lib/cn.ts";
import { formatDuration, formatNumber } from "../../lib/format.ts";
import type { RagNodeConfig } from "../domain.ts";
import { NODE_LABELS, type StudioFlowNode } from "../flow.ts";
import { nodeCardClass, PortHandle, StatusBadge } from "../node-chrome.tsx";
import { NodeErrorNotice } from "../node-error.tsx";
import { useLiveStatus } from "../node-status.ts";
import { NODE_PORTS } from "../ports.ts";

export type RagNodeProps = NodeProps<StudioFlowNode<Partial<RagNodeConfig>, "rag">>;

const DEFAULT_TOP_K = 5;
const DEFAULT_MIN_SCORE = 0.7;
const DEFAULT_RRF_K = 60;
const MODE_LABELS: Record<RagNodeConfig["searchMode"], string> = {
  dense: "Densa",
  sparse: "Esparsa",
  hybrid: "Híbrida",
};

/** Resume coleção(ões), modo de busca, top-k, constante RRF e rerank do nó RAG. */
export function summarizeRagConfig(config?: Partial<RagNodeConfig>) {
  const primary = typeof config?.collectionName === "string" ? config.collectionName.trim() : "";
  const seen = new Set(primary ? [primary] : []);
  const extra = Array.isArray(config?.collections)
    ? config.collections
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter((item) => item.length > 0 && !seen.has(item) && seen.add(item))
    : [];
  const allCollections = [...(primary ? [primary] : []), ...extra];
  const hasCollection = allCollections.length > 0;
  const searchMode =
    config?.searchMode && Object.hasOwn(MODE_LABELS, config.searchMode)
      ? config.searchMode
      : "hybrid";
  const rawTopK = config?.topK;
  const topK =
    typeof rawTopK === "number" && Number.isFinite(rawTopK) && rawTopK >= 1 && rawTopK <= 100
      ? Math.floor(rawTopK)
      : DEFAULT_TOP_K;
  const rawScore = config?.minScore;
  const minScore =
    typeof rawScore === "number" && Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= 1
      ? rawScore
      : DEFAULT_MIN_SCORE;
  const rawRrfK = config?.rrfK;
  const rrfK =
    typeof rawRrfK === "number" && Number.isFinite(rawRrfK) && rawRrfK >= 1
      ? Math.floor(rawRrfK)
      : DEFAULT_RRF_K;
  const rerank = config?.rerank !== false;
  const rawTopN = config?.rerankTopN;
  const rerankTopN =
    rerank && typeof rawTopN === "number" && Number.isFinite(rawTopN) && rawTopN >= 1
      ? Math.floor(rawTopN)
      : null;

  return {
    hasCollection,
    collectionLabel: allCollections[0] ?? "Coleção não definida",
    collectionTitle: allCollections.join(", "),
    extraCollections: Math.max(0, allCollections.length - 1),
    searchMode,
    modeLabel: MODE_LABELS[searchMode],
    topK,
    minScore,
    rrfK,
    rerank,
    rerankTopN,
  };
}

/**
 * Nó visual do Brain Router (Hybrid RAG). Registrado automaticamente por `canvas/node-types.ts`.
 * Exibe coleção(ões) selecionadas, modo de busca, top-k, constante RRF (k) e estado do rerank.
 */
export function RagNode({ id, data, selected }: RagNodeProps) {
  const { state: contract, error, lastExecutionDurationMs: durationMs, config } = data;
  const status = useLiveStatus(id) ?? { state: contract, error, durationMs };
  const { inputs, outputs } = NODE_PORTS.rag;
  const summary = summarizeRagConfig(config);
  const rerankLabel = summary.rerank
    ? summary.rerankTopN !== null
      ? `Rerank Top-${formatNumber(summary.rerankTopN)}`
      : "Rerank ativo"
    : "Sem rerank";

  return (
    <div className={nodeCardClass(selected, status.state, "w-64")}>
      {inputs.map((port, i) => (
        <PortHandle key={port.id} port={port} type="target" index={i} count={inputs.length} />
      ))}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Icon name="search" size={14} className="shrink-0 text-primary" />
          <span className="truncate font-medium text-sm">{NODE_LABELS.rag}</span>
        </div>
        <StatusBadge state={status.state} />
      </div>
      <div className="mt-1.5 grid gap-1 border-t pt-1.5 text-xs">
        <div className="flex items-center justify-between gap-1.5">
          <span
            className={cn(
              "truncate font-medium",
              !summary.hasCollection && "text-muted-foreground",
            )}
            title={summary.collectionTitle || undefined}
          >
            {summary.collectionLabel}
          </span>
          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
            {summary.modeLabel}
          </span>
        </div>
        <span className="truncate text-muted-foreground tabular-nums">
          Top-k {formatNumber(summary.topK)}
          {summary.searchMode === "hybrid" && ` · RRF k=${formatNumber(summary.rrfK)}`} · Score{" "}
          {formatNumber(summary.minScore, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </span>
        <span className="truncate text-muted-foreground">
          {rerankLabel}
          {summary.extraCollections > 0 &&
            ` · +${summary.extraCollections} ${summary.extraCollections === 1 ? "coleção" : "coleções"}`}
        </span>
      </div>
      <NodeErrorNotice
        nodeId={id}
        nodeType="rag"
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

export default RagNode;
