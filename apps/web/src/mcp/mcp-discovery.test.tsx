import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { http } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import type { McpToolDefinition } from "../../../../src/mcp/client.ts";
import { createMcpDiscovery, type McpToolCatalog } from "../../../../src/mcp/discovery.ts";
import { MockMcpTransport } from "../../../../src/mcp/transport.ts";
import { server } from "../mocks/node.ts";
import { connectMcpDiscovery, useMcpDiscovery } from "./use-mcp-discovery.ts";

const SSE_URL = "https://gateway.test/mcp/sse";
const MSG_PATH = "https://gateway.test/mcp/message";
const WS_URL = "wss://gateway.test/mcp/ws";
const enc = new TextEncoder();
const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0)) await fn();
});

function CatalogPanel({ catalog }: { catalog: McpToolCatalog }) {
  const { status, filteredTools, query, setQuery, refresh } = useMcpDiscovery(catalog, true);
  return (
    <section aria-label="Catálogo MCP">
      <input aria-label="Buscar tool" value={query} onChange={(e) => setQuery(e.target.value)} />
      <button type="button" onClick={() => void refresh()}>
        Atualizar
      </button>
      <span data-testid="status">{status}</span>
      <ul>
        {filteredTools.map((t) => (
          <li key={t.name}>{`${t.name}: ${t.description} (${t.requiredParams.join(",")})`}</li>
        ))}
      </ul>
    </section>
  );
}

describe("MCP Discovery (SSE + useMcpDiscovery)", () => {
  it("conecta ao Gateway via SSE, lista tools e atualiza automaticamente via list_changed", async () => {
    let push: (s: string) => void = () => {};
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        push = (s) => c.enqueue(enc.encode(s));
        push("id: 1\nevent: endpoint\ndata: /mcp/message?sessionId=s1\n\n");
      },
    });
    let tools: McpToolDefinition[] = [
      {
        name: "query_cache",
        description: "Consulta cache semântico",
        inputSchema: {
          type: "object",
          required: ["prompt"],
          properties: { prompt: { type: "string" } },
        },
      },
    ];
    server.use(
      http.get(
        SSE_URL,
        () => new Response(body, { headers: { "Content-Type": "text/event-stream" } }),
      ),
      http.post(MSG_PATH, async ({ request }) => {
        const { id, method } = (await request.json()) as { id?: number; method: string };
        if (method === "initialize") {
          const r = {
            jsonrpc: "2.0",
            id,
            result: { protocolVersion: "2025-03-26", serverInfo: { name: "gw", version: "1" } },
          };
          push(`id: 2\nevent: message\ndata: ${JSON.stringify(r)}\n\n`);
          return new Response(null, { status: 202 });
        }
        if (method === "tools/list")
          return Response.json({ jsonrpc: "2.0", id, result: { tools } });
        return new Response(null, { status: 202 });
      }),
    );

    const conn = await connectMcpDiscovery({ sse: SSE_URL, websocket: WS_URL });
    cleanups.push(conn.disconnect);
    expect(conn.catalog.snapshot().tools.map((t) => t.name)).toEqual(["query_cache"]);

    render(<CatalogPanel catalog={conn.catalog} />);
    expect(screen.getByTestId("status").textContent).toBe("ready");
    expect(screen.getByText(/query_cache: Consulta cache semântico \(prompt\)/)).toBeDefined();

    tools = [
      ...tools,
      {
        name: "retrieve_knowledge",
        description: "Busca híbrida RAG",
        inputSchema: {
          type: "object",
          required: ["query"],
          properties: { query: { type: "string" } },
        },
      },
    ];
    push(
      'id: 3\nevent: message\ndata: {"jsonrpc":"2.0","method":"notifications/tools/list_changed"}\n\n',
    );
    await waitFor(() =>
      expect(screen.getByText(/retrieve_knowledge: Busca híbrida RAG \(query\)/)).toBeDefined(),
    );

    fireEvent.change(screen.getByLabelText("Buscar tool"), { target: { value: "híbrida" } });
    expect(screen.queryByText(/query_cache/)).toBeNull();
    expect(screen.getByText(/retrieve_knowledge/)).toBeDefined();
  });

  it("useMcpDiscovery: faz auto-discovery quando idle e suporta refresh manual", async () => {
    const t = new MockMcpTransport();
    t.registerMethod("initialize", () => ({ protocolVersion: "2025-03-26" }));
    t.registerMethod("notifications/initialized", () => null);
    let count = 0;
    t.registerMethod("tools/list", () => ({
      tools: [{ name: `tool_${++count}`, description: "Desc", inputSchema: {} }],
    }));
    const { client, catalog } = createMcpDiscovery(t);
    await client.connect("mock://gw");
    cleanups.push(() => client.disconnect());

    render(<CatalogPanel catalog={catalog} />);
    await waitFor(() => expect(screen.getByText(/tool_1: Desc/)).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    await waitFor(() => expect(screen.getByText(/tool_2: Desc/)).toBeDefined());
  });
});
