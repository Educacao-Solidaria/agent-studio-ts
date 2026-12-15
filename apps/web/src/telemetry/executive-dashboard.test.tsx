import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../test/render.tsx";
import {
  ExecutiveDashboard,
  type ExecutiveMetrics,
  summarizeExecutive,
} from "./executive-dashboard.tsx";

const HEALTHY: ExecutiveMetrics = {
  periodLabel: "Últimas 24h",
  totalRequests: 12_400,
  cacheHitRate: 0.42,
  costSavedUsd: 30,
  totalCostUsd: 70,
  p95LatencyMs: 610,
  avgTtftMs: 280,
  errorRate: 0.004,
  qualityScore: 0.91,
  services: [
    { name: "flow-gateway-go", role: "Gateway & SSE", status: "ok", p95Ms: 45 },
    { name: "semantic-cache-rs", role: "Cache Semântico SIMD", status: "ok", p95Ms: 8 },
    { name: "brain-router-py", role: "RAG Híbrido", status: "ok", p95Ms: 140 },
  ],
};

describe("summarizeExecutive", () => {
  it("calcula economia líquida, serviços saudáveis e status de SLA", () => {
    expect(summarizeExecutive(HEALTHY)).toEqual({
      netSavingsPct: 0.3,
      healthyServices: 3,
      slaHealthy: true,
    });
    expect(summarizeExecutive({ ...HEALTHY, avgTtftMs: 920 }).slaHealthy).toBe(false);
    expect(summarizeExecutive({ ...HEALTHY, errorRate: 0.02 }).slaHealthy).toBe(false);
  });
});

describe("ExecutiveDashboard", () => {
  it("renderiza indicadores executivos e saúde dos serviços", () => {
    renderWithProviders(<ExecutiveDashboard metrics={HEALTHY} />);
    expect(screen.getByText("SLA Saudável")).toBeDefined();
    expect(screen.getByText("3/3 serviços ativos")).toBeDefined();
    expect(screen.getByText("Na meta")).toBeDefined();

    const svcs = screen.getByRole("list", { name: "Saúde dos serviços" });
    expect(within(svcs).getAllByText("Operacional")).toHaveLength(3);
  });

  it("sinaliza atenção de SLA e qualidade abaixo da meta quando degradado", () => {
    renderWithProviders(
      <ExecutiveDashboard
        metrics={{
          ...HEALTHY,
          avgTtftMs: 950,
          qualityScore: 0.78,
          services: [
            ...HEALTHY.services.slice(0, 1),
            { name: "brain-router-py", role: "RAG Híbrido", status: "degraded", p95Ms: 520 },
          ],
        }}
      />,
    );
    expect(screen.getByText("Atenção SLA")).toBeDefined();
    expect(screen.getByText("Abaixo")).toBeDefined();
    expect(screen.getByText("Degradado")).toBeDefined();
  });
});
