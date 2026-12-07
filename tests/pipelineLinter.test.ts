import test from 'node:test';
import assert from 'node:assert/strict';
import { lintPipelineGraph } from '../src/graph/pipelineLinter.ts';
import type { StudioEdge, StudioNode } from '../src/types/domain.ts';

const n = (id: string, type: StudioNode['type'], data: Record<string, unknown> = {}): StudioNode => ({ id, type, position: { x: 0, y: 0 }, state: 'idle', data });
const e = (id: string, source: string, sourceHandle: string | undefined, target: string, targetHandle: string | undefined): StudioEdge => ({
  id, source, target, ...(sourceHandle ? { sourceHandle } : {}), ...(targetHandle ? { targetHandle } : {}),
});

test('pipelineLinter: fluxo valido e completo passa sem erros ou avisos', () => {
  const nodes = [n('p', 'prompt', { template: 'Pergunta: {{q}}', variables: ['q'] }), n('r', 'rag', { collectionName: 'edu' }), n('g', 'gateway', { model: 'openai/gpt-4o-mini' }), n('e', 'eval', { metrics: ['relevance'] })];
  const edges = [e('e1', 'p', 'prompt', 'r', 'query'), e('e2', 'p', 'prompt', 'g', 'prompt'), e('e3', 'r', 'context', 'g', 'context'), e('e4', 'g', 'completion', 'e', 'response')];
  const res = lintPipelineGraph(nodes, edges);
  assert.deepEqual([res.valid, res.diagnostics.length, res.hasPortOrWiringIssues], [true, 0, false]);
});

test('pipelineLinter: detecta portas desconectadas e no isolado em tempo real', () => {
  const nodes = [n('p', 'prompt', { template: 'oi' }), n('c', 'cache'), n('g', 'gateway', { model: 'gpt-4o' }), n('x', 'custom')];
  const res = lintPipelineGraph(nodes, [e('e1', 'p', 'prompt', 'g', 'prompt')]);
  const codes = new Set(res.diagnostics.map((d) => `${d.code}:${d.nodeId}:${d.portId ?? ''}`));
  for (const key of ['DISCONNECTED_INPUT:c:query', 'DISCONNECTED_OUTPUT:c:response', 'DISCONNECTED_OUTPUT:g:completion', 'ISOLATED_NODE:x:']) {
    assert.ok(codes.has(key), `esperado ${key}`);
  }
  assert.equal(codes.has('DISCONNECTED_INPUT:g:context'), false);
  assert.equal(res.hasPortOrWiringIssues, true);
});

test('pipelineLinter: detecta ciclos, incompatibilidade, arestas soltas e configs ausentes/invalidas', () => {
  assert.equal(lintPipelineGraph([], []).diagnostics[0]?.code, 'EMPTY_PIPELINE');
  const nodes = [n('r', 'rag'), n('g', 'gateway', { model: 'gpt-4o', temperature: 9 }), n('e', 'eval')];
  const edges = [e('bad-type', 'r', 'context', 'g', 'prompt'), e('cycle', 'g', 'completion', 'r', 'query'), e('self', 'g', 'completion', 'g', 'prompt'), e('ghost', 'g', 'completion', 'missing', 'in')];
  const res = lintPipelineGraph(nodes, edges);
  const codes = new Set(res.diagnostics.map((d) => d.code));
  for (const expected of ['INCOMPATIBLE_PORTS', 'CYCLE', 'SELF_LOOP', 'DANGLING_EDGE', 'MISSING_CONFIG', 'INVALID_CONFIG'] as const) assert.ok(codes.has(expected), expected);
  assert.equal(res.valid, false);
});

test('pipelineLinter: valida portas dinamicas de subgrafo encapsulado', () => {
  const sub = n('sub', 'custom', {
    subgraph: {
      version: '1.0.0', id: 'sub', name: 'Mod', nodes: [n('r', 'rag', { collectionName: 'docs' })], edges: [],
      inputs: [{ portId: 'q', label: 'Consulta', type: 'text', targetNodeId: 'r', targetHandle: 'query' }],
      outputs: [{ portId: 'ctx', label: 'Contexto', type: 'documents', sourceNodeId: 'r', sourceHandle: 'context' }],
    },
  });
  const res = lintPipelineGraph([sub], []);
  assert.deepEqual(res.diagnostics.map((d) => `${d.code}:${d.portId}`).sort(), ['DISCONNECTED_INPUT:q', 'DISCONNECTED_OUTPUT:ctx']);
});
