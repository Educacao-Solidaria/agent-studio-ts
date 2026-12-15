import { act, renderHook, screen } from "@testing-library/react";
import { http } from "msw";
import { describe, expect, it } from "vitest";
import type { SSEEvent } from "../../../../src/types/sse.ts";
import { server } from "../mocks/node.ts";
import { setMediaQuery } from "../test/browser-mocks.ts";
import { renderWithProviders } from "../test/render.tsx";
import { ChatPanel } from "./chat-panel.tsx";
import { computeTps, StreamMetricsBar, useStreamMetrics } from "./stream-metrics.tsx";

const chunk = (delta_content: string): SSEEvent => ({
  event: "chunk",
  data: { id: "c1", model: "m", delta_content, is_last: false },
});

describe("computeTps & useStreamMetrics", () => {
  it("calcula TPS de forma segura e mede chunks, metadata e done", () => {
    expect(computeTps(0, 1000)).toBe(0);
    expect(computeTps(10, 0)).toBe(0);
    expect(computeTps(50, 500)).toBe(100);

    let t = 1_000;
    const { result } = renderHook(() => useStreamMetrics(() => t));
    let run!: ReturnType<typeof result.current.start>;
    act(() => {
      run = result.current.start();
    });
    expect(result.current.state.status).toBe("streaming");

    t = 1_100;
    act(() => run.observe(chunk("12345678"))); // 2 tokens estimados, ttft = 100 ms
    expect(result.current.state.ttftMs).toBe(100);
    expect(result.current.state.tokens).toBe(2);

    t = 1_600;
    act(() =>
      run.observe({
        event: "metadata",
        data: {
          ttft_ms: 95,
          total_duration_ms: 500,
          prompt_tokens: 10,
          completion_tokens: 25,
          total_tokens: 35,
          cached: false,
          model: "m",
        },
      }),
    );
    expect(result.current.state.tps).toBe(50);

    act(() =>
      run.observe({
        event: "done",
        data: { finish_reason: "stop", total_tokens: 35, duration_ms: 500 },
      }),
    );
    expect(result.current.state).toMatchObject({
      status: "done",
      tokens: 25,
      elapsedMs: 500,
      tps: 50,
    });
  });

  it("congela métricas ao parar e ignora eventos de envio antigo", () => {
    let t = 100;
    const { result } = renderHook(() => useStreamMetrics(() => t));
    let first!: ReturnType<typeof result.current.start>;
    act(() => {
      first = result.current.start();
      result.current.start();
    });
    t = 300;
    act(() => first.observe(chunk("ignorado")));
    expect(result.current.state.tokens).toBe(0);

    act(() => result.current.state.status === "streaming" && first.stop());
    expect(result.current.state.status).toBe("streaming");
  });
});

describe("StreamMetricsBar & ChatPanel", () => {
  it("não renderiza quando idle e exibe TPS formatado quando concluído", () => {
    const { rerender } = renderWithProviders(
      <StreamMetricsBar state={{ status: "idle", tokens: 0, elapsedMs: 0, tps: 0 }} />,
    );
    expect(screen.queryByRole("status", { name: "Métricas do stream" })).toBeNull();

    rerender(<StreamMetricsBar state={{ status: "done", tokens: 40, elapsedMs: 800, tps: 50 }} />);
    const bar = screen.getByRole("status", { name: "Métricas do stream" });
    expect(bar.textContent).toContain("Concluído");
    expect(bar.textContent).toContain("50,0 tok/s");
    expect(bar.textContent).toContain("40 tokens");
  });

  it("atualiza métricas em tempo real durante stream SSE no ChatPanel", async () => {
    setMediaQuery("(prefers-reduced-motion: reduce)", true);
    const sse = [
      'event: chunk\ndata: {"id":"c1","model":"m","delta_content":"Olá mundo","is_last":false}\n\n',
      'event: metadata\ndata: {"ttft_ms":50,"total_duration_ms":250,"prompt_tokens":5,"completion_tokens":10,"total_tokens":15,"cached":false,"model":"m"}\n\n',
      'event: done\ndata: {"finish_reason":"stop","total_tokens":15,"duration_ms":250}\n\n',
    ].join("");
    server.use(
      http.post(
        "http://gateway.test/v1/chat/completions",
        () => new Response(sse, { headers: { "Content-Type": "text/event-stream" } }),
      ),
    );
    const { user } = renderWithProviders(
      <ChatPanel endpoint="http://gateway.test/v1/chat/completions" />,
    );
    await user.type(screen.getByLabelText("Mensagem para o agente"), "Oi{Enter}");
    const bar = await screen.findByRole("status", { name: "Métricas do stream" });
    expect(bar.textContent).toContain("40,0 tok/s");
    expect(bar.textContent).toContain("10 tokens");
  });
});
