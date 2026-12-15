import { screen, within } from "@testing-library/react";
import { http } from "msw";
import { describe, expect, it } from "vitest";
import { aggregateTraceMetrics, createExecutionSpan } from "../../../../src/types/telemetry.ts";
import { ChatPanel } from "../chat/chat-panel.tsx";
import { server } from "../mocks/node.ts";
import { setMediaQuery } from "../test/browser-mocks.ts";
import { renderWithProviders } from "../test/render.tsx";
import { EvalRadar } from "./eval-radar.tsx";
import { ExecutiveDashboard } from "./executive-dashboard.tsx";
import { HallucinationViewer } from "./hallucination-viewer.tsx";
import { QualityAlerts } from "./quality-alerts.tsx";
import { RequestHistoryTable } from "./request-history.tsx";
import { ResponseDiffViewer } from "./response-diff.tsx";
import { fromExecutionSpans, TraceWaterfall } from "./trace-waterfall.tsx";

const TRACEPARENT_RE = /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/;

describe("Observabilidade e Telemetria End-to-End (Fase 4)", () => {
  it("correlaciona traceparent, spans, métricas SSE, avaliação, alertas, diff e dashboard executivo", async () => {
    setMediaQuery("(prefers-reduced-motion: reduce)", true);
    const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
    const spanId = "00f067aa0ba902b7";
    const traceparent = `00-${traceId}-${spanId}-01`;
    expect(TRACEPARENT_RE.test(traceparent)).toBe(true);

    let capturedHeader: string | null = null;
    const sse = [
      'event: chunk\ndata: {"id":"c1","model":"openrouter/mock","delta_content":"Bolsas do ProUni.","is_last":false}\n\n',
      'event: metadata\ndata: {"ttft_ms":910,"total_duration_ms":1200,"prompt_tokens":12,"completion_tokens":24,"total_tokens":36,"cached":false,"model":"openrouter/mock"}\n\n',
      'event: done\ndata: {"finish_reason":"stop","total_tokens":36,"duration_ms":1200}\n\n',
    ].join("");
    server.use(
      http.post("http://gateway.test/v1/chat/completions", ({ request }) => {
        capturedHeader = request.headers.get("traceparent");
        return new Response(sse, { headers: { "Content-Type": "text/event-stream" } });
      }),
    );

    const execSpans = [
      createExecutionSpan({
        spanId: "gw",
        nodeId: "gateway.request",
        nodeType: "gateway",
        startTimeMs: 0,
        endTimeMs: 1200,
        status: "ok",
      }),
      createExecutionSpan({
        spanId: "cache",
        nodeId: "cache.lookup",
        nodeType: "cache",
        parentSpanId: "gw",
        startTimeMs: 10,
        endTimeMs: 35,
        status: "ok",
        cacheMetrics: { hit: false },
      }),
      createExecutionSpan({
        spanId: "rag",
        nodeId: "rag.retrieve",
        nodeType: "rag",
        parentSpanId: "gw",
        startTimeMs: 40,
        endTimeMs: 240,
        status: "ok",
      }),
      createExecutionSpan({
        spanId: "llm",
        nodeId: "openrouter.stream",
        nodeType: "custom",
        parentSpanId: "gw",
        startTimeMs: 250,
        endTimeMs: 1200,
        status: "ok",
        tokenMetrics: { promptTokens: 12, completionTokens: 24, totalTokens: 36 },
        costMetrics: { estimatedCostUsd: 0.002 },
      }),
    ];
    const agg = aggregateTraceMetrics(execSpans);
    expect(agg).toMatchObject({
      totalDurationMs: 1200,
      totalTokens: 36,
      totalEstimatedCostUsd: 0.002,
    });

    const { user } = renderWithProviders(
      <div className="grid gap-4">
        <ChatPanel endpoint="http://gateway.test/v1/chat/completions" headers={{ traceparent }} />
        <TraceWaterfall spans={fromExecutionSpans(execSpans)} traceId={traceId} />
        <EvalRadar
          axes={[
            { key: "faithfulness", label: "Fidelidade", score: 0.78 },
            { key: "relevance", label: "Relevância", score: 0.88 },
            { key: "groundedness", label: "Embasamento", score: 0.72 },
          ]}
        />
        <HallucinationViewer
          text="Bolsas do ProUni. Passagem gratuita."
          spans={[
            { id: "s1", start: 0, end: 17, supported: true },
            {
              id: "s2",
              start: 18,
              end: 36,
              supported: false,
              reason: "Sem fonte (sk-or-v1-0123456789abcdefghijkl).",
            },
          ]}
        />
        <QualityAlerts snapshot={{ accuracy: 0.78, ttftMs: 910, errorRate: 0.005 }} />
        <ResponseDiffViewer
          left={{ label: "Sem RAG", text: "Sem fonte.", latencyMs: 1200, tokens: 36, score: 0.6 }}
          right={{
            label: "Com RAG",
            text: "Bolsas do ProUni.",
            latencyMs: 320,
            tokens: 28,
            score: 0.91,
          }}
        />
        <RequestHistoryTable
          records={[
            {
              id: "r1",
              traceId,
              timestamp: 1_000,
              route: "/v1/chat/completions",
              model: "openrouter/mock",
              status: "ok",
              cached: false,
              latencyMs: 1200,
              tokens: 36,
            },
          ]}
        />
        <ExecutiveDashboard
          metrics={{
            totalRequests: 1,
            cacheHitRate: 0,
            costSavedUsd: 0,
            totalCostUsd: 0.002,
            p95LatencyMs: 1200,
            avgTtftMs: 910,
            errorRate: 0.005,
            qualityScore: 0.78,
            services: [{ name: "flow-gateway-go", role: "Gateway", status: "ok", p95Ms: 40 }],
          }}
        />
      </div>,
    );

    await user.type(screen.getByLabelText("Mensagem para o agente"), "ProUni?{Enter}");
    const bar = await screen.findByRole("status", { name: "Métricas do stream" });
    expect(capturedHeader).toBe(traceparent);
    expect(bar.textContent).toContain("24 tokens");

    expect(screen.getByLabelText("Detalhes do trecho").textContent).toContain("[chave removida]");
    expect(screen.getByText("Atenção SLA")).toBeDefined();
    expect(screen.getAllByRole("alert").length).toBeGreaterThanOrEqual(2);
    expect(
      within(screen.getByRole("table", { name: "Tabela de histórico de requisições" })).getByText(
        traceId,
      ),
    ).toBeDefined();
    expect(screen.getByText("-880 ms")).toBeDefined();
  });
});
