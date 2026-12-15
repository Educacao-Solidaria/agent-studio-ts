import type { Meta, StoryObj } from "@storybook/react-vite";
import { EvalRadar, type EvalRadarAxis } from "./eval-radar.tsx";

const GOOD_AXES: EvalRadarAxis[] = [
  { key: "faithfulness", label: "Fidelidade", score: 0.92, baseline: 0.84 },
  { key: "relevance", label: "Relevância", score: 0.89, baseline: 0.85 },
  { key: "precision", label: "Precisão de contexto", score: 0.84, baseline: 0.8 },
  { key: "recall", label: "Cobertura de contexto", score: 0.91, baseline: 0.82 },
  { key: "groundedness", label: "Embasamento", score: 0.94, baseline: 0.87 },
];

const LOW_AXES: EvalRadarAxis[] = [
  { key: "faithfulness", label: "Fidelidade", score: 0.64 },
  { key: "relevance", label: "Relevância", score: 0.72 },
  { key: "precision", label: "Precisão de contexto", score: 0.58 },
  { key: "recall", label: "Cobertura de contexto", score: 0.69 },
  { key: "groundedness", label: "Embasamento", score: 0.61 },
];

const meta = {
  title: "Telemetry/EvalRadar",
  component: EvalRadar,
  args: { axes: GOOD_AXES, target: 0.85, className: "w-[44rem]" },
} satisfies Meta<typeof EvalRadar>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Métricas acima da meta com sobreposição de referência. */
export const Default: Story = {};

/** Métricas abaixo da meta sem série de referência. */
export const BelowTarget: Story = { args: { axes: LOW_AXES } };

/** Menos de 3 métricas. */
export const InsufficientAxes: Story = { args: { axes: GOOD_AXES.slice(0, 2) } };
