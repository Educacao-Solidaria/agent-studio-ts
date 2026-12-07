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
  id: "cache",
  type: "cache",
  position: { x: 0, y: 0 },
  state,
  data,
  ...extra,
});

function CachePreview({ node }: { node: StudioNode }) {
  return (
    <div className="h-52 w-96 rounded-md border bg-background">
      <ReactFlow nodes={[toFlowNode(node)]} {...STATIC} />
    </div>
  );
}

const meta = {
  title: "canvas/nodes/Cache",
  component: CachePreview,
  args: {
    node: sample(
      "success",
      {
        similarityThreshold: 0.88,
        evictPolicy: "lru",
        ttlSeconds: 1800,
        hits: 18,
        misses: 2,
        cacheMetrics: { hit: true, similarityScore: 0.94 },
      },
      { lastExecutionDurationMs: 18 },
    ),
  },
} satisfies Meta<typeof CachePreview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const HitRate: Story = {};
export const BypassActive: Story = {
  args: {
    node: sample("idle", {
      similarityThreshold: 0.85,
      evictPolicy: "fifo",
      ttlSeconds: 3600,
      bypass: true,
    }),
  },
};
export const ErrorState: Story = {
  args: {
    node: sample(
      "error",
      { similarityThreshold: 0.9, evictPolicy: "lfu", hits: 4, misses: 6 },
      { error: "Índice vetorial indisponível" },
    ),
  },
};
