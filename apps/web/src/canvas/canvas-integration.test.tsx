import "../lib/zod-jitless.ts";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { http } from "msw";
import { act } from "react";
import { beforeAll, describe, expect, it } from "vitest";
import { GraphExecutionEngine } from "../../../../src/graph/executionEngine.ts";
import { McpToolInvoker } from "../../../../src/mcp/invoker.ts";
import { NodeStateMachine } from "../../../../src/state/stateMachine.ts";
import { McpToolInvokerPanel } from "../mcp/mcp-tool-invoker.tsx";
import { connectMcpDiscovery } from "../mcp/use-mcp-discovery.ts";
import { server } from "../mocks/node.ts";
import { triggerAllResizes } from "../test/browser-mocks.ts";
import { renderFlowInstance } from "../test/flow.tsx";
import type { StudioNode } from "./domain.ts";
import { IndexedDBDraftStorage } from "./draft-storage.ts";
import { type StudioFlowNode, toFlowEdge } from "./flow.ts";
import { loadCanvasDialogs } from "./lazy-dialogs.tsx";
import { StudioCanvas } from "./studio-canvas.tsx";

function mockIdb(): IDBFactory {
  const rows = new Map<string, unknown>();
  const wrap = <T,>(fn: () => T) => {
    const r = {
      result: undefined as T,
      error: null,
      onsuccess: null as (() => void) | null,
      onerror: null,
    };
    queueMicrotask(() => {
      r.result = fn();
      r.onsuccess?.();
    });
    return r as unknown as IDBRequest<T>;
  };
  const store = {
    get: (k: string) => wrap(() => rows.get(k)),
    put: (v: { draftId: string }) =>
      wrap(() => {
        rows.set(v.draftId, v);
        return v.draftId;
      }),
    delete: (k: string) => wrap(() => void rows.delete(k)),
  };
  const db = {
    objectStoreNames: { contains: () => true },
    transaction: () => ({ objectStore: () => store }),
  };
  return {
    open: () => {
      const r = {
        result: db,
        onupgradeneeded: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
        onerror: null,
      };
      queueMicrotask(() => {
        r.onupgradeneeded?.();
        r.onsuccess?.();
      });
      return r as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;
}

const enc = new TextEncoder();
const port = (node: string, id: string) =>
  document.querySelector(
    `.react-flow__handle[data-nodeid="${node}"][data-handleid="${id}"]`,
  ) as Element;

describe("Integracao Canvas + Linter + Subgrafos + IndexedDB + ErrorOverlay + MCP SSE", () => {
  beforeAll(() => loadCanvasDialogs());

  it("cria fluxo na UI, alerta e zera linter, agrupa subgrafo, persiste no IndexedDB e depura erro", async () => {
    const idb = new IndexedDBDraftStorage(mockIdb());
    const machine = new NodeStateMachine();

    const addNode = async (user: ReturnType<typeof renderFlowInstance>["user"], query: string) => {
      await user.click(screen.getByRole("button", { name: "Adicionar nó" }));
      const dialog = await screen.findByRole("dialog", { name: "Adicionar nó" });
      await user.type(within(dialog).getByRole("combobox", { name: "Buscar tipo de nó" }), query);
      await user.keyboard("{Enter}");
    };

    const first = renderFlowInstance(
      <StudioCanvas
        initialNodes={[]}
        initialEdges={[]}
        draftId="integ-1"
        draftStorage={idb}
        autoSaveDelayMs={15}
        execution={machine}
      />,
    );
    await addNode(first.user, "prompt");
    await addNode(first.user, "gateway");
    await addNode(first.user, "aval");
    act(() => triggerAllResizes());

    // Linter alerta portas desconectadas em tempo real até todas as ligações essenciais fecharem.
    expect(await screen.findByRole("button", { name: /Alertas do fluxo/ })).toBeDefined();
    await first.user.click(port("prompt", "prompt"));
    await first.user.click(port("gateway", "prompt"));
    await first.user.click(port("gateway", "completion"));
    await first.user.click(port("eval", "response"));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /Alertas do fluxo/ })).toBeNull(),
    );

    // Configura `prompt` no NodeDrawer e agrupa `prompt + gateway` em subgrafo reutilizável.
    act(() => screen.getByTestId("rf__node-prompt").focus());
    await first.user.keyboard("{Enter}");
    const drawer = within(screen.getByRole("complementary", { name: "Prompt" }));
    await first.user.type(drawer.getByLabelText("Template"), "Pergunta");
    await first.user.click(drawer.getByRole("button", { name: "Salvar" }));
    act(() => {
      first.flow.current.setNodes((ns) =>
        ns.map((n) => ({ ...n, selected: n.id === "prompt" || n.id === "gateway" })),
      );
    });
    await first.user.click(await screen.findByRole("button", { name: "Agrupar" }));
    expect(screen.getByRole("complementary", { name: "Subgrafo 1" })).toBeDefined();
    await waitFor(() => expect(screen.getByText("Rascunho salvo")).toBeDefined());
    first.unmount();

    // Reabre o canvas recuperando o subgrafo e aresta do IndexedDB e executa via GraphExecutionEngine.
    const reopened = renderFlowInstance(
      <StudioCanvas
        initialNodes={[]}
        initialEdges={[]}
        draftId="integ-1"
        draftStorage={idb}
        autoSaveDelayMs={15}
        execution={machine}
      />,
    );
    await waitFor(() => expect(screen.getByText("Rascunho recuperado")).toBeDefined());
    act(() => triggerAllResizes());
    const liveNodes: StudioNode[] = (reopened.flow.current.getNodes() as StudioFlowNode[]).map(
      (n) => ({
        id: n.id,
        type: (n.type ?? "custom") as StudioNode["type"],
        position: n.position,
        state: n.data.state,
        data: n.data.config,
      }),
    );
    const liveEdges = reopened.flow.current.getEdges().map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      ...(e.sourceHandle && { sourceHandle: e.sourceHandle }),
      ...(e.targetHandle && { targetHandle: e.targetHandle }),
    }));
    expect(liveNodes.some((n) => n.type === "custom")).toBe(true);
    expect(liveEdges).toHaveLength(1);

    // 1ª execução falha com Bearer token: ErrorOverlay sanitiza e permite limpar erro.
    await expect(
      new GraphExecutionEngine(liveNodes, liveEdges, machine).execute(() => {
        throw new Error("401 Bearer secretTokenIntegration123456");
      }),
    ).rejects.toThrow();
    const errBtn = await screen.findByRole("button", {
      name: /Ver detalhes do erro/,
    });
    await reopened.user.click(errBtn);
    const errDialog = await screen.findByRole("dialog");
    expect(errDialog.innerHTML).not.toContain("secretTokenIntegration123456");
    await reopened.user.click(within(errDialog).getByRole("button", { name: "Limpar erro" }));

    // 2ª execução conclui todos os nós com sucesso.
    await new GraphExecutionEngine(liveNodes, liveEdges, machine).execute(() => "ok");
    for (const id of liveNodes.map((n) => n.id)) {
      expect(within(screen.getByTestId(`rf__node-${id}`)).getByText("Concluído")).toBeDefined();
    }
    expect(toFlowEdge(liveEdges[0] as (typeof liveEdges)[number]).id).toBe(liveEdges[0]?.id);
  }, 15_000);

  it("integra MCP SSE Discovery + ToolInvokerPanel + StudioCanvas sem violar CSP jitless", async () => {
    const sseUrl = "https://gw.integ.test/mcp/sse";
    const msgUrl = "https://gw.integ.test/mcp/message";
    let push: (s: string) => void = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        push = (s) => c.enqueue(enc.encode(s));
        push("id: 1\nevent: endpoint\ndata: /mcp/message?sessionId=integ\n\n");
      },
    });
    server.use(
      http.get(
        sseUrl,
        () => new Response(stream, { headers: { "Content-Type": "text/event-stream" } }),
      ),
      http.post(msgUrl, async ({ request }) => {
        const { id, method, params } = (await request.json()) as {
          id?: number;
          method: string;
          params?: { arguments?: { query?: string } };
        };
        if (method === "initialize") {
          push(
            `id: 2\nevent: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id, result: { protocolVersion: "2025-03-26" } })}\n\n`,
          );
          return new Response(null, { status: 202 });
        }
        if (method === "tools/list") {
          return Response.json({
            jsonrpc: "2.0",
            id,
            result: {
              tools: [
                {
                  name: "rag_search",
                  description: "Busca RAG",
                  inputSchema: {
                    type: "object",
                    required: ["query"],
                    properties: { query: { type: "string" } },
                  },
                },
              ],
            },
          });
        }
        if (method === "tools/call") {
          return Response.json({
            jsonrpc: "2.0",
            id,
            result: { hits: [`kb:${params?.arguments?.query ?? ""}`] },
          });
        }
        return new Response(null, { status: 202 });
      }),
    );

    const conn = await connectMcpDiscovery({
      sse: sseUrl,
      websocket: "wss://gw.integ.test/mcp/ws",
    });
    await conn.catalog.discover();
    const ragTool = conn.catalog.getTool("rag_search");
    if (!ragTool) throw new Error("rag_search não encontrada no catálogo");
    const invoker = new McpToolInvoker(conn.client);
    render(
      <McpToolInvokerPanel catalog={conn.catalog} invoker={invoker} initialTool="rag_search" />,
    );
    await waitFor(() => expect(screen.getByLabelText(/query/)).toBeDefined());
    fireEvent.change(screen.getByLabelText(/query/), { target: { value: "prouni" } });
    fireEvent.click(screen.getByRole("button", { name: "Executar tool" }));
    await waitFor(() => expect(screen.getByText(/"kb:prouni"/)).toBeDefined());

    const machine = new NodeStateMachine();
    const nodes: StudioNode[] = [
      {
        id: "rag",
        type: "rag",
        position: { x: 0, y: 0 },
        state: "idle",
        data: { collectionName: "edital" },
      },
    ];
    renderFlowInstance(<StudioCanvas initialNodes={nodes} execution={machine} />);

    // Valida que schemas/engine/linter executam sob CSP estrita (`script-src 'self'`, sem eval/Function).
    const fnCalls: unknown[] = [];
    const OrigFn = globalThis.Function;
    globalThis.Function = new Proxy(OrigFn, {
      construct(t, a) {
        fnCalls.push(a);
        return Reflect.construct(t, a);
      },
    });
    try {
      const execRes = await new GraphExecutionEngine(nodes, [], machine).execute(
        async () => (await invoker.invoke(ragTool, { query: "prouni" })).output,
      );
      expect(execRes.outputs.rag).toEqual({ hits: ["kb:prouni"] });
      expect(fnCalls).toHaveLength(0);
    } finally {
      globalThis.Function = OrigFn;
    }
    expect(within(screen.getByTestId("rf__node-rag")).getByText("Concluído")).toBeDefined();
    await conn.disconnect();
  });
});
