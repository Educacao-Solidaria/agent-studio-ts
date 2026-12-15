import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../test/render.tsx";
import {
  buildWaterfallLayout,
  fromExecutionSpans,
  type TraceSpan,
  TraceWaterfall,
} from "./trace-waterfall.tsx";

const SPANS: TraceSpan[] = [
  {
    spanId: "s-gw",
    name: "gateway.request",
    service: "gateway",
    startTimeMs: 1000,
    endTimeMs: 1500,
    status: "ok",
    attributes: { route: "/v1/chat/completions" },
  },
  {
    spanId: "s-cache",
    name: "cache.lookup",
    service: "cache",
    parentSpanId: "s-gw",
    startTimeMs: 1010,
    endTimeMs: 1040,
    status: "ok",
    attributes: { hit: false },
  },
  {
    spanId: "s-rag",
    name: "rag.retrieve",
    service: "rag",
    parentSpanId: "s-gw",
    startTimeMs: 1045,
    endTimeMs: 1195,
    status: "degraded",
    attributes: { top_k: 5 },
  },
  {
    spanId: "s-llm",
    name: "llm.stream",
    service: "llm",
    parentSpanId: "s-gw",
    startTimeMs: 1200,
    endTimeMs: 1500,
    status: "error",
    attributes: { api_key: "sk-or-v1-0123456789abcdefghijkl" },
  },
];

describe("buildWaterfallLayout & fromExecutionSpans", () => {
  it("calcula árvore pai-filho, offsets proporcionais e converte NodeExecutionSpan", () => {
    const layout = buildWaterfallLayout(SPANS);
    expect(layout.totalDurationMs).toBe(500);
    expect(
      layout.rows.map((r) => [
        r.span.spanId,
        r.depth,
        r.offsetMs,
        r.durationMs,
        r.offsetPct,
        r.widthPct,
      ]),
    ).toEqual([
      ["s-gw", 0, 0, 500, 0, 100],
      ["s-cache", 1, 10, 30, 2, 6],
      ["s-rag", 1, 45, 150, 9, 30],
      ["s-llm", 1, 200, 300, 40, 60],
    ]);
    expect(
      fromExecutionSpans([
        {
          spanId: "1",
          nodeId: "gw",
          nodeType: "gateway",
          startTimeMs: 0,
          endTimeMs: 50,
          durationMs: 50,
          status: "ok",
        },
      ])[0],
    ).toMatchObject({
      spanId: "1",
      service: "gateway",
      status: "ok",
    });
  });
});

describe("TraceWaterfall", () => {
  it("exibe spans hierárquicos, seleciona detalhe com redação de segredos e filtra por status", async () => {
    const { user } = renderWithProviders(<TraceWaterfall spans={SPANS} traceId="tr-01" />);
    const list = screen.getByRole("list", { name: "Spans do trace" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);

    const detail = screen.getByLabelText("Detalhes do span");
    expect(detail.textContent).toContain("gateway.request");

    await user.click(within(list).getByRole("button", { name: /llm\.stream/ }));
    expect(detail.textContent).toContain("[chave removida]");
    expect(detail.textContent).not.toContain("sk-or-v1");

    await user.selectOptions(screen.getByLabelText("Filtrar spans por status"), "error");
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
  });

  it("exibe estado vazio quando não há spans", () => {
    renderWithProviders(<TraceWaterfall spans={[]} />);
    expect(screen.getByText(/Nenhum span registrado neste trace/)).toBeDefined();
  });
});
