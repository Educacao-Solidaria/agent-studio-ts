import type { NodeType, StudioEdge, StudioNode } from '../types/domain.ts';
import { CacheNodeConfigSchema, EvalNodeConfigSchema, GatewayNodeConfigSchema, PromptNodeConfigSchema, RagNodeConfigSchema } from '../validation/schemas.ts';
import { ExecutionGraph } from './executionGraph.ts';
import { SubgraphDefinitionSchema } from './subgraphs.ts';

export type LintPortType = 'text' | 'documents' | 'any';
export type LintSeverity = 'error' | 'warning';
export type LintCategory = 'disconnected-port' | 'invalid-wiring' | 'missing-config';
export type LintCode =
  | 'EMPTY_PIPELINE' | 'DUPLICATE_NODE_ID' | 'DANGLING_EDGE' | 'SELF_LOOP' | 'DUPLICATE_EDGE'
  | 'MISSING_PORT' | 'INCOMPATIBLE_PORTS' | 'CYCLE' | 'DISCONNECTED_INPUT' | 'DISCONNECTED_OUTPUT'
  | 'ISOLATED_NODE' | 'MISSING_CONFIG' | 'INVALID_CONFIG';

export interface LintPort { id: string; label: string; type: LintPortType; required?: boolean; }
export interface PipelineLintDiagnostic {
  code: LintCode; category: LintCategory; severity: LintSeverity; message: string;
  nodeId?: string; edgeId?: string; portId?: string; field?: string;
}
export interface PipelineLintOptions {
  portsOf?: (node: StudioNode) => { inputs: LintPort[]; outputs: LintPort[] };
  checkConfig?: boolean;
}
export interface PipelineLintResult {
  valid: boolean; diagnostics: PipelineLintDiagnostic[]; errorCount: number; warningCount: number; hasPortOrWiringIssues: boolean;
}

export const DEFAULT_NODE_PORTS: Record<NodeType, { inputs: LintPort[]; outputs: LintPort[] }> = {
  prompt: { inputs: [], outputs: [{ id: 'prompt', label: 'Prompt', type: 'text', required: true }] },
  cache: { inputs: [{ id: 'query', label: 'Consulta', type: 'text', required: true }], outputs: [{ id: 'response', label: 'Resposta', type: 'text', required: true }] },
  rag: { inputs: [{ id: 'query', label: 'Consulta', type: 'text', required: true }], outputs: [{ id: 'context', label: 'Contexto', type: 'documents', required: true }] },
  gateway: { inputs: [{ id: 'prompt', label: 'Prompt', type: 'text', required: true }, { id: 'context', label: 'Contexto', type: 'documents', required: false }], outputs: [{ id: 'completion', label: 'Resposta do modelo', type: 'text', required: true }] },
  eval: { inputs: [{ id: 'response', label: 'Resposta', type: 'text', required: true }], outputs: [] },
  custom: { inputs: [{ id: 'in', label: 'Entrada', type: 'any', required: false }], outputs: [{ id: 'out', label: 'Saída', type: 'any', required: false }] },
};

const CONFIG_SCHEMAS = { gateway: GatewayNodeConfigSchema, cache: CacheNodeConfigSchema, rag: RagNodeConfigSchema, prompt: PromptNodeConfigSchema, eval: EvalNodeConfigSchema } as const;

function resolveNodePorts(node: StudioNode): { inputs: LintPort[]; outputs: LintPort[] } {
  if (node.type === 'custom' && node.data && Object.hasOwn(node.data, 'subgraph')) {
    const sub = SubgraphDefinitionSchema.safeParse(node.data.subgraph);
    if (sub.success) return {
      inputs: sub.data.inputs.map((i) => ({ id: i.portId, label: i.label, type: i.type, required: true })),
      outputs: sub.data.outputs.map((o) => ({ id: o.portId, label: o.label, type: o.type, required: true })),
    };
  }
  return Object.hasOwn(DEFAULT_NODE_PORTS, node.type) ? DEFAULT_NODE_PORTS[node.type] : { inputs: [], outputs: [] };
}

const findPort = (ports: readonly LintPort[], id?: string) => (id ? ports.find((p) => p.id === id) : ports[0]);

