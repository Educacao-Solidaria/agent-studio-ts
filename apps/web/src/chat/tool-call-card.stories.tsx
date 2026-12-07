import type { Meta, StoryObj } from "@storybook/react-vite";
import { ToolCallCard } from "./tool-call-card.tsx";

const meta = {
  title: "Chat/ToolCallCard",
  component: ToolCallCard,
  decorators: [(Story) => <div className="w-[34rem] p-2">{Story()}</div>],
  args: { id: "tc-1", name: "rag_search", arguments: { query: "prazo inscricao fies", top_k: 5 } },
} satisfies Meta<typeof ToolCallCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Collapsed: Story = {
  args: {
    status: "success",
    durationMs: 142,
    result: { total_found: 2, hits: ["doc-edital-2026"] },
  },
};
export const ExpandedSuccess: Story = {
  args: {
    status: "success",
    durationMs: 142,
    defaultExpanded: true,
    result: { total_found: 2, hits: [{ id: "doc-edital-2026", score: 0.94 }] },
  },
};
export const Running: Story = {
  args: { status: "running", defaultExpanded: true, arguments: '{"query":"fies' },
};
export const WithError: Story = {
  args: {
    name: "dispatch_llm",
    status: "error",
    durationMs: 88,
    defaultExpanded: true,
    arguments: { model: "openai/gpt-4o-mini", api_key: "sk-or-v1-secret12345678901234567890" },
    error: "401 Unauthorized: Bearer secretToken1234567890abcd",
  },
};
