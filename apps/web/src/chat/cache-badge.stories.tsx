import type { Meta, StoryObj } from "@storybook/react-vite";
import { CacheBadge, CacheSavingsSummary } from "./cache-badge.tsx";

const meta = {
  title: "Chat/CacheBadge",
  component: CacheBadge,
  args: { outcome: { status: "hit", durationMs: 42, savedMs: 2350 } },
} satisfies Meta<typeof CacheBadge>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Servida pelo cache: destaque verde com o tempo economizado frente às respostas geradas. */
export const HitWithSavings: Story = {};

/** Hit sem nenhuma resposta gerada para comparar: mostra só a duração do cache. */
export const HitWithoutBaseline: Story = { args: { outcome: { status: "hit", durationMs: 42 } } };

/** Gerada pelo modelo: selo neutro com a duração. */
export const Miss: Story = { args: { outcome: { status: "miss", durationMs: 1830 } } };

/** Resumo do rodapé do chat. */
export const Summary: Story = {
  render: () => <CacheSavingsSummary summary={{ hits: 3, total: 7, savedMs: 6420 }} />,
};
