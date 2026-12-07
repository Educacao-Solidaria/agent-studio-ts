import test from 'node:test';
import assert from 'node:assert/strict';
import { createMcpDiscovery, extractToolParameters, McpToolCatalog } from '../src/mcp/discovery.ts';
import { MockMcpTransport } from '../src/mcp/transport.ts';

test('extractToolParameters: extrai obrigatorios, tipos, enum e defaults', () => {
  const params = extractToolParameters({
    type: 'object',
    required: ['query'],
    properties: {
      top_k: { type: 'integer', description: 'Maximo de trechos', default: 5 },
      query: { type: 'string', description: 'Texto da busca' },
      mode: { type: ['string', 'null'], enum: ['hybrid', 'dense'] },
    },
  });
  assert.deepEqual(params, [
    { name: 'query', type: 'string', description: 'Texto da busca', required: true },
    { name: 'mode', type: 'string | null', description: '', required: false, enumValues: ['hybrid', 'dense'] },
    { name: 'top_k', type: 'integer', description: 'Maximo de trechos', required: false, defaultValue: 5 },
  ]);
  assert.deepEqual(extractToolParameters(undefined), []);
});

test('McpToolCatalog: descobre tools, busca, atualiza em tools/list_changed e faz singleflight', async () => {
  const transport = new MockMcpTransport();
  let listCalls = 0;
  let tools = [
    { name: 'retrieve_knowledge', description: 'Busca RAG', inputSchema: { type: 'object', required: ['query'], properties: { query: { type: 'string', description: 'Consulta' } } } },
    { name: 'dispatch_llm', description: 'Inferencia LLM', inputSchema: { type: 'object', properties: { model: { type: 'string' } } } },
  ];
  transport.registerMethod('initialize', () => ({ protocolVersion: '2025-03-26', serverInfo: { name: 'gw', version: '1' } }));
  transport.registerMethod('notifications/initialized', () => null);
  transport.registerMethod('tools/list', async () => {
    listCalls++;
    await new Promise((r) => setTimeout(r, 10));
    return { tools };
  });

  const { client, catalog } = createMcpDiscovery(transport, { now: () => 1234 });
  await client.connect('http://gateway.test/mcp/sse');
  const [a, b] = await Promise.all([catalog.discover(), catalog.discover()]);
  assert.equal(listCalls, 1);
  assert.deepEqual(a.map((t) => t.name), ['dispatch_llm', 'retrieve_knowledge']);
  assert.equal(b, a);
  assert.equal(catalog.getTool('retrieve_knowledge')?.requiredParams[0], 'query');
  assert.equal(catalog.search('consulta').map((t) => t.name).join(), 'retrieve_knowledge');

  tools = [...tools, { name: 'query_cache', description: 'Cache semântico', inputSchema: { type: 'object', properties: {} } }];
  transport.emitNotification('notifications/tools/list_changed');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(catalog.snapshot().tools.length, 3);

  catalog.clear();
  assert.deepEqual(catalog.snapshot(), { status: 'idle', tools: [], lastUpdatedAt: null, error: null });
});

test('McpToolCatalog: sinaliza erro ao falhar listTools e recupera depois', async () => {
  const transport = new MockMcpTransport();
  transport.registerMethod('initialize', () => ({ protocolVersion: '2025-03-26' }));
  transport.registerMethod('notifications/initialized', () => null);
  let fail = true;
  transport.registerMethod('tools/list', () => {
    if (fail) throw new Error('gateway fora');
    return { tools: [{ name: 'evaluate_response', description: 'Eval', inputSchema: {} }] };
  });
  const { client, catalog } = createMcpDiscovery(transport);
  await client.connect('mock://gw');
  await assert.rejects(() => catalog.discover(), /gateway fora/);
  assert.equal(catalog.snapshot().status, 'error');
  assert.match(catalog.snapshot().error ?? '', /gateway fora/);
  fail = false;
  await catalog.refresh();
  assert.equal(catalog.snapshot().status, 'ready');
  assert.equal(catalog.snapshot().tools[0]?.name, 'evaluate_response');
  assert.equal(new McpToolCatalog(client).snapshot().status, 'idle');
});
