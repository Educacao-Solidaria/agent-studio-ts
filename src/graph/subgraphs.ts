import { z } from 'zod';
import type { StudioEdge, StudioNode } from '../types/domain.ts';
import { GraphEngineError, GraphExecutionEngine, type GraphExecutors, type NodeExecutionResult, type NodeExecutor } from './executionEngine.ts';
import { ExecutionGraph } from './executionGraph.ts';

export const SubgraphPortTypeSchema = z.enum(['text', 'documents', 'any']);
export type SubgraphPortType = z.infer<typeof SubgraphPortTypeSchema>;
const s = z.string().min(1);
export const SubgraphInputMappingSchema = z.object({ portId: s, label: s, type: SubgraphPortTypeSchema.default('any'), targetNodeId: s, targetHandle: z.string().optional(), required: z.boolean().default(false), defaultValue: z.unknown().optional() });
export const SubgraphOutputMappingSchema = z.object({ portId: s, label: s, type: SubgraphPortTypeSchema.default('any'), sourceNodeId: s, sourceHandle: z.string().optional() });
export const SubgraphDefinitionSchema = z.object({
  version: z.literal('1.0.0').default('1.0.0'), id: s, name: z.string().trim().min(1), description: z.string().optional(),
  nodes: z.array(z.object({ id: s, type: z.enum(['gateway', 'cache', 'rag', 'prompt', 'eval', 'custom']), position: z.object({ x: z.number(), y: z.number() }), state: z.enum(['idle', 'queued', 'running', 'success', 'error']).default('idle'), data: z.record(z.string(), z.unknown()).default({}), error: z.string().optional(), lastExecutionDurationMs: z.number().nonnegative().optional() })).min(1),
  edges: z.array(z.object({ id: s, source: s, sourceHandle: z.string().optional(), target: s, targetHandle: z.string().optional(), animated: z.boolean().optional() })).default([]),
  inputs: z.array(SubgraphInputMappingSchema).default([]), outputs: z.array(SubgraphOutputMappingSchema).default([]), metadata: z.record(z.string(), z.unknown()).optional(),
});
export type SubgraphInputMapping = z.infer<typeof SubgraphInputMappingSchema>;
export type SubgraphOutputMapping = z.infer<typeof SubgraphOutputMappingSchema>;
export type SubgraphDefinition = z.infer<typeof SubgraphDefinitionSchema>;
export type SubgraphErrorCode = 'INVALID_SUBGRAPH' | 'EMPTY_SELECTION' | 'WOULD_CYCLE' | 'NOT_FOUND' | 'DUPLICATE_ID';

export class SubgraphError extends Error {
  public readonly code: SubgraphErrorCode;
  constructor(code: SubgraphErrorCode, message: string) { super(message); this.name = 'SubgraphError'; this.code = code; }
}