/** Analisa portas desconectadas, fiação inválida (ciclos, tipos, alvos) e configs obrigatórias do fluxo. */
export function lintPipelineGraph(nodes: readonly StudioNode[], edges: readonly StudioEdge[], options: PipelineLintOptions = {}): PipelineLintResult {
  const diagnostics: PipelineLintDiagnostic[] = [];
  if (nodes.length === 0) {
    diagnostics.push({ code: 'EMPTY_PIPELINE', category: 'invalid-wiring', severity: 'error', message: 'O pipeline não possui nenhum nó.' });
    return { valid: false, diagnostics, errorCount: 1, warningCount: 0, hasPortOrWiringIssues: true };
  }

  const [nodeMap, portsMap] = [new Map<string, StudioNode>(), new Map<string, { inputs: LintPort[]; outputs: LintPort[] }>()];
  const [inConn, outConn] = [new Map<string, Set<string>>(), new Map<string, Set<string>>()];
  for (const node of nodes) {
    if (nodeMap.has(node.id)) { diagnostics.push({ code: 'DUPLICATE_NODE_ID', category: 'invalid-wiring', severity: 'error', nodeId: node.id, message: `ID de nó duplicado: '${node.id}'.` }); continue; }
    nodeMap.set(node.id, node);
    portsMap.set(node.id, options.portsOf ? options.portsOf(node) : resolveNodePorts(node));
    inConn.set(node.id, new Set());
    outConn.set(node.id, new Set());
  }

  const [seenEdges, validEdges] = [new Set<string>(), [] as StudioEdge[]];
  for (const edge of edges) {
    if (!nodeMap.has(edge.source) || !nodeMap.has(edge.target)) { diagnostics.push({ code: 'DANGLING_EDGE', category: 'invalid-wiring', severity: 'error', edgeId: edge.id, message: `Conexão '${edge.id}' aponta para nó inexistente.` }); continue; }
    if (edge.source === edge.target) { diagnostics.push({ code: 'SELF_LOOP', category: 'invalid-wiring', severity: 'error', edgeId: edge.id, nodeId: edge.source, message: `Nó '${edge.source}' está conectado a ele mesmo.` }); continue; }
    const edgeKey = `${edge.source}\0${edge.sourceHandle ?? ''}\0${edge.target}\0${edge.targetHandle ?? ''}`;
    if (seenEdges.has(edgeKey)) diagnostics.push({ code: 'DUPLICATE_EDGE', category: 'invalid-wiring', severity: 'warning', edgeId: edge.id, message: `Conexão duplicada de '${edge.source}' para '${edge.target}'.` });
    seenEdges.add(edgeKey);
    validEdges.push(edge);
    const [from, to] = [findPort(portsMap.get(edge.source)!.outputs, edge.sourceHandle), findPort(portsMap.get(edge.target)!.inputs, edge.targetHandle)];
    if (!from || !to) {
      const badNode = !from ? edge.source : edge.target;
      diagnostics.push({ code: 'MISSING_PORT', category: 'invalid-wiring', severity: 'error', edgeId: edge.id, nodeId: badNode, portId: !from ? edge.sourceHandle : edge.targetHandle, message: `Conexão '${edge.id}' referencia porta inexistente em '${badNode}'.` });
      continue;
    }
    if (from.type !== to.type && from.type !== 'any' && to.type !== 'any') {
      diagnostics.push({ code: 'INCOMPATIBLE_PORTS', category: 'invalid-wiring', severity: 'error', edgeId: edge.id, nodeId: edge.target, message: `Porta '${from.label}' (${from.type}) incompatível com '${to.label}' (${to.type}) em '${edge.target}'.` });
    }
    outConn.get(edge.source)!.add(from.id);
    inConn.get(edge.target)!.add(to.id);
  }
  if (new ExecutionGraph([...nodeMap.values()], validEdges).detectCycle()) {
    diagnostics.push({ code: 'CYCLE', category: 'invalid-wiring', severity: 'error', message: 'O fluxo contém ciclos direcionados (deve ser um DAG).' });
  }

  for (const [id, node] of nodeMap) {
    const [ports, ins, outs] = [portsMap.get(id)!, inConn.get(id)!, outConn.get(id)!];
    if (node.type === 'custom' && !Object.hasOwn(node.data ?? {}, 'subgraph') && ins.size === 0 && outs.size === 0) {
      diagnostics.push({ code: 'ISOLATED_NODE', category: 'disconnected-port', severity: 'warning', nodeId: id, message: `Nó '${id}' está isolado sem conexões de entrada ou saída.` });
    }
    for (const p of ports.inputs) if (p.required && !ins.has(p.id)) diagnostics.push({ code: 'DISCONNECTED_INPUT', category: 'disconnected-port', severity: 'warning', nodeId: id, portId: p.id, message: `Nó '${id}': entrada '${p.label}' desconectada.` });
    for (const p of ports.outputs) if (p.required && !outs.has(p.id)) diagnostics.push({ code: 'DISCONNECTED_OUTPUT', category: 'disconnected-port', severity: 'warning', nodeId: id, portId: p.id, message: `Nó '${id}': saída '${p.label}' desconectada.` });
    if (options.checkConfig !== false) {
      const schema = Object.hasOwn(CONFIG_SCHEMAS, node.type) ? CONFIG_SCHEMAS[node.type as keyof typeof CONFIG_SCHEMAS] : null;
      const res = schema?.safeParse(node.data ?? {});
      if (res && !res.success) {
        for (const issue of res.error.issues) {
          const field = String(issue.path[0] ?? '');
          const raw = field ? (node.data as Record<string, unknown> | undefined)?.[field] : undefined;
          const missing = raw === undefined || (typeof raw === 'string' && raw.trim() === '') || (Array.isArray(raw) && raw.length === 0);
          diagnostics.push({ code: missing ? 'MISSING_CONFIG' : 'INVALID_CONFIG', category: 'missing-config', severity: missing ? 'warning' : 'error', nodeId: id, field: field || undefined, message: `Nó '${id}' (${field || 'config'}): ${issue.message}.` });
        }
      } else if (node.type === 'custom' && node.data && Object.hasOwn(node.data, 'subgraph') && !SubgraphDefinitionSchema.safeParse(node.data.subgraph).success) {
        diagnostics.push({ code: 'INVALID_CONFIG', category: 'missing-config', severity: 'error', nodeId: id, field: 'subgraph', message: `Nó '${id}': definição de subgrafo inválida.` });
      }
    }
  }

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  return { valid: errorCount === 0, diagnostics, errorCount, warningCount: diagnostics.length - errorCount, hasPortOrWiringIssues: diagnostics.some((d) => d.category !== 'missing-config') };
}
