import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSubgraphExecutor,
  GraphExecutionEngine,
  groupNodesIntoSubgraph,
  lintPipelineGraph,
  SubgraphRegistry,
} from '../src/index.ts';
import { createMcpDiscovery } from '../src/mcp/discovery.ts';
import { McpToolInvoker } from '../src/mcp/invoker.ts';
import { MockMcpTransport } from '../src/mcp/transport.ts';
import { deserializePipeline, serializePipeline } from '../src/serialization/graphSerializer.ts';
import { NodeStateMachine } from '../src/state/stateMachine.ts';
import { PipelineExecutionTraceSchema } from '../src/types/telemetry.ts';
import type { StudioEdge, StudioNode } from '../src/types/domain.ts';
import { validatePipeline } from '../src/validation/schemas.ts';

const mkNode = (id: string, type: StudioNode['type'], data: Record<string, unknown> = {}): StudioNode => ({
  id, type, position: { x: 0, y: 0 }, state: 'idle', data,
});

test('Integracao: valida, agrupa subgrafo, serializa e executa fluxo com MCP Discovery/Invoker', async () => {
  const nodes: StudioNode[] = [
    mkNode('p', 'prompt', { template: 'Explique {{tema}}', variables: ['tema'] }),
    mkNode('r', 'rag', { collectionName: 'docs-fies', topK: 3 }),
    mkNode('g', 'gateway', { model: 'openai/gpt-4o-mini' }),
    mkNode('e', 'eval', { metrics: ['relevance'], minPassScore: 0.8 }),
  ];
  const edges: StudioEdge[] = [
    { id: 'p-r', source: 'p', sourceHandle: 'prompt', target: 'r', targetHandle: 'query' },
    { id: 'p-g', source: 'p', sourceHandle: 'prompt', target: 'g', targetHandle: 'prompt' },
    { id: 'r-g', source: 'r', sourceHandle: 'context', target: 'g', targetHandle: 'context' },
    { id: 'g-e', source: 'g', sourceHandle: 'completion', target: 'e', targetHandle: 'response' },
  ];

  assert.equal(validatePipeline({ name: 'Integ', nodes, edges }).success, true);
  assert.deepEqual(lintPipelineGraph(nodes, edges).diagnostics, []);

  // Encapsula RAG + Gateway em módulo reutilizável e registra no catálogo.
  const grouped = groupNodesIntoSubgraph({ id: 'rag-gw', name: 'Módulo RAG+LLM', nodes, edges, selectedIds: ['r', 'g'] });
  assert.deepEqual(lintPipelineGraph(grouped.nodes, grouped.edges).diagnostics, []);
  const registry = new SubgraphRegistry();
  registry.register(grouped.definition);
  assert.equal(registry.instantiate('rag-gw').type, 'custom');

  // Round-trip completo de serialização preservando o módulo e as arestas.
  const restored = deserializePipeline(serializePipeline({ name: 'Integ', nodes: grouped.nodes, edges: grouped.edges }));
  const hydratedNodes: StudioNode[] = restored.nodes.map((n) => ({ ...n }));
  const hydratedEdges: StudioEdge[] = restored.edges.map((e) => ({ ...e }));

  // Host MCP mockado: descobre tool `retrieve_docs` e invoca durante a execução do subgrafo.
  const transport = new MockMcpTransport();
  transport.registerMethod('initialize', () => ({ protocolVersion: '2025-03-26' }));
  transport.registerMethod('notifications/initialized', () => null);
  transport.registerMethod('tools/list', () => ({
    tools: [{ name: 'retrieve_docs', description: 'Busca RAG', inputSchema: { type: 'object', required: ['query'], properties: { query: { type: 'string' } } } }],
  }));
  transport.registerMethod('tools/call', (p) => ({ docs: [`doc:${String((p?.arguments as { query: string })?.query)}`] }));
  const { client, catalog } = createMcpDiscovery(transport);
  await client.connect('mock://gw');
  await catalog.discover();
  const invoker = new McpToolInvoker(client);
  const ragTool = catalog.getTool('retrieve_docs');
  assert.ok(ragTool);

  const machine = new NodeStateMachine();
  const subExec = createSubgraphExecutor({
    byType: {
      rag: async ({ inputs }) => {
        const res = await invoker.invoke(ragTool, { query: String(inputs.query) });
        return { output: res.output, cacheMetrics: { hit: false, similarityScore: 0.91 } };
      },
      gateway: ({ inputs }) => ({
        output: `ok(${String(inputs.prompt)}|${JSON.stringify(inputs.context)})`,
        tokenMetrics: { promptTokens: 12, completionTokens: 8, totalTokens: 20 },
        costMetrics: { estimatedCostUsd: 0.001 },
      }),
    },
  });

  const result = await new GraphExecutionEngine(hydratedNodes, hydratedEdges, machine).execute(
    {
      byType: {
        prompt: ({ inputs }) => `Pergunta:${String(inputs.tema)}`,
        custom: subExec,
        eval: ({ inputs }) => ({ passed: String(inputs.response).includes('doc:Pergunta:FIES'), response: inputs.response }),
      },
    },
    { initialInputs: { tema: 'FIES' }, pipelineId: 'pipe-integ' },
  );

  assert.deepEqual(result.completedNodeIds, ['p', grouped.moduleNode.id, 'e']);
  assert.equal((result.outputs.e as { passed: boolean }).passed, true);
  assert.equal(result.trace.totalTokens, 20);
  assert.equal(PipelineExecutionTraceSchema.safeParse(result.trace).success, true);
  for (const id of result.completedNodeIds) assert.equal(machine.getState(id), 'success');
});

test('Integracao: falha em no propaga errorStack e pula dependentes com failFast=false', async () => {
  const nodes = [mkNode('a', 'prompt', { template: 'oi' }), mkNode('b', 'gateway', { model: 'm' }), mkNode('c', 'eval', { metrics: ['cost'] })];
  const edges: StudioEdge[] = [
    { id: 'e1', source: 'a', sourceHandle: 'prompt', target: 'b', targetHandle: 'prompt' },
    { id: 'e2', source: 'b', sourceHandle: 'completion', target: 'c', targetHandle: 'response' },
  ];
  const machine = new NodeStateMachine();
  const res = await new GraphExecutionEngine(nodes, edges, machine).execute(
    {
      byType: {
        prompt: () => 'ok',
        gateway: () => {
          throw new Error('Falha simulada no gateway');
        },
        eval: () => 'unreachable',
      },
    },
    { failFast: false },
  );

  assert.deepEqual(res.completedNodeIds, ['a']);
  assert.deepEqual(res.failedNodeIds, ['b']);
  assert.deepEqual(res.skippedNodeIds, ['c']);
  assert.equal(machine.getState('b'), 'error');
  assert.equal(machine.getState('c'), 'idle');
  assert.match(machine.getHistory('b').at(-1)?.errorStack ?? '', /pipelineIntegration\.test\.ts/);
});
