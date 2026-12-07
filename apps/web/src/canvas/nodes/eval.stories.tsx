import type { Meta, StoryObj } from "@storybook/react-vite";
import { ReactFlow } from "@xyflow/react";
import type { NodeExecutionState, StudioNode } from "../domain.ts";
import { FIT_VIEW, toFlowNode } from "../flow.ts";
import { nodeTypes } from "../node-types.ts";

const STATIC = {
  nodeTypes,
  fitView: true,
  fitViewOptions: FIT_VIEW,
  nodesDraggable: false,
  nodesConnectable: false,
  elementsSelectable: false,
  panOnDrag: false,
  zoomOnScroll: false,
  zoomOnPinch: false,
  zoomOnDoubleClick: false,
};

const sample = (
  state: NodeExecutionState,
  data: Record<string, unknown>,
  extra = {},
): StudioNode => ({
  id: "eval",
  type: "eval",
  position: { x: 0, y: 0 },
  state,
  data,
  ...extra,
});

function EvalPreview({ node }: { node: StudioNode }) {
  return (
    <div className="h-52 w-96 rounded-md border bg-background">
      <ReactFlow nodes={[toFlowNode(node)]} {...STATIC} />
    </div>
  );
}

const meta = {
  title: "canvas/nodes/Eval",
  component: EvalPreview,
  args: {
    node: sample(
      "success",
      {
        metrics: ["faithfulness", "relevance", "latency"],
        minPassScore: 0.8,
        scores: { faithfulness: 0.94, relevance: 0.88, latencyMs: 145 },
      },
      { lastExecutionDurationMs: 210 },
    ),
  },
} satisfies Meta<typeof EvalPreview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EvaluatedPass: Story = {};
export const BelowThreshold: Story = {
  args: {
    node: sample("success", {
      metrics: ["faithfulness", "relevance"],
      minPassScore: 0.85,
      evalMetrics: { faithfulness: 0.62, relevance: 0.71 },
    }),
  },
};
export const ErrorState: Story = {
  args: {
    node: sample(
      "error",
      { metrics: ["faithfulness", "relevance"], minPassScore: 0.8 },
      { error: "Falha ao calcular fidelidade" },
    ),
  },
};
