import {
  DEFAULT_NODE_PORTS,
  type LintPort,
  lintPipelineGraph,
  type PipelineLintDiagnostic,
  type PipelineLintResult,
} from "../../../../src/graph/pipelineLinter.ts";
import type { NodeType, StudioEdge, StudioNode } from "./domain.ts";
import type { StudioFlowEdge, StudioFlowNode } from "./flow.ts";
import { getSubgraphDefinition, portsForNode } from "./subgraphs.ts";

export type { PipelineLintDiagnostic, PipelineLintResult };

export const EMPTY_LINT_DIAGNOSTICS: readonly PipelineLintDiagnostic[] = [];
const CLEAN: PipelineLintResult = {
  valid: true,
  diagnostics: [],
  errorCount: 0,
  warningCount: 0,
  hasPortOrWiringIssues: false,
};

/** Analisa o grafo do React Flow quanto a portas desconectadas, fiação inválida e configs obrigatórias. */
export function lintCanvasPipeline(
  nodes: readonly StudioFlowNode[],
  edges: readonly StudioFlowEdge[],
): PipelineLintResult {
  if (nodes.length === 0) return CLEAN;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const studioNodes: StudioNode[] = nodes.map((n) => ({
    id: n.id,
    type: (n.type ?? "custom") as NodeType,
    position: n.position,
    state: n.data.state,
    data: n.data.config,
  }));
  const studioEdges: StudioEdge[] = edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    ...(e.sourceHandle && { sourceHandle: e.sourceHandle }),
    ...(e.targetHandle && { targetHandle: e.targetHandle }),
  }));
  return lintPipelineGraph(studioNodes, studioEdges, {
    portsOf: (node) => {
      const flowNode = byId.get(node.id);
      const ports = portsForNode(flowNode);
      const isSub = flowNode?.type === "custom" && getSubgraphDefinition(flowNode) !== null;
      const defaults = DEFAULT_NODE_PORTS[node.type];
      const mark = (list: typeof ports.inputs, base: LintPort[]): LintPort[] =>
        list.map((p) => ({
          ...p,
          required: isSub ? true : base.find((b) => b.id === p.id)?.required,
        }));
      return {
        inputs: mark(ports.inputs, defaults.inputs),
        outputs: mark(ports.outputs, defaults.outputs),
      };
    },
  });
}

/** Compara apenas identidade, tipo, config e ligações (ignora posição/seleção/arraste). */
export function sameLintInput(
  aNodes: readonly StudioFlowNode[],
  aEdges: readonly StudioFlowEdge[],
  bNodes: readonly StudioFlowNode[],
  bEdges: readonly StudioFlowEdge[],
): boolean {
  if (aNodes.length !== bNodes.length || aEdges.length !== bEdges.length) return false;
  return (
    aNodes.every(
      (a, i) =>
        a.id === bNodes[i]?.id &&
        a.type === bNodes[i]?.type &&
        a.data.config === bNodes[i]?.data.config,
    ) &&
    aEdges.every(
      (a, i) =>
        a.id === bEdges[i]?.id &&
        a.source === bEdges[i]?.source &&
        a.sourceHandle === bEdges[i]?.sourceHandle &&
        a.target === bEdges[i]?.target &&
        a.targetHandle === bEdges[i]?.targetHandle,
    )
  );
}
