import type { NodeProps } from "@xyflow/react";
import { formatDuration } from "../lib/format.ts";
import { NODE_LABELS, type StudioFlowNode } from "./flow.ts";
import { nodeCardClass, PortHandle, STATES, StatusBadge } from "./node-chrome.tsx";
import { NodeErrorNotice } from "./node-error.tsx";
import { useLiveStatus } from "./node-status.ts";
import { NODE_PORTS } from "./ports.ts";
import { getSubgraphDefinition, portsForSubgraph } from "./subgraphs.ts";

export { STATES };

/**
 * Nó genérico: todo tipo sem componente próprio em `canvas/nodes/` é desenhado assim. O estado
 * vem da execução ao vivo (assinada só para este nó) e, antes dela, do contrato (`data`). Em
 * execução o ícone gira, menos para quem pediu menos movimento (`motion-safe`).
 */
export function DefaultNode({ id, type, data, selected }: NodeProps<StudioFlowNode>) {
  const { state: contract, error, lastExecutionDurationMs: durationMs } = data;
  const status = useLiveStatus(id) ?? { state: contract, error, durationMs };
  const subgraph = type === "custom" ? getSubgraphDefinition({ data }) : null;
  const { inputs, outputs } = subgraph ? portsForSubgraph(subgraph) : NODE_PORTS[type];
  return (
    <div className={nodeCardClass(selected, status.state, "min-w-44")}>
      {inputs.map((port, i) => (
        <PortHandle key={port.id} port={port} type="target" index={i} count={inputs.length} />
      ))}
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium text-sm">{subgraph ? subgraph.name : NODE_LABELS[type]}</span>
        <StatusBadge state={status.state} />
      </div>
      {subgraph && (
        <p className="mt-1 text-muted-foreground text-xs">
          Módulo · {subgraph.nodes.length} {subgraph.nodes.length === 1 ? "nó" : "nós"}
        </p>
      )}
      <NodeErrorNotice
        nodeId={id}
        nodeType={type}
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
