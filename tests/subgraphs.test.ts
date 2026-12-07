import test from 'node:test';
import assert from 'node:assert/strict';
import { GraphExecutionEngine } from '../src/graph/executionEngine.ts';
import { createSubgraphExecutor, deserializeSubgraph, expandSubgraph, groupNodesIntoSubgraph, serializeSubgraph, SubgraphError, SubgraphRegistry, validateSubgraph } from '../src/graph/subgraphs.ts';
import { deserializePipeline, serializePipeline } from '../src/serialization/graphSerializer.ts';
import type { StudioEdge, StudioNode } from '../src/types/domain.ts';

const n = (id: string, type: StudioNode['type'], x: number): StudioNode => ({ id, type, position: { x, y: 0 }, state: 'idle', data: {} });
const e = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge => ({ id, source, sourceHandle, target, targetHandle });
const NODES = [n('p', 'prompt', 0), n('r', 'rag', 200), n('g', 'gateway', 400), n('e', 'eval', 600)];
const EDGES = [e('e1', 'p', 'prompt', 'r', 'query'), e('e2', 'r', 'context', 'g', 'context'), e('e3', 'g', 'completion', 'e', 'response')];

test('subgraphs: erros, portas reutilizadas, serializacao e expansao', () => {
  for (const [args, code] of [
    [{ name: 'X', nodes: NODES, edges: EDGES, selectedIds: [] }, 'EMPTY_SELECTION'],
    [{ name: 'X', nodes: NODES, edges: EDGES, selectedIds: ['nope'] }, 'NOT_FOUND'],
    [{ id: 'p', name: 'X', nodes: NODES, edges: EDGES, selectedIds: ['r', 'g'] }, 'DUPLICATE_ID'],
    [{ name: 'X', nodes: NODES, edges: EDGES, selectedIds: ['p', 'g'] }, 'WOULD_CYCLE'],
  ] as const) assert.throws(() => groupNodesIntoSubgraph(args), (err: SubgraphError) => err.code === code);
  assert.throws(() => validateSubgraph({ id: 's', name: 's', nodes: [NODES[1]!], inputs: [{ portId: 'in', label: 'in', targetNodeId: 'missing' }] }), (err: SubgraphError) => err.code === 'INVALID_SUBGRAPH');
  assert.throws(() => deserializeSubgraph('{bad'), (err: SubgraphError) => err.code === 'INVALID_SUBGRAPH');

  const grouped = groupNodesIntoSubgraph({ id: 'rag-gw', name: 'RAG + Gateway', nodes: NODES, edges: [...EDGES, e('e4', 'g', 'completion', 'e', 'alt')], selectedIds: ['r', 'g'], resolvePortType: (_n, h) => (h === 'context' ? 'documents' : 'text') });
  assert.equal(grouped.definition.inputs[0]?.type, 'text');
  assert.equal(grouped.definition.outputs.length, 1);
  assert.equal(grouped.nodes.map((x) => x.id).sort().join(','), 'e,p,rag-gw');
  assert.equal(deserializeSubgraph(serializeSubgraph(grouped.definition)).nodes.length, 2);
  assert.equal(deserializePipeline(serializePipeline({ name: 'p', nodes: grouped.nodes, edges: grouped.edges })).nodes.find((x) => x.id === 'rag-gw')?.type, 'custom');

  const expanded = expandSubgraph({ nodes: grouped.nodes, edges: grouped.edges, moduleNodeId: 'rag-gw' });
  assert.deepEqual([expanded.nodes.length, expanded.edges.length], [4, 4]);
  assert.deepEqual(expanded.nodes.find((x) => x.id === 'r')?.position, { x: 200, y: 0 });
  const bareMod: StudioNode = { id: 'm', type: 'custom', position: { x: 0, y: 0 }, state: 'idle', data: { subgraph: { id: 'm', name: 'M', nodes: [n('k', 'prompt', 0)] } } };
  assert.equal(expandSubgraph({ nodes: [NODES[0]!, bareMod], edges: [e('x', 'p', 'prompt', 'm', 'missing')], moduleNodeId: 'm' }).edges.length, 0);
});

test('SubgraphRegistry e createSubgraphExecutor: handles, multi-saida, aninhamento e metricas', async () => {
  const reg = new SubgraphRegistry();
  const def = reg.register({
    version: '1.0.0', id: 'dual', name: 'Dual', nodes: [n('c', 'cache', 0), n('r', 'rag', 100)], edges: [],
    inputs: [{ portId: 'in_c', label: 'c', type: 'text', targetNodeId: 'c', targetHandle: 'query', required: true }, { portId: 'in_r', label: 'r', type: 'text', targetNodeId: 'r', targetHandle: 'query', required: true }],
    outputs: [{ portId: 'out_c', label: 'c', type: 'text', sourceNodeId: 'c' }, { portId: 'out_r', label: 'r', type: 'documents', sourceNodeId: 'r' }],
  });
  const outer = reg.register({ version: '1.0.0', id: 'outer', name: 'Outer', nodes: [reg.instantiate(def.id, { nodeId: 'nested' })], edges: [], inputs: def.inputs.map((i) => ({ ...i, targetNodeId: 'nested', targetHandle: i.portId })), outputs: def.outputs.map((o) => ({ ...o, sourceNodeId: 'nested', sourceHandle: o.portId })) });
  const parentNodes = [NODES[0]!, n('p2', 'prompt', 0), reg.instantiate(outer.id, { nodeId: 'mod-1' }), NODES[2]!];
  const parentEdges: StudioEdge[] = [{ id: 'pe1', source: 'p', target: 'mod-1', targetHandle: 'in_c' }, { id: 'pe2', source: 'p2', target: 'mod-1', targetHandle: 'in_r' }, { id: 'pe3', source: 'mod-1', sourceHandle: 'out_c', target: 'g', targetHandle: 'prompt' }, { id: 'pe4', source: 'mod-1', sourceHandle: 'out_r', target: 'g', targetHandle: 'context' }];
  const exec = createSubgraphExecutor({ byType: { cache: (ctx) => ({ output: `c:${String(ctx.inputs.query)}`, tokenMetrics: { promptTokens: 2, completionTokens: 3, totalTokens: 5 } }), rag: (ctx) => ({ output: `r:${String(ctx.inputs.query)}`, tokenMetrics: { promptTokens: 4, completionTokens: 6, totalTokens: 10 }, costMetrics: { estimatedCostUsd: 0.02 } }) } });
  const res = await new GraphExecutionEngine(parentNodes, parentEdges).execute({ byId: { p: () => 'alfa', p2: () => 'beta' }, byType: { custom: exec, gateway: (ctx) => `${String(ctx.inputs.prompt)}|${String(ctx.inputs.context)}` } });
  assert.deepEqual([res.outputs.g, res.trace.totalTokens, res.trace.totalEstimatedCostUsd], ['c:alfa|r:beta', 15, 0.02]);
});
