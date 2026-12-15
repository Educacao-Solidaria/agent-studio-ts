import type { Meta, StoryObj } from "@storybook/react-vite";
import { RequestHistoryTable, type RequestRecord } from "./request-history.tsx";

const RECORDS: RequestRecord[] = [
  {
    id: "1",
    traceId: "tr-9f1a",
    timestamp: Date.UTC(2026, 11, 15, 10, 12, 4),
    route: "/v1/chat/completions",
    model: "openrouter/mock-model",
    status: "ok",
    cached: true,
    latencyMs: 38,
    tokens: 142,
  },
  {
    id: "2",
    traceId: "tr-9f1b",
    timestamp: Date.UTC(2026, 11, 15, 10, 13, 18),
    route: "/api/v1/search",
    model: "rag-hybrid",
    status: "degraded",
    cached: false,
    latencyMs: 285,
    tokens: 0,
  },
  {
    id: "3",
    traceId: "tr-9f1c",
    timestamp: Date.UTC(2026, 11, 15, 10, 14, 42),
    route: "/v1/chat/completions",
    model: "claude-3.5-haiku",
    status: "ok",
    cached: false,
    latencyMs: 612,
    tokens: 410,
  },
  {
    id: "4",
    traceId: "tr-9f1d",
    timestamp: Date.UTC(2026, 11, 15, 10, 15, 9),
    route: "/v1/chat/completions",
    model: "gpt-4o-mini",
    status: "error",
    cached: false,
    latencyMs: 940,
    tokens: 18,
  },
  {
    id: "5",
    traceId: "tr-9f1e",
    timestamp: Date.UTC(2026, 11, 15, 10, 16, 51),
    route: "/v1/chat/completions",
    model: "openrouter/mock-model",
    status: "ok",
    cached: true,
    latencyMs: 41,
    tokens: 96,
  },
];

const meta = {
  title: "Telemetry/RequestHistoryTable",
  component: RequestHistoryTable,
  args: { records: RECORDS, pageSize: 4, className: "w-[56rem]" },
} satisfies Meta<typeof RequestHistoryTable>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Tabela paginada com filtros de status, cache e modelo. */
export const Default: Story = {};

/** Estado vazio sem requisições. */
export const Empty: Story = { args: { records: [] } };
