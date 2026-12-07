import {
  expandSubgraph,
  groupNodesIntoSubgraph,
  type SubgraphDefinition,
  SubgraphDefinitionSchema,
} from "../../../../src/graph/subgraphs.ts";
import { type Link, refuseConnection } from "./connection-rules.ts";
import type { NodeType, StudioEdge, StudioNode } from "./domain.ts";
import { type StudioFlowEdge, type StudioFlowNode, toFlowEdge, toFlowNode } from "./flow.ts";
import { NODE_PORTS, type NodePorts, type Port } from "./ports.ts";

type FlowNodeLike = { id: string; type?: string; data?: unknown };

const toStudio = (nodes: readonly StudioFlowNode[], edges: readonly StudioFlowEdge[]) => ({
  nodes: nodes.map(
    (n): StudioNode => ({
      ...n,
      type: (n.type ?? "custom") as NodeType,
      state: n.data.state,
      data: n.data.config,
    }),
  ),
  edges: edges.map(
    (e): StudioEdge => ({
      ...e,
      sourceHandle: e.sourceHandle ?? undefined,
      targetHandle: e.targetHandle ?? undefined,
      animated: e.data?.active,
    }),
  ),
});

const mapRes = (
  res: { nodes: StudioNode[]; edges: StudioEdge[] },
  byId: Map<string, StudioFlowNode>,
  mod?: StudioFlowNode,
) => ({
  nodes: res.nodes.map((n) => (mod && n.id === mod.id ? mod : (byId.get(n.id) ?? toFlowNode(n)))),
  edges: res.edges.map(toFlowEdge),
});

/** Extrai o contrato de subgrafo encapsulado quando o nó é um módulo composto. */
export function getSubgraphDefinition(node?: { data?: unknown }): SubgraphDefinition | null {
  const raw = (node?.data as { config?: { subgraph?: unknown } } | undefined)?.config?.subgraph;
  const parsed = raw ? SubgraphDefinitionSchema.safeParse(raw) : null;
  return parsed?.success ? parsed.data : null;
}

export const portsForSubgraph = (def: SubgraphDefinition): NodePorts => ({
  inputs: def.inputs.map((i): Port => ({ id: i.portId, label: i.label, type: i.type })),
  outputs: def.outputs.map((o): Port => ({ id: o.portId, label: o.label, type: o.type })),
});

/** Portas tipadas efetivas do nó no canvas (dinâmicas para subgrafos, padrão para os demais). */
export function portsForNode(node?: Pick<FlowNodeLike, "type" | "data">): NodePorts {
  const def = getSubgraphDefinition(node);
  if (def) return portsForSubgraph(def);
  const t = node?.type as NodeType | undefined;
  return t && Object.hasOwn(NODE_PORTS, t) ? NODE_PORTS[t] : { inputs: [], outputs: [] };
}

/** Valida ligação no canvas considerando portas tipadas de subgrafos encapsulados. */
export const refuseSubgraphConnection = (l: Link, nodes: readonly FlowNodeLike[], edges: Link[]) =>
  refuseConnection(l, { nodes, edges }, portsForNode);

/** Agrupa os nós selecionados do React Flow em um módulo de subgrafo encapsulado. */
export function groupCanvasSelection(
  nodes: readonly StudioFlowNode[],
  edges: readonly StudioFlowEdge[],
  options: { id?: string; name: string; description?: string },
) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const res = groupNodesIntoSubgraph({
    ...options,
    ...toStudio(nodes, edges),
    selectedIds: nodes.filter((n) => n.selected).map((n) => n.id),
    resolvePortType: (node, handle, dir) => {
      const ports = portsForNode(byId.get(node.id))[dir === "in" ? "inputs" : "outputs"];
      return (handle ? ports.find((p) => p.id === handle) : ports[0])?.type ?? "any";
    },
  });
  const moduleNode: StudioFlowNode = { ...toFlowNode(res.moduleNode), selected: true };
  return { ...res, moduleNode, ...mapRes(res, byId, moduleNode) };
}

/** Expande um módulo de subgrafo no canvas de volta para seus nós e ligações internas. */
export const expandCanvasSubgraph = (
  nodes: StudioFlowNode[],
  edges: StudioFlowEdge[],
  id: string,
) =>
  mapRes(
    expandSubgraph({ ...toStudio(nodes, edges), moduleNodeId: id }),
    new Map(nodes.map((n) => [n.id, n])),
  );
