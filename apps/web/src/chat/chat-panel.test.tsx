import { screen, waitFor, within } from "@testing-library/react";
import { http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../mocks/node.ts";
import { setMediaQuery } from "../test/browser-mocks.ts";
import { renderWithProviders } from "../test/render.tsx";
import { ChatPanel } from "./chat-panel.tsx";

const GATEWAY_URL = "http://gateway.test/v1/chat/completions";
const enc = new TextEncoder();

function sseStream(events: string[], keepOpen = false) {
  let push: (s: string) => void = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      push = (s) => c.enqueue(enc.encode(s));
      for (const e of events) push(e);
      if (!keepOpen) c.close();
    },
  });
  return {
    response: new Response(body, { headers: { "Content-Type": "text/event-stream" } }),
    push,
  };
}

describe("ChatPanel", () => {
  it("envia pergunta, consome SSE do gateway, renderiza StreamingText, tool calls e métricas", async () => {
    setMediaQuery("(prefers-reduced-motion: reduce)", true);
    const seenBodies: unknown[] = [];
    server.use(
      http.post(GATEWAY_URL, async ({ request }) => {
        seenBodies.push(await request.json());
        return sseStream([
          'id: 1\nevent: chunk\ndata: {"id":"c1","model":"gpt-4o-mini","delta_content":"Olá **aluno**!","is_last":false}\n\n',
          'id: 2\nevent: tool_call\ndata: {"index":0,"id":"tc1","name":"rag_search","arguments_delta":"{\\"q\\":\\"fies\\"}"}\n\n',
          'id: 3\nevent: metadata\ndata: {"ttft_ms":120,"total_duration_ms":340,"prompt_tokens":14,"completion_tokens":8,"total_tokens":22,"cached":true,"model":"gpt-4o-mini"}\n\n',
          'id: 4\nevent: done\ndata: {"finish_reason":"stop","total_tokens":22,"duration_ms":340}\n\n',
        ]).response;
      }),
    );

    const onMessagesChange = vi.fn();
    const { user } = renderWithProviders(
      <ChatPanel endpoint={GATEWAY_URL} model="gpt-4o-mini" onMessagesChange={onMessagesChange} />,
    );
    expect(screen.getByText(/Envie uma mensagem/)).toBeDefined();

    const input = screen.getByLabelText("Mensagem para o agente");
    await user.type(input, "Como funciona o FIES?");
    await user.click(screen.getByRole("button", { name: "Enviar" }));

    expect(await screen.findByText("Como funciona o FIES?")).toBeDefined();
    await waitFor(() => expect(screen.getByText("aluno").tagName).toBe("STRONG"));
    expect(screen.getByText("rag_search")).toBeDefined();
    expect(screen.getByText("Cache")).toBeDefined();
    expect(screen.getByText("em 340 ms")).toBeDefined();
    expect(screen.getByText(/Cache: 1 de 1 resposta/)).toBeDefined();
    await user.click(screen.getByRole("button", { name: /rag_search/ }));
    expect(screen.getByText(/"q": "fies"/)).toBeDefined();
    expect(seenBodies).toEqual([
      {
        model: "gpt-4o-mini",
        stream: true,
        messages: [{ role: "user", content: "Como funciona o FIES?" }],
      },
    ]);
    expect(onMessagesChange).toHaveBeenCalled();

    // Limpa o histórico e volta para o estado vazio.
    await user.click(screen.getByRole("button", { name: "Limpar" }));
    expect(screen.getByText(/Envie uma mensagem/)).toBeDefined();
  });

  it("acopla retorno role=tool no cartão expansível sem duplicar bolha no histórico", async () => {
    const tc = {
      id: "tc1",
      type: "function" as const,
      function: { name: "rag_search", arguments: '{"q":"prouni"}' },
    };
    const msgs = [
      {
        id: "a1",
        role: "assistant" as const,
        content: "Consultando.",
        timestamp: 1,
        toolCalls: [tc],
      },
      {
        id: "t1",
        role: "tool" as const,
        toolCallId: "tc1",
        content: '{"hits":["edital-prouni"]}',
        timestamp: 2,
      },
    ];
    const { user } = renderWithProviders(<ChatPanel initialMessages={msgs} />);
    expect(screen.getAllByRole("article", { name: "Resposta do agente" })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: /rag_search/ }));
    expect(screen.getByText(/"edital-prouni"/)).toBeDefined();
  });

  it("permite trocar o modelo pelo ModelSelector e envia o novo id ao gateway", async () => {
    const modelsSeen: string[] = [];
    server.use(
      http.post(GATEWAY_URL, async ({ request }) => {
        modelsSeen.push(((await request.json()) as { model: string }).model);
        return sseStream([
          'id: 1\nevent: metadata\ndata: {"ttft_ms":10,"total_duration_ms":20,"prompt_tokens":100,"completion_tokens":50,"total_tokens":150,"cached":false,"model":"deepseek/deepseek-chat"}\n\n',
          'id: 2\nevent: done\ndata: {"finish_reason":"stop","total_tokens":150,"duration_ms":20}\n\n',
        ]).response;
      }),
    );
    const onModelChange = vi.fn();
    const { user } = renderWithProviders(
      <ChatPanel endpoint={GATEWAY_URL} onModelChange={onModelChange} />,
    );
    await user.click(screen.getByRole("button", { name: /Modelo:/ }));
    await user.click(screen.getByRole("menuitemradio", { name: /DeepSeek V3/ }));
    expect(onModelChange).toHaveBeenCalledWith("deepseek/deepseek-chat");
    await user.type(screen.getByLabelText("Mensagem para o agente"), "Oi{Enter}");
    await waitFor(() => expect(modelsSeen).toEqual(["deepseek/deepseek-chat"]));
  });

  it("abre modal de citação RAG ao clicar em badge [1] ligado a resultado de tool", async () => {
    const ragPayload =
      '{"results":[{"rank":1,"dense_score":0.91,"chunk":{"id":"chk-9","document_id":"d9","content":"Inscrições até dia 18.","metadata":{"source_uri":"https://u:p@mec.gov/edital.pdf?token=sec"}}}]}';
    const tc = {
      id: "tc1",
      type: "function" as const,
      function: { name: "hybrid_search", arguments: "{}" },
    };
    const msgs = [
      {
        id: "a1",
        role: "assistant" as const,
        content: "Veja o prazo [1].",
        timestamp: 2,
        toolCalls: [tc],
      },
      { id: "t1", role: "tool" as const, toolCallId: "tc1", content: ragPayload, timestamp: 3 },
    ];
    const { user } = renderWithProviders(<ChatPanel initialMessages={msgs} />);
    await user.click(screen.getByRole("button", { name: /^\[1\] Fonte:/ }));
    const dialog = await screen.findByRole("dialog", { name: /Fonte \[1\]: edital\.pdf/ });
    expect(dialog.textContent).toContain("Inscrições até dia 18.");
    expect(dialog.textContent).toContain("Relevância: 91%");
    expect(dialog.textContent).not.toContain("token=sec");
  });

  it("permite interromper stream com Parar mantendo resposta parcial e redige segredos em erros", async () => {
    setMediaQuery("(prefers-reduced-motion: reduce)", true);
    server.use(
      http.post(
        GATEWAY_URL,
        () =>
          sseStream(
            [
              'id: 1\nevent: chunk\ndata: {"id":"c1","model":"m","delta_content":"Parcial","is_last":false}\n\n',
            ],
            true,
          ).response,
      ),
    );

    const { user } = renderWithProviders(<ChatPanel endpoint={GATEWAY_URL} />);
    await user.type(screen.getByLabelText("Mensagem para o agente"), "Teste{Enter}");
    const stop = await screen.findByRole("button", { name: "Parar" });
    await waitFor(() => expect(screen.getByText("Parcial")).toBeDefined());
    await user.click(stop);
    expect(screen.queryByRole("button", { name: "Parar" })).toBeNull();
    expect(screen.getByText("Parcial")).toBeDefined();

    // Erro do gateway contendo token sensível é sanitizado antes de renderizar no alerta.
    server.use(
      http.post(
        GATEWAY_URL,
        () =>
          sseStream([
            'id: 2\nevent: error\ndata: {"code":"AUTH","message":"Erro Bearer secretToken1234567890abcd","retryable":false}\n\n',
          ]).response,
      ),
    );
    await user.type(screen.getByLabelText("Mensagem para o agente"), "Outro{Enter}");
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/chave removida/)).toBeDefined();
    expect(alert.textContent).not.toContain("secretToken1234567890abcd");
    expect(screen.getAllByRole("article", { name: "Resposta do agente" })).toHaveLength(1);
  });

  it("marca hit/miss do cache em cada resposta e mede o tempo economizado contra as misses", () => {
    const answer = (id: string, cached: boolean, durationMs: number) => ({
      id,
      role: "assistant" as const,
      content: `Resposta ${id}`,
      timestamp: 1,
      metadata: { model: "m", cached, durationMs },
    });
    renderWithProviders(
      <ChatPanel initialMessages={[answer("a1", false, 3000), answer("a2", true, 200)]} />,
    );
    const [miss, hit] = screen.getAllByRole("article", { name: "Resposta do agente" });
    expect(within(miss as HTMLElement).getByText("Sem cache")).toBeDefined();
    expect(within(miss as HTMLElement).getByText("gerada em 3 s")).toBeDefined();
    expect(within(hit as HTMLElement).getByText("Cache")).toBeDefined();
    expect(within(hit as HTMLElement).getByText("2,8 s economizados")).toBeDefined();
    expect(screen.getByText(/Cache: 1 de 2 respostas · 2,8 s economizados/)).toBeDefined();
  });
});
