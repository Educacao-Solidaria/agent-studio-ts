import { http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { McpRpcClient } from "../../../../src/mcp/mcpClient.ts";
import { MockMcpTransport } from "../../../../src/mcp/transport.ts";
import { SSEError } from "../chat/sse-reader.ts";
import { server } from "../mocks/node.ts";
import { MAX_MESSAGE_BYTES, resolveEndpointUrl, SseMcpTransport } from "./sse-transport.ts";
import { connectMcp } from "./transport-fallback.ts";

const SSE_URL = "https://gateway.test/mcp/sse";
const MSG_PATH = "https://gateway.test/mcp/message";
const enc = new TextEncoder();
const created: SseMcpTransport[] = [];
afterEach(async () => {
  for (const t of created.splice(0)) await t.disconnect();
});

function sseRes(parts: string[], open = true) {
  let push: (s: string) => void = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      push = (s) => c.enqueue(enc.encode(s));
      for (const p of parts) push(p);
      if (!open) c.close();
    },
  });
  return {
    response: new Response(body, { headers: { "Content-Type": "text/event-stream" } }),
    push,
  };
}

describe("SseMcpTransport", () => {
  it("resolve endpoint na mesma origem e rejeita origem diferente", () => {
    expect(resolveEndpointUrl(SSE_URL, "/mcp/message?sessionId=1")).toBe(`${MSG_PATH}?sessionId=1`);
    expect(resolveEndpointUrl("/mcp/sse", '{"endpoint":"/mcp/msg?id=2"}')).toBe("/mcp/msg?id=2");
    expect(() => resolveEndpointUrl(SSE_URL, "https://evil.test/steal")).toThrow(SSEError);
  });

  it("conecta no stream SSE, resolve endpoint e executa MCP JSON-RPC com McpRpcClient", async () => {
    const stream = sseRes(["id: 1\nevent: endpoint\ndata: /mcp/message?sessionId=s1\n\n"]);
    const posted: string[] = [];
    const init = { protocolVersion: "2025-03-26", serverInfo: { name: "gw", version: "1" } };
    server.use(
      http.get(SSE_URL, () => stream.response),
      http.post(MSG_PATH, async ({ request }) => {
        expect(new URL(request.url).searchParams.get("sessionId")).toBe("s1");
        const { id, method } = (await request.json()) as { id?: number; method: string };
        posted.push(method);
        if (method === "initialize")
          stream.push(
            `id: 2\nevent: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id, result: init })}\n\n`,
          );
        else if (method === "tools/list")
          return Response.json({
            jsonrpc: "2.0",
            id,
            result: { tools: [{ name: "cache", description: "C", inputSchema: {} }] },
          });
        return new Response(null, { status: 202 });
      }),
    );
    const sse = new SseMcpTransport({ headers: { Authorization: "Bearer tok" } });
    created.push(sse);
    const client = new McpRpcClient(sse);
    await client.connect(SSE_URL);
    expect([sse.postUrl, client.serverInfo?.name]).toEqual([`${MSG_PATH}?sessionId=s1`, "gw"]);
    expect((await client.listTools())[0]?.name).toBe("cache");
    expect(posted).toEqual(["initialize", "notifications/initialized", "tools/list"]);
  });

  it("reconecta com Last-Event-ID após queda e valida payload/tamanho", async () => {
    const first = sseRes(["id: 7\nevent: endpoint\ndata: /mcp/message?sessionId=s1\n\n"], false);
    const second = sseRes(['id: 8\nevent: message\ndata: {"jsonrpc":"2.0","method":"ping"}\n\n']);
    const lastIds: Array<string | null> = [];
    const onReconnect = vi.fn();
    server.use(
      http.get(SSE_URL, ({ request }) =>
        lastIds.push(request.headers.get("last-event-id")) === 1 ? first.response : second.response,
      ),
    );
    const sse = new SseMcpTransport({ baseDelayMs: 1, maxDelayMs: 2, onReconnect });
    const [errors, msgs] = [[] as string[], [] as unknown[]];
    sse.onError((e) => errors.push(e.message));
    sse.onMessage((m) => msgs.push(m));
    created.push(sse);
    await sse.connect(SSE_URL);
    await vi.waitFor(() => expect(onReconnect).toHaveBeenCalledOnce());
    expect([lastIds, msgs]).toEqual([[null, "7"], [{ jsonrpc: "2.0", method: "ping" }]]);
    second.push("event: message\ndata: {\n\n");
    await vi.waitFor(() => expect(errors.at(-1)).toMatch(/não é JSON válido/));
    await expect(sse.send({ invalid: true })).rejects.toThrow(/Payload JSON-RPC 2\.0 inválido/);
    const big = { jsonrpc: "2.0", method: "x", params: { t: "a".repeat(MAX_MESSAGE_BYTES) } };
    await expect(sse.send(big)).rejects.toThrow(/1 MiB/);
  });

  it("integra com connectMcp: fallback para WebSocket em 502/bad_content_type/stall e propaga 401", async () => {
    const urls = { sse: SSE_URL, websocket: "wss://gateway.test/mcp/ws" };
    const go = (res: () => Response, stall?: number) => {
      server.use(http.get(SSE_URL, res));
      const sse = new SseMcpTransport({ maxRetries: 0 });
      created.push(sse);
      return connectMcp(sse, () => new MockMcpTransport(), urls, stall);
    };
    const html = () => new Response("x", { headers: { "Content-Type": "text/html" } });
    for (const r of [() => new Response(null, { status: 502 }), html])
      expect(await go(r)).toBeInstanceOf(MockMcpTransport);
    expect(await go(() => sseRes([], true).response, 15)).toBeInstanceOf(MockMcpTransport);
    const res401 = () => new Response(null, { status: 401 });
    await expect(go(res401)).rejects.toMatchObject({ status: 401 });
  });
});
