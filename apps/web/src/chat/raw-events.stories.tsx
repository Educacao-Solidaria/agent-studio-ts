import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { type RawEvent, RawEventLog, RawModeToggle } from "./raw-events.tsx";

const EVENTS: RawEvent[] = [
  {
    seq: 1,
    atMs: 0,
    event: {
      event: "chunk",
      id: "1",
      data: { id: "c1", model: "openrouter/mock-model", delta_content: "O ProUni", is_last: false },
    },
  },
  {
    seq: 2,
    atMs: 120,
    event: {
      event: "tool_call",
      id: "2",
      data: { index: 0, id: "tc1", name: "rag_search", arguments_delta: '{"q":"prouni"}' },
    },
  },
  {
    seq: 3,
    atMs: 340,
    event: {
      event: "metadata",
      id: "3",
      data: {
        ttft_ms: 120,
        total_duration_ms: 340,
        prompt_tokens: 14,
        completion_tokens: 8,
        total_tokens: 22,
        cached: false,
        model: "openrouter/mock-model",
      },
    },
  },
  {
    seq: 4,
    atMs: 341,
    event: {
      event: "error",
      id: "4",
      data: { code: "rate_limited", message: "Limite", retryable: true },
    },
  },
  {
    seq: 5,
    atMs: 342,
    event: {
      event: "done",
      id: "5",
      data: { finish_reason: "stop", total_tokens: 22, duration_ms: 342 },
    },
  },
];

const meta = {
  title: "Chat/RawEvents",
  component: RawEventLog,
  args: { events: EVENTS, className: "h-[34rem] w-[40rem] p-3" },
} satisfies Meta<typeof RawEventLog>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Um bloco JSON por evento SSE, com tipo, id e tempo desde o primeiro. */
export const Events: Story = {};

/** Antes da primeira mensagem. */
export const Empty: Story = { args: { events: [] } };

/** O botão do cabeçalho do chat: ligado mostra o JSON, desligado a conversa. */
export const Toggle: Story = {
  render: function Render(args) {
    const [raw, setRaw] = useState(true);
    return (
      <div className="grid w-[40rem] gap-2">
        <RawModeToggle raw={raw} onChange={setRaw} />
        {raw ? <RawEventLog {...args} /> : <p className="text-sm">Visualização amigável</p>}
      </div>
    );
  },
};
