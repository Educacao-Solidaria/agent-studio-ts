import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ChatMessage } from "../../../../src/types/domain.ts";
import { ChatPanel } from "./chat-panel.tsx";

const HISTORY: ChatMessage[] = [
  {
    id: "m1",
    role: "user",
    content: "Como configuro o cache semântico antes do gateway?",
    timestamp: 1_700_000_000_000,
  },
  {
    id: "m2",
    role: "assistant",
    content: `Ligue a saída do nó **Cache semântico** à entrada do nó **Gateway**.\n\n\`\`\`ts\nconst threshold = 0.88;\n\`\`\`\n\nConsulte também o [guia de configuração](/docs/cache).`,
    timestamp: 1_700_000_002_000,
    toolCalls: [
      { id: "tc1", type: "function", function: { name: "rag_search", arguments: '{"q":"cache"}' } },
    ],
    metadata: { model: "openrouter/mock-model", cached: true, ttftMs: 140, totalTokens: 48 },
  },
  {
    id: "m3",
    role: "tool",
    toolCallId: "tc1",
    content: '{"total_found":1,"hits":["doc-cache-1"]}',
    timestamp: 1_700_000_002_100,
  },
];

const meta = {
  title: "Chat/ChatPanel",
  component: ChatPanel,
  args: {
    className: "h-[34rem] w-[42rem]",
  },
} satisfies Meta<typeof ChatPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};
export const Conversation: Story = { args: { initialMessages: HISTORY } };
export const WithError: Story = {
  args: {
    initialMessages: HISTORY.slice(0, 1),
    initialError: "Gateway retornou 429 (rate limit). Tente novamente em instantes.",
  },
};
