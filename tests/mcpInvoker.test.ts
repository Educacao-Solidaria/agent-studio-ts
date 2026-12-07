import test from 'node:test';
import assert from 'node:assert/strict';
import { buildToolArguments, createInitialToolDraft, McpToolInvoker, schemaToFormFields } from '../src/mcp/invoker.ts';
import { McpRpcClient } from '../src/mcp/mcpClient.ts';
import { MockMcpTransport } from '../src/mcp/transport.ts';

const TOOL = {
  name: 'retrieve_knowledge', description: 'Busca híbrida RAG',
  inputSchema: {
    type: 'object', required: ['query'],
    properties: {
      query: { type: 'string', description: 'Pergunta' }, top_k: { type: 'integer', minimum: 1, maximum: 50, default: 5 },
      alpha: { type: 'number', minimum: 0, maximum: 1 }, mode: { type: 'string', enum: ['hybrid', 'dense'], default: 'hybrid' },
      rerank: { type: 'boolean', default: true }, filters: { type: 'object' }, tags: { type: 'array' },
    },
  },
};

test('schemaToFormFields e buildToolArguments: defaults e validacao', () => {
  const fields = schemaToFormFields(TOOL);
  const draft = createInitialToolDraft(fields);
  assert.deepEqual([draft.top_k, draft.mode, draft.rerank], ['5', 'hybrid', true]);
  const bad = buildToolArguments(fields, { ...draft, query: '', top_k: '2.5', alpha: '1.5', filters: '[]', tags: '{' });
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    assert.ok(bad.errors.query && /inteiro/.test(bad.errors.top_k ?? '') && /máximo/.test(bad.errors.alpha ?? ''));
    assert.ok(/objeto JSON/.test(bad.errors.filters ?? '') && /JSON inválido/.test(bad.errors.tags ?? ''));
  }
  const ok = buildToolArguments(fields, { ...draft, query: 'prouni', top_k: '10', alpha: '0.75', filters: '{"tenant":"edu"}', tags: '["mec"]' });
  assert.deepEqual(ok, { ok: true, args: { query: 'prouni', mode: 'hybrid', rerank: true, top_k: 10, alpha: 0.75, filters: { tenant: 'edu' }, tags: ['mec'] } });
});

test('McpToolInvoker: executa tools/call via McpRpcClient e trata erros', async () => {
  const t = new MockMcpTransport();
  t.registerMethod('initialize', () => ({ protocolVersion: '2025-03-26' }));
  t.registerMethod('notifications/initialized', () => null);
  t.registerMethod('tools/call', (p) => { const a = p?.arguments as Record<string, unknown>; if (a.query === 'boom') throw new Error('falha na busca'); return { total_found: 1, query: a.query }; });
  const client = new McpRpcClient(t);
  await client.connect('mock://gw');
  let clock = 100;
  const invoker = new McpToolInvoker(client, { now: () => (clock += 25) });
  assert.ok((await invoker.invoke(TOOL, { query: '' })).fieldErrors.query);
  const ok = await invoker.invoke(TOOL, { query: 'fies', rerank: false });
  assert.deepEqual([ok.status, ok.output, ok.durationMs], ['success', { total_found: 1, query: 'fies' }, 25]);
  assert.match((await invoker.invoke(TOOL, { query: 'boom' })).error ?? '', /falha na busca/);
  invoker.reset();
  assert.equal(invoker.snapshot().status, 'idle');
});
