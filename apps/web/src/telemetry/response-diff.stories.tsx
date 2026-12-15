import type { Meta, StoryObj } from "@storybook/react-vite";
import { ResponseDiffViewer } from "./response-diff.tsx";

const LEFT = {
  label: "Sem Cache / RAG",
  text: "O ProUni concede bolsas de estudo.\nVerifique os prazos no portal.",
  latencyMs: 640,
  tokens: 42,
  score: 0.68,
};

const RIGHT = {
  label: "Com Cache / RAG",
  text: "O ProUni concede bolsas de estudo.\nBolsas integrais (100%) e parciais (50%) exigem nota >= 450 no Enem.\nFonte: guia-prouni.md",
  latencyMs: 120,
  tokens: 58,
  score: 0.92,
};

const meta = {
  title: "Telemetry/ResponseDiffViewer",
  component: ResponseDiffViewer,
  args: { left: LEFT, right: RIGHT, className: "w-[52rem]" },
} satisfies Meta<typeof ResponseDiffViewer>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Comparação lado a lado com deltas de latência, tokens e score. */
export const Default: Story = {};

/** Visualização em diff unificado. */
export const Unified: Story = { args: { defaultMode: "unified" } };

/** Estado vazio sem respostas. */
export const Empty: Story = {
  args: { left: { label: "Sem RAG", text: "" }, right: { label: "Com RAG", text: "" } },
};
