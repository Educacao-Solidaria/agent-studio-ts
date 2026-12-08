import type { Meta, StoryObj } from "@storybook/react-vite";
import { ThreadManager } from "./thread-manager.tsx";
import { STORAGE_KEY, type ThreadsState } from "./threads.ts";

const SAVED: ThreadsState = {
  activeId: "t1",
  threads: [
    {
      id: "t1",
      title: "Como funciona o ProUni?",
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_003_000,
      messages: [
        {
          id: "m1",
          role: "user",
          content: "Como funciona o ProUni?",
          timestamp: 1_700_000_000_000,
        },
        {
          id: "m2",
          role: "assistant",
          content: "O ProUni concede bolsas integrais e parciais em faculdades privadas.",
          timestamp: 1_700_000_003_000,
          metadata: { model: "openrouter/mock-model", cached: false, durationMs: 2400 },
        },
      ],
    },
    {
      id: "t2",
      title: "Teste de cache semântico",
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      messages: [
        { id: "m3", role: "user", content: "Prazo do FIES?", timestamp: 1_700_000_000_000 },
      ],
    },
    { id: "t3", title: "Nova conversa", createdAt: 1, updatedAt: 1, messages: [] },
  ],
};

/** Storage em memória por story: o catálogo nunca lê nem escreve o `localStorage` real. */
const memory = (state?: ThreadsState) => {
  const data: Record<string, string> = state ? { [STORAGE_KEY]: JSON.stringify(state) } : {};
  return {
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => void (data[k] = v),
  };
};

let seq = 0;
const meta = {
  title: "Chat/ThreadManager",
  component: ThreadManager,
  args: { className: "h-[34rem] w-[60rem]", createId: () => `story-${++seq}`, now: () => 1 },
} satisfies Meta<typeof ThreadManager>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Primeira visita: uma conversa vazia. */
export const Empty: Story = { render: (args) => <ThreadManager {...args} storage={memory()} /> };

/** Conversas salvas localmente, com a primeira ativa. */
export const WithThreads: Story = {
  render: (args) => <ThreadManager {...args} storage={memory(SAVED)} />,
};
