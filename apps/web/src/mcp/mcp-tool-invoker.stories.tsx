import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  extractToolParameters,
  type McpDiscoverySnapshot,
  type McpToolCatalog,
} from "../../../../src/mcp/discovery.ts";
import { McpToolInvoker } from "../../../../src/mcp/invoker.ts";
import { McpRpcClient } from "../../../../src/mcp/mcpClient.ts";
import { MockMcpTransport } from "../../../../src/mcp/transport.ts";
import { McpToolInvokerPanel } from "./mcp-tool-invoker.tsx";

const SCHEMA = {
  type: "object",
  required: ["query"],
  properties: {
    query: { type: "string", description: "Consulta." },
    top_k: { type: "integer", minimum: 1, maximum: 50, default: 5 },
  },
};
const TOOL = {
  name: "retrieve_knowledge",
  description: "Busca híbrida RAG.",
  inputSchema: SCHEMA,
  parameters: extractToolParameters(SCHEMA),
  requiredParams: ["query"],
  discoveredAt: 1,
};
const SNAP: McpDiscoverySnapshot = {
  status: "ready",
  tools: [TOOL],
  lastUpdatedAt: 1,
  error: null,
};
const CATALOG = {
  snapshot: () => SNAP,
  subscribe: () => () => {},
  search: () => SNAP.tools,
} as unknown as McpToolCatalog;
const meta = {
  title: "mcp/McpToolInvokerPanel",
  component: McpToolInvokerPanel,
  decorators: [(S) => <div className="max-w-xl p-4">{S()}</div>],
} satisfies Meta<typeof McpToolInvokerPanel>;
export default meta;
export const WithGatewaySchema: StoryObj<typeof meta> = {
  args: {
    catalog: CATALOG,
    invoker: new McpToolInvoker(
      new McpRpcClient(new MockMcpTransport(), { autoInitialize: false }),
    ),
  },
};