/** Valida schema Zod, integridade das portas e aciclicidade DAG do subgrafo. */
export function validateSubgraph(input: unknown): SubgraphDefinition {
  const parsed = SubgraphDefinitionSchema.safeParse(input);
  if (!parsed.success) throw new SubgraphError('INVALID_SUBGRAPH', parsed.error.issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`).join('; '));
  const def = parsed.data;
  const nodeIds = new Set(def.nodes.map((n) => n.id));
  if (nodeIds.size !== def.nodes.length) throw new SubgraphError('INVALID_SUBGRAPH', 'Subgrafo contém nós duplicados.');
  const dag = new ExecutionGraph(def.nodes as StudioNode[], def.edges as StudioEdge[]).validate();
  if (!dag.valid) throw new SubgraphError('INVALID_SUBGRAPH', dag.errors.join('; '));
  for (const [kind, ports] of [['entrada', def.inputs.map((p) => [p.portId, p.targetNodeId] as const)], ['saída', def.outputs.map((p) => [p.portId, p.sourceNodeId] as const)]] as const) {
    const seen = new Set<string>();
    for (const [portId, target] of ports) {
      if (!nodeIds.has(target)) throw new SubgraphError('INVALID_SUBGRAPH', `Porta de ${kind} '${portId}' aponta para nó inexistente '${target}'.`);
      if (seen.has(portId)) throw new SubgraphError('INVALID_SUBGRAPH', `Porta de ${kind} duplicada: '${portId}'.`);
      seen.add(portId);
    }
  }
  return def;
}

function assertConvexSelection(selected: ReadonlySet<string>, edges: readonly StudioEdge[]): void {
  const [adj, stack, visited] = [new Map<string, string[]>(), [] as string[], new Set<string>()];
  for (const e of edges) { if (selected.has(e.source) && !selected.has(e.target)) stack.push(e.target); else if (!selected.has(e.source)) adj.set(e.source, [...(adj.get(e.source) ?? []), e.target]); }
  for (let cur = stack.pop(); cur !== undefined; cur = stack.pop()) {
    if (selected.has(cur)) throw new SubgraphError('WOULD_CYCLE', 'O agrupamento criaria ciclo com nós externos ao subgrafo.');
    if (!visited.has(cur)) { visited.add(cur); stack.push(...(adj.get(cur) ?? [])); }
  }
}

const uniqueId = (base: string, used: Set<string>) => { let id = base; for (let i = 2; used.has(id); i++) id = `${base}-${i}`; used.add(id); return id; };
const centroid = (nodes: readonly { position: { x: number; y: number } }[]) => ({ x: Math.round(nodes.reduce((sum, n) => sum + n.position.x, 0) / nodes.length), y: Math.round(nodes.reduce((sum, n) => sum + n.position.y, 0) / nodes.length) });

/** Agrupa um subconjunto convexo de nós em um módulo reutilizável (`type: 'custom'`). */
export function groupNodesIntoSubgraph(params: {
  id?: string; name: string; description?: string; nodes: readonly StudioNode[]; edges: readonly StudioEdge[]; selectedIds: readonly string[];
  resolvePortType?: (node: StudioNode, handle: string | undefined, dir: 'in' | 'out') => SubgraphPortType;
}): { moduleNode: StudioNode; definition: SubgraphDefinition; nodes: StudioNode[]; edges: StudioEdge[] } {
  const selected = new Set(params.selectedIds);
  if (selected.size === 0) throw new SubgraphError('EMPTY_SELECTION', 'Selecione ao menos um nó para agrupar.');
  const taken = new Set(params.nodes.map((n) => n.id));
  for (const id of selected) if (!taken.has(id)) throw new SubgraphError('NOT_FOUND', `Nó selecionado inexistente: '${id}'.`);
  const customId = params.id?.trim();
  if (customId && taken.has(customId) && !selected.has(customId)) throw new SubgraphError('DUPLICATE_ID', `Já existe um nó com id '${customId}' fora da seleção.`);
  assertConvexSelection(selected, params.edges);
  const [byId, moduleId] = [new Map(params.nodes.map((n) => [n.id, n])), customId || uniqueId('subgraph', taken)];
  const innerNodes = params.nodes.filter((n) => selected.has(n.id)).map((n) => ({ ...n, state: 'idle' as const, data: { ...n.data } }));
  const [internalEdges, rewiredEdges, inputs, outputs] = [[] as StudioEdge[], [] as StudioEdge[], [] as SubgraphInputMapping[], [] as SubgraphOutputMapping[]];
  const [inPorts, outPorts, inMap, outMap] = [new Set<string>(), new Set<string>(), new Map<string, string>(), new Map<string, string>()];
  const portType = params.resolvePortType ?? (() => 'any' as const);
  const ensurePort = <T>(map: Map<string, string>, used: Set<string>, list: T[], nodeId: string, handle: string | undefined, suffix: string, build: (portId: string, label: string) => T) => {
    const key = `${nodeId}\0${handle ?? ''}`;
    const portId = map.get(key) ?? uniqueId(handle || `${nodeId}_${suffix}`, used);
    if (!map.has(key)) { map.set(key, portId); list.push(build(portId, `${nodeId}${handle ? `.${handle}` : ''}`)); }
    return portId;
  };
  for (const e of params.edges) {
    const [srcIn, tgtIn] = [selected.has(e.source), selected.has(e.target)];
    if (srcIn && tgtIn) internalEdges.push({ ...e });
    else if (!srcIn && tgtIn) rewiredEdges.push({ ...e, target: moduleId, targetHandle: ensurePort(inMap, inPorts, inputs, e.target, e.targetHandle, 'in', (portId, label) => ({ portId, label, type: portType(byId.get(e.target)!, e.targetHandle, 'in'), targetNodeId: e.target, targetHandle: e.targetHandle, required: false })) });
    else if (srcIn && !tgtIn) rewiredEdges.push({ ...e, source: moduleId, sourceHandle: ensurePort(outMap, outPorts, outputs, e.source, e.sourceHandle, 'out', (portId, label) => ({ portId, label, type: portType(byId.get(e.source)!, e.sourceHandle, 'out'), sourceNodeId: e.source, sourceHandle: e.sourceHandle })) });
    else rewiredEdges.push({ ...e });
  }
  const definition = validateSubgraph({ version: '1.0.0', id: moduleId, name: params.name, description: params.description, nodes: innerNodes, edges: internalEdges, inputs, outputs });
  const moduleNode: StudioNode = { id: moduleId, type: 'custom', position: centroid(innerNodes), state: 'idle', data: { label: params.name, subgraph: definition } };
  return { moduleNode, definition, nodes: [...params.nodes.filter((n) => !selected.has(n.id)), moduleNode], edges: rewiredEdges };
}

/** Expande um nó de subgrafo de volta para seus nós internos e religa as arestas externas. */
export function expandSubgraph(params: { nodes: readonly StudioNode[]; edges: readonly StudioEdge[]; moduleNodeId: string }): { nodes: StudioNode[]; edges: StudioEdge[] } {
  const mod = params.nodes.find((n) => n.id === params.moduleNodeId);
  if (!mod) throw new SubgraphError('NOT_FOUND', `Subgrafo '${params.moduleNodeId}' não encontrado.`);
  const def = validateSubgraph((mod.data as Record<string, unknown>).subgraph);
  const [taken, idMap, origin] = [new Set(params.nodes.filter((n) => n.id !== mod.id).map((n) => n.id)), new Map<string, string>(), centroid(def.nodes)];
  const expandedNodes = def.nodes.map((n): StudioNode => { const id = uniqueId(n.id, taken); idMap.set(n.id, id); return { ...n, id, position: { x: mod.position.x + (n.position.x - origin.x), y: mod.position.y + (n.position.y - origin.y) }, data: { ...n.data } }; });
  const [inMap, outMap] = [new Map(def.inputs.map((i) => [i.portId, i])), new Map(def.outputs.map((o) => [o.portId, o]))];
  const rewired = params.edges.flatMap((e): StudioEdge[] => {
    const next: StudioEdge = { ...e };
    if (next.target === mod.id) { const m = (next.targetHandle ? inMap.get(next.targetHandle) : undefined) ?? def.inputs[0]; if (!m) return []; next.target = idMap.get(m.targetNodeId) ?? m.targetNodeId; if (m.targetHandle) next.targetHandle = m.targetHandle; else delete next.targetHandle; }
    if (next.source === mod.id) { const m = (next.sourceHandle ? outMap.get(next.sourceHandle) : undefined) ?? def.outputs[0]; if (!m) return []; next.source = idMap.get(m.sourceNodeId) ?? m.sourceNodeId; if (m.sourceHandle) next.sourceHandle = m.sourceHandle; else delete next.sourceHandle; }
    return [next];
  });
  const takenEdges = new Set(rewired.map((e) => e.id));
  const expandedEdges = def.edges.map((e): StudioEdge => ({ ...e, id: takenEdges.has(e.id) ? uniqueId(`${mod.id}-${e.id}`, takenEdges) : (takenEdges.add(e.id), e.id), source: idMap.get(e.source) ?? e.source, target: idMap.get(e.target) ?? e.target }));
  return { nodes: [...params.nodes.filter((n) => n.id !== mod.id), ...expandedNodes], edges: [...rewired, ...expandedEdges] };
}

export const serializeSubgraph = (def: SubgraphDefinition) => JSON.stringify(validateSubgraph(def), null, 2);
export const deserializeSubgraph = (json: string): SubgraphDefinition => { try { return validateSubgraph(JSON.parse(json)); } catch (err) { throw err instanceof SubgraphError ? err : new SubgraphError('INVALID_SUBGRAPH', 'JSON de subgrafo inválido.'); } };

/** Catálogo reutilizável de subgrafos validados para instanciação em múltiplos pipelines. */
export class SubgraphRegistry {
  private readonly defs = new Map<string, SubgraphDefinition>();
  public register = (def: SubgraphDefinition) => { const valid = validateSubgraph(def); this.defs.set(valid.id, valid); return valid; };
  public get = (id: string) => this.defs.get(id);
  public list = () => [...this.defs.values()];
  public instantiate(id: string, opts: { nodeId?: string; position?: { x: number; y: number } } = {}): StudioNode {
    const def = this.defs.get(id);
    if (!def) throw new SubgraphError('NOT_FOUND', `Subgrafo '${id}' não registrado.`);
    return { id: opts.nodeId ?? `${id}-inst`, type: 'custom', position: opts.position ?? { x: 0, y: 0 }, state: 'idle', data: { label: def.name, subgraph: validateSubgraph(structuredClone(def)) } };
  }
}

const PORT_TAG = Symbol.for('agent-studio.portOutputs');
const readPortVal = (val: unknown, handle?: string) => (val !== null && typeof val === 'object' && Reflect.get(val, PORT_TAG) === true && handle && Object.hasOwn(val, handle) ? (val as Record<string, unknown>)[handle] : val);

/** Integração com `GraphExecutionEngine`: executa um nó de subgrafo como DAG encapsulado. */
export function createSubgraphExecutor(innerExecutors: GraphExecutors): NodeExecutor {
  const selfExec: NodeExecutor = async (ctx): Promise<NodeExecutionResult> => {
    const def = validateSubgraph((ctx.node.data as Record<string, unknown>).subgraph);
    const skip = new Set([...def.inputs.map((i) => i.portId), ...Object.keys(ctx.upstreamOutputs)]);
    const baseInputs = Object.fromEntries(Object.entries(ctx.inputs).filter(([k]) => !skip.has(k)));
    const internalTargets = new Set(def.edges.filter((e) => e.targetHandle).map((e) => `${e.target}\0${e.targetHandle}`));
    const nodeBindings = new Map<string, Record<string, unknown>>();
    for (const inp of def.inputs) {
      const val = Object.hasOwn(ctx.inputs, inp.portId) ? ctx.inputs[inp.portId] : def.inputs.length === 1 ? (ctx.inputs.in ?? Object.values(ctx.upstreamOutputs)[0] ?? inp.defaultValue) : inp.defaultValue;
      if (val === undefined && inp.required) throw new SubgraphError('INVALID_SUBGRAPH', `Entrada obrigatória '${inp.portId}' ausente.`);
      if (val !== undefined) nodeBindings.set(inp.targetNodeId, { ...nodeBindings.get(inp.targetNodeId), [inp.targetNodeId]: val, ...(inp.targetHandle ? { [inp.targetHandle]: val } : {}) });
    }
    const scopedExec: NodeExecutor = async (innerCtx) => {
      const bindings = nodeBindings.get(innerCtx.node.id);
      const inputs: Record<string, unknown> = { ...innerCtx.inputs };
      if (bindings) for (const [k, v] of Object.entries(bindings)) if (!internalTargets.has(`${innerCtx.node.id}\0${k}`)) inputs[k] = v;
      const isNested = innerCtx.node.type === 'custom' && (innerCtx.node.data as Record<string, unknown>)?.subgraph !== undefined;
      const fn = typeof innerExecutors === 'function' ? innerExecutors : innerExecutors.byId?.[innerCtx.node.id] ?? innerExecutors.byType?.[innerCtx.node.type] ?? (isNested ? selfExec : innerExecutors.fallback);
      if (!fn) throw new GraphEngineError('MISSING_EXECUTOR', `Nenhum executor para o nó "${innerCtx.node.id}" (tipo "${innerCtx.node.type}")`, { nodeId: innerCtx.node.id });
      return fn(bindings ? { ...innerCtx, inputs } : innerCtx);
    };
    const result = await new GraphExecutionEngine(def.nodes as StudioNode[], def.edges as StudioEdge[]).execute(scopedExec, { pipelineId: def.id, initialInputs: baseInputs, signal: ctx.signal });
    const output = def.outputs.length === 1 ? readPortVal(result.outputs[def.outputs[0]!.sourceNodeId], def.outputs[0]!.sourceHandle) : def.outputs.length > 1 ? Object.defineProperty(Object.fromEntries(def.outputs.map((o) => [o.portId, readPortVal(result.outputs[o.sourceNodeId], o.sourceHandle)])), PORT_TAG, { value: true }) : result.outputs;
    const [pt, ct, tt] = result.trace.spans.reduce<[number, number, number]>(([p, c, t], sp) => sp.tokenMetrics ? [p + sp.tokenMetrics.promptTokens, c + sp.tokenMetrics.completionTokens, t + sp.tokenMetrics.totalTokens] : [p, c, t], [0, 0, 0]);
    return { output, ...(tt > 0 ? { tokenMetrics: { promptTokens: pt, completionTokens: ct, totalTokens: tt } } : {}), ...(result.trace.totalEstimatedCostUsd > 0 ? { costMetrics: { estimatedCostUsd: result.trace.totalEstimatedCostUsd } } : {}) };
  };
  return selfExec;
}
