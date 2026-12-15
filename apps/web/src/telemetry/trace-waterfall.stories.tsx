import type { Meta, StoryObj } from "@storybook/react-vite";
import { type TraceSpan, TraceWaterfall } from "./trace-waterfall.tsx";

const OK_SPANS: TraceSpan[] = [
  {
    spanId: "gw",
    name: "gateway.request",
    service: "gateway",
    startTimeMs: 0,
    endTimeMs: 420,
    status: "ok",
    attributes: { route: "/v1/chat/completions" },
  },
  {
    spanId: "cache",
    name: "cache.lookup",
    service: "cache",
    parentSpanId: "gw",
    startTimeMs: 12,
    endTimeMs: 36,
    status: "ok",
    attributes: { hit: false, dimension: 384 },
  },
  {
    spanId: "rag",
    name: "rag.retrieve",
    service: "rag",
    parentSpanId: "gw",
    startTimeMs: 42,
    endTimeMs: 142,
    status: "ok",
    attributes: { top_k: 5, chunks: 3 },
  },
  {
    spanId: "llm",
    name: "openrouter.stream",
    service: "llm",
    parentSpanId: "gw",
    startTimeMs: 150,
    endTimeMs: 420,
    status: "ok",
    attributes: { model: "openrouter/mock-model", ttft_ms: 85 },
  },
];

const ERROR_SPANS: TraceSpan[] = [
  {
    spanId: "gw",
    name: "gateway.request",
    service: "gateway",
    startTimeMs: 0,
    endTimeMs: 310,
    status: "error",
  },
  {
    spanId: "rag",
    name: "rag.retrieve",
    service: "rag",
    parentSpanId: "gw",
    startTimeMs: 15,
    endTimeMs: 135,
    status: "degraded",
    attributes: { fallback: "lexical" },
  },
  {
    spanId: "llm",
    name: "openrouter.stream",
    service: "llm",
    parentSpanId: "gw",
    startTimeMs: 140,
    endTimeMs: 310,
    status: "error",
    attributes: { code: "rate_limited" },
  },
];

const meta = {
  title: "Telemetry/TraceWaterfall",
  component: TraceWaterfall,
  args: { spans: OK_SPANS, traceId: "tr-9f2a", className: "w-[48rem]" },
} satisfies Meta<typeof TraceWaterfall>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Trace completo com spans filhos proporcionais. */
export const Default: Story = {};

/** Trace com span degradado e erro. */
export const WithError: Story = { args: { spans: ERROR_SPANS, traceId: "tr-err-1" } };

/** Estado vazio sem spans. */
export const Empty: Story = { args: { spans: [], traceId: undefined } };
