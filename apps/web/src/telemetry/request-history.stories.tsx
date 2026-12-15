import type { Meta, StoryObj } from "@storybook/react-vite";
import { RequestHistoryTable, type RequestRecord } from "./request-history.tsx";

const r = (
  id: string,
  traceId: string,
  sec: number,
  route: string,
  model: string,
  status: RequestRecord["status"],
  cached: boolean,
  latencyMs: number,
  tokens: number,
): RequestRecord => ({
  id,
  traceId,
  timestamp: Date.UTC(2026, 11, 15, 10, sec, 4),
  route,
  model,
  status,
  cached,
  latencyMs,
  tokens,
});

const RECORDS: RequestRecord[] = [
  r("1", "tr-9f1a", 12, "/v1/chat/completions", "openrouter/mock-model", "ok", true, 38, 142),
  r("2", "tr-9f1b", 13, "/api/v1/search", "rag-hybrid", "degraded", false, 285, 0),
  r("3", "tr-9f1c", 14, "/v1/chat/completions", "claude-3.5-haiku", "ok", false, 612, 410),
  r("4", "tr-9f1d", 15, "/v1/chat/completions", "gpt-4o-mini", "error", false, 940, 18),
  r("5", "tr-9f1e", 16, "/v1/chat/completions", "openrouter/mock-model", "ok", true, 41, 96),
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
