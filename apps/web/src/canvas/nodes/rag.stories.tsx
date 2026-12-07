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
  id: "rag",
  type: "rag",
  position: { x: 0, y: 0 },
  state,
  data,
  ...extra,
});

function RagPreview({ node }: { node: StudioNode }) {
  return (
    <div className="h-52 w-96 rounded-md border bg-background">
      <ReactFlow nodes={[toFlowNode(node)]} {...STATIC} />
    </div>
  );
}

const meta = {
  title: "canvas/nodes/Rag",
  component: RagPreview,
  args: {
    node: sample(
      "success",
      {
        collectionName: "legislacao-fies",
        collections: ["edital-prouni", "faq-bolsas"],
        topK: 8,
        minScore: 0.72,
        searchMode: "hybrid",
        rrfK: 60,
        rerank: true,
        rerankTopN: 4,
      },
      { lastExecutionDurationMs: 142 },
    ),
  },
} satisfies Meta<typeof RagPreview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const HybridConfigured: Story = {};
export const Unconfigured: Story = { args: { node: sample("idle", {}) } };
export const ErrorState: Story = {
  args: {
    node: sample(
      "error",
      { collectionName: "documentos", searchMode: "dense", topK: 5, rerank: false },
      { error: "Coleção não encontrada" },
    ),
  },
};
