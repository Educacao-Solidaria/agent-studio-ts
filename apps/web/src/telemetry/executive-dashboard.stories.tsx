import type { Meta, StoryObj } from "@storybook/react-vite";
import { ExecutiveDashboard, type ExecutiveMetrics } from "./executive-dashboard.tsx";

const BASE: ExecutiveMetrics = {
  periodLabel: "Últimas 24h",
  totalRequests: 14_820,
  cacheHitRate: 0.44,
  costSavedUsd: 38.4,
  totalCostUsd: 61.6,
  p95LatencyMs: 580,
  avgTtftMs: 260,
  errorRate: 0.003,
  qualityScore: 0.91,
  services: [
    { name: "flow-gateway-go", role: "Gateway & SSE", status: "ok", p95Ms: 42 },
    { name: "semantic-cache-rs", role: "Cache Semântico SIMD", status: "ok", p95Ms: 6 },
    { name: "brain-router-py", role: "RAG Híbrido", status: "ok", p95Ms: 135 },
    { name: "agent-studio-ts", role: "Interface & Telemetria", status: "ok", p95Ms: 18 },
  ],
};

const meta = {
  title: "Telemetry/ExecutiveDashboard",
  component: ExecutiveDashboard,
  args: { metrics: BASE, className: "w-[56rem]" },
} satisfies Meta<typeof ExecutiveDashboard>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Ecossistema saudável dentro das metas de SLA e qualidade. */
export const Healthy: Story = {};

/** Cenário com serviço degradado, TTFT acima do SLA e qualidade abaixo da meta. */
export const Degraded: Story = {
  args: {
    metrics: {
      ...BASE,
      avgTtftMs: 920,
      errorRate: 0.018,
      qualityScore: 0.79,
      services: [
        { name: "flow-gateway-go", role: "Gateway & SSE", status: "ok", p95Ms: 55 },
        { name: "semantic-cache-rs", role: "Cache Semântico SIMD", status: "ok", p95Ms: 9 },
        { name: "brain-router-py", role: "RAG Híbrido", status: "degraded", p95Ms: 490 },
        { name: "agent-studio-ts", role: "Interface & Telemetria", status: "ok", p95Ms: 21 },
      ],
    },
  },
};
