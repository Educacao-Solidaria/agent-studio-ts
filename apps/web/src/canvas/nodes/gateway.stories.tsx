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
  id: "gateway",
  type: "gateway",
  position: { x: 0, y: 0 },
  state,
  data,
  ...extra,
});

function GatewayPreview({ node }: { node: StudioNode }) {
  return (
    <div className="h-52 w-96 rounded-md border bg-background">
      <ReactFlow nodes={[toFlowNode(node)]} {...STATIC} />
    </div>
  );
}

const meta = {
  title: "canvas/nodes/Gateway",
  component: GatewayPreview,
  args: {
    node: sample(
      "success",
      {
        model: "anthropic/claude-3.5-sonnet",
        temperature: 0.2,
        maxTokens: 2048,
        fallbackModels: ["openai/gpt-4o-mini"],
        stream: true,
        apiKeyRef: "cofre/openrouter",
      },
      { lastExecutionDurationMs: 840 },
    ),
  },
} satisfies Meta<typeof GatewayPreview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Configured: Story = {};
export const Unconfigured: Story = { args: { node: sample("idle", {}) } };
export const ErrorState: Story = {
  args: {
    node: sample(
      "error",
      {
        model: "openai/gpt-4o",
        temperature: 0,
        stream: false,
        apiKeyRef: "sk-or-v1-secret1234567890",
      },
      { error: "Chave da API inválida" },
    ),
  },
};
