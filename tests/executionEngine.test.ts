import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExecutionPlan, GraphEngineError, GraphExecutionEngine } from '../src/graph/executionEngine.ts';
import { NodeStateMachine } from '../src/state/stateMachine.ts';
import type { StudioEdge, StudioNode } from '../src/types/domain.ts';

const node = (id: string, type: StudioNode['type'] = 'custom'): StudioNode => ({ id, type, position: { x: 0, y: 0 }, state: 'idle', data: {} });
const edge = (source: string, target: string, targetHandle?: string): StudioEdge => ({
  id: `${source}-${target}-${targetHandle ?? 'd'}`,
  source,
  target,
  ...(targetHandle ? { targetHandle } : {}),
});
const diamond = () => ({
  nodes: [node('prompt', 'prompt'), node('cache', 'cache'), node('rag', 'rag'), node('gw', 'gateway')],
  edges: [edge('prompt', 'cache', 'query'), edge('prompt', 'rag', 'query'), edge('cache', 'gw', 'prompt'), edge('rag', 'gw', 'context')],
});

test('buildExecutionPlan: agrupa waves e rejeita ciclos, arestas soltas e ids duplicados', () => {
  const { nodes, edges } = diamond();
  const plan = buildExecutionPlan(nodes, edges);
  assert.deepEqual(plan.waves, [['prompt'], ['cache', 'rag'], ['gw']]);
  assert.deepEqual(plan.dependencies.gw.sort(), ['cache', 'rag']);

  for (const [n, e] of [
    [[node('a'), node('b')], [edge('a', 'b'), edge('b', 'a')]],
    [[node('a')], [edge('a', 'missing')]],
    [[node('a'), node('a')], []],
  ] as Array<[StudioNode[], StudioEdge[]]>) {
    assert.throws(() => buildExecutionPlan(n, e), (err: unknown) => err instanceof GraphEngineError && err.code === 'INVALID_GRAPH');
  }
});

test('GraphExecutionEngine: garante precedencia, propaga saidas e agrega spans de telemetria', async () => {
  const { nodes, edges } = diamond();
  const events: string[] = [];
  const machine = new NodeStateMachine();
  const res = await new GraphExecutionEngine(nodes, edges, machine).execute(
    {
      byType: {
        prompt: async ({ inputs }) => {
          events.push('s:prompt');
          await new Promise((r) => setTimeout(r, 15));
          events.push('e:prompt');
          return `q:${String(inputs.question)}`;
        },
        cache: async ({ inputs }) => {
          events.push('s:cache');
          await new Promise((r) => setTimeout(r, 25));
          events.push('e:cache');
          return `miss(${String(inputs.query)})`;
        },
        rag: async ({ inputs }) => {
          events.push('s:rag');
          await new Promise((r) => setTimeout(r, 5));
          events.push('e:rag');
          return `docs(${String(inputs.query)})`;
        },
        gateway: ({ inputs, upstreamOutputs }) => {
          events.push('s:gw');
          return {
            output: `${String(inputs.prompt)} + ${String(inputs.context)} + ${String(upstreamOutputs.rag)}`,
            tokenMetrics: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
            costMetrics: { estimatedCostUsd: 0.002 },
          };
        },
      },
    },
    { initialInputs: { question: 'FIES' }, pipelineId: 'pipe-1' },
  );

  assert.ok(events.indexOf('e:prompt') < events.indexOf('s:cache'));
  assert.ok(events.indexOf('e:prompt') < events.indexOf('s:rag'));
  assert.ok(events.indexOf('e:cache') < events.indexOf('s:gw'));
  assert.ok(events.indexOf('e:rag') < events.indexOf('s:gw'));
  assert.equal(res.outputs.gw, 'miss(q:FIES) + docs(q:FIES) + docs(q:FIES)');
  assert.equal(res.trace.totalTokens, 30);
  assert.equal(res.trace.spans.length, 4);
  for (const id of ['prompt', 'cache', 'rag', 'gw']) assert.equal(machine.getState(id), 'success');
});

test('GraphExecutionEngine: failFast=false isola falha, respeita timeout e AbortSignal', async () => {
  const sm = new NodeStateMachine();
  const res = await new GraphExecutionEngine([node('a'), node('b'), node('c')], [edge('a', 'b')], sm).execute(
    ({ node: cur }) => {
      if (cur.id === 'a') throw new Error('falha em A');
      return `ok-${cur.id}`;
    },
    { failFast: false },
  );
  assert.deepEqual(res.failedNodeIds, ['a']);
  assert.deepEqual(res.skippedNodeIds, ['b']);
  assert.deepEqual(res.completedNodeIds, ['c']);
  assert.equal(sm.getState('a'), 'error');
  assert.equal(sm.getState('b'), 'idle');
  assert.equal(sm.getState('c'), 'success');

  const smTimeout = new NodeStateMachine();
  await assert.rejects(
    () => new GraphExecutionEngine([node('slow'), node('next')], [edge('slow', 'next')], smTimeout).execute(() => new Promise((r) => setTimeout(() => r('late'), 200)), { timeoutMs: 25 }),
    (err: unknown) => err instanceof GraphEngineError && err.code === 'NODE_FAILED',
  );
  assert.equal(smTimeout.getState('slow'), 'error');
  assert.equal(smTimeout.getState('next'), 'idle');

  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    () => new GraphExecutionEngine([node('x')], []).execute(() => 'ok', { signal: ac.signal }),
    (err: unknown) => err instanceof GraphEngineError && err.code === 'EXECUTION_ABORTED',
  );
});
