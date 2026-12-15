import type { Meta, StoryObj } from "@storybook/react-vite";
import { QualityAlerts } from "./quality-alerts.tsx";

const meta = {
  title: "Telemetry/QualityAlerts",
  component: QualityAlerts,
  args: {
    snapshot: { accuracy: 0.69, relevance: 0.81, faithfulness: 0.9, ttftMs: 940, errorRate: 0.005 },
    className: "w-[42rem]",
  },
} satisfies Meta<typeof QualityAlerts>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Alertas ativos de acurácia crítica, relevância e TTFT acima do SLA. */
export const WithAlerts: Story = {};

/** Todas as métricas dentro da meta. */
export const Healthy: Story = {
  args: {
    snapshot: {
      accuracy: 0.92,
      relevance: 0.89,
      faithfulness: 0.94,
      ttftMs: 320,
      errorRate: 0.002,
    },
  },
};
