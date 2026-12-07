import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createMcpDiscovery } from "../../../../src/mcp/discovery.ts";
import { McpToolInvoker } from "../../../../src/mcp/invoker.ts";
import { MockMcpTransport } from "../../../../src/mcp/transport.ts";
import { McpToolInvokerPanel } from "./mcp-tool-invoker.tsx";

const RAG = {
  name: "retrieve_knowledge",
  description: "Busca híbrida RAG",
  inputSchema: {
    type: "object",
    required: ["query"],
    properties: {
      query: { type: "string" },
      top_k: { type: "integer", minimum: 1, maximum: 50, default: 5 },
      mode: { type: "string", enum: ["hybrid", "dense"], default: "hybrid" },
      rerank: { type: "boolean", default: true },
      tags: { type: "array" },
    },
  },
};
const CACHE = {
  name: "query_cache",
  description: "Cache semântico",
  inputSchema: { type: "object", required: ["prompt"], properties: { prompt: { type: "string" } } },
};

function setupGateway() {
  const t = new MockMcpTransport();
  t.registerMethod("initialize", () => ({ protocolVersion: "2025-03-26" }));
  t.registerMethod("notifications/initialized", () => null);
  t.registerMethod("tools/list", () => ({ tools: [RAG, CACHE] }));
  t.registerMethod("tools/call", (p) => ({ tool: p?.name, args: p?.arguments }));
  return t;
}

describe("McpToolInvokerPanel", () => {
  it("gera inputs do JSON Schema, valida, invoca tools/call e filtra catálogo", async () => {
    const { client, catalog } = createMcpDiscovery(setupGateway());
    await client.connect("mock://gw");
    const props = {
      catalog,
      invoker: new McpToolInvoker(client),
      initialTool: "retrieve_knowledge",
    };
    render(<McpToolInvokerPanel {...props} />);
    expect(screen.getByText(/Conecte-se ao Gateway/)).toBeDefined();
    await catalog.discover();
    await waitFor(() => expect(screen.getByLabelText("top_k")).toBeDefined());
    const set = (l: string | RegExp, value: string) =>
      fireEvent.change(screen.getByLabelText(l), { target: { value } });
    expect((screen.getByLabelText("top_k") as HTMLInputElement).value).toBe("5");
    expect((screen.getByLabelText("mode") as HTMLSelectElement).value).toBe("hybrid");
    expect((screen.getByLabelText("rerank") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Executar tool" }));
    await waitFor(() => expect(screen.getByText("Campo obrigatório.")).toBeDefined());
    set(/query/, "fies");
    set("top_k", "8");
    set("tags", '["edu"]');
    fireEvent.click(screen.getByRole("button", { name: "Executar tool" }));
    await waitFor(() => expect(screen.getByText("Sucesso")).toBeDefined());
    expect(screen.getByText(/"query": "fies"/)).toBeDefined();
    set("Ferramenta MCP", "query_cache");
    await waitFor(() => expect(screen.getByLabelText(/prompt/)).toBeDefined());
    expect(screen.queryByText("Sucesso")).toBeNull();
    set("Filtrar ferramentas", "inexistente");
    expect(screen.getByText("Nenhuma tool disponível")).toBeDefined();
  });
});
