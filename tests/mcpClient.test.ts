import test from 'node:test';
import assert from 'node:assert/strict';
import { McpRpcClient, McpRpcError } from '../src/mcp/mcpClient.ts';
import { MockMcpTransport, type McpJsonRpcNotification } from '../src/mcp/transport.ts';

test('McpRpcClient: handshake initialize, tools/list, tools/call, resources e prompts', async () => {
  const t = new MockMcpTransport();
  let initOk = false;
  t.registerMethod('initialize', (p) => ({ protocolVersion: String(p?.protocolVersion), serverInfo: { name: 'flow-gateway', version: '1.0.0' } }));
  t.registerMethod('notifications/initialized', () => ((initOk = true), null));
  t.registerMethod('tools/list', () => ({ tools: [{ name: 'rag_search', description: 'Busca', inputSchema: {} }] }));
  t.registerMethod('tools/call', (p) => ({ text: `ok:${String((p?.arguments as Record<string, unknown>)?.q)}` }));
  t.registerMethod('resources/list', () => ({ resources: [{ uri: 'mcp://docs/guia', name: 'guia' }] }));
  t.registerMethod('prompts/list', () => ({ prompts: [{ name: 'resumir' }] }));

  const notes: McpJsonRpcNotification[] = [];
  const client = new McpRpcClient(t, { onNotification: (n) => notes.push(n) });
  await client.connect('http://gateway.test/mcp/sse');
  assert.deepEqual([client.isConnected, initOk, client.serverInfo?.name], [true, true, 'flow-gateway']);
  assert.equal((await client.listTools())[0]?.name, 'rag_search');
  assert.equal((await client.callTool<{ text: string }>('rag_search', { q: 'fies' })).text, 'ok:fies');
  assert.equal((await client.listResources())[0]?.uri, 'mcp://docs/guia');
  assert.equal((await client.listPrompts())[0]?.name, 'resumir');
  t.emitNotification('notifications/tools/list_changed');
  assert.equal(notes[0]?.method, 'notifications/tools/list_changed');
  await client.disconnect();
  assert.equal(client.isConnected, false);
});

test('McpRpcClient: erro JSON-RPC, timeout e reject no disconnect', async () => {
  const t = new MockMcpTransport();
  t.registerMethod('tools/call', () => { throw new Error('falha tool'); });
  const client = new McpRpcClient(t, { autoInitialize: false });
  await client.connect('mock://local');
  await assert.rejects(() => client.callTool('broken', {}), (e: unknown) => e instanceof McpRpcError && e.code === -32000);
  const silent = { connect: async () => {}, disconnect: async () => {}, send: async () => {}, onMessage: () => {}, onError: () => {} };
  const slow = new McpRpcClient(silent, { autoInitialize: false, requestTimeoutMs: 20 });
  await slow.connect('mock://silent');
  await assert.rejects(() => slow.listTools(), /Timeout na requisicao MCP/);
  const pending = new McpRpcClient(silent, { autoInitialize: false, requestTimeoutMs: 5000 });
  await pending.connect('mock://silent');
  const inflight = pending.listResources();
  await pending.disconnect();
  await assert.rejects(() => inflight, /Cliente MCP desconectado/);
});
