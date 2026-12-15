import type { Meta, StoryObj } from "@storybook/react-vite";
import { ThreadManager } from "./thread-manager.tsx";
import { STORAGE_KEY, type ThreadsState } from "./threads.ts";

const SAVED: ThreadsState = {
  activeId: "t1",
  threads: [
    {
      id: "t1",
      title: "Como funciona o ProUni?",
      messages: [
        { id: "m1", role: "user", content: "Como funciona o ProUni?", timestamp: 1 },
        { id: "m2", role: "assistant", content: "Bolsas em faculdades privadas.", timestamp: 2 },
      ],
    },
    { id: "t2", title: "Teste de cache semântico", messages: [] },
  ],
};

/** Storage em memória por story: o catálogo nunca lê nem escreve o `localStorage` real. */
const memory = (state?: ThreadsState) => {
  const data = new Map(state ? [[STORAGE_KEY, JSON.stringify(state)]] : []);
  return { getItem: (k: string) => data.get(k) ?? null, setItem: data.set.bind(data) };
};

const meta = {
  title: "Chat/ThreadManager",
  component: ThreadManager,
  args: { className: "h-[34rem] w-[60rem]" },
} satisfies Meta<typeof ThreadManager>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Primeira visita: uma conversa vazia. */
export const Empty: Story = { render: (args) => <ThreadManager {...args} storage={memory()} /> };

/** Conversas salvas localmente, com a primeira ativa. */
export const WithThreads: Story = {
  render: (args) => <ThreadManager {...args} storage={memory(SAVED)} />,
};
