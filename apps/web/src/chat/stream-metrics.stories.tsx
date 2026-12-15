import type { Meta, StoryObj } from "@storybook/react-vite";
import { StreamMetricsBar } from "./stream-metrics.tsx";

const meta = {
  title: "Chat/StreamMetrics",
  component: StreamMetricsBar,
} satisfies Meta<typeof StreamMetricsBar>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Stream em andamento exibindo taxa ao vivo. */
export const Streaming: Story = {
  args: {
    state: { status: "streaming", tokens: 32, elapsedMs: 640, tps: 50 },
    now: () => 1640,
  },
};

/** Stream concluído com TPS final. */
export const Done: Story = {
  args: { state: { status: "done", tokens: 84, elapsedMs: 1400, tps: 60 } },
};

/** Stream interrompido antes do fim. */
export const Stopped: Story = {
  args: { state: { status: "stopped", tokens: 18, elapsedMs: 900, tps: 20 } },
};
