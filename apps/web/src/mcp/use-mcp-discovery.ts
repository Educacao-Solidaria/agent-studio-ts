import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { McpTransport } from "../../../../src/mcp/client.ts";
import {
  createMcpDiscovery,
  type McpDiscoverySnapshot,
  type McpToolCatalog,
  type McpToolCatalogEntry,
} from "../../../../src/mcp/discovery.ts";
import type { McpClientOptions, McpRpcClient } from "../../../../src/mcp/mcpClient.ts";
import { SseMcpTransport, type SseTransportOptions } from "./sse-transport.ts";
import { connectMcp } from "./transport-fallback.ts";
import type { WebSocketTransportOptions } from "./websocket-transport.ts";

export type McpUrls = Parameters<typeof connectMcp>[2];

export interface McpDiscoveryConnectionOptions {
  sse?: SseTransportOptions;
  websocket?: WebSocketTransportOptions;
  client?: McpClientOptions;
  stallMs?: number;
  /** Permite injetar transporte customizado em testes mantendo o mesmo fluxo de discovery. */
  transport?: McpTransport;
}

class GatewayFallbackTransport implements McpTransport {
  #active?: McpTransport;
  readonly #onMsg: Array<(data: unknown) => void> = [];
  readonly #onErr: Array<(err: Error) => void> = [];
  constructor(
    private readonly urls: McpUrls,
    private readonly options: McpDiscoveryConnectionOptions = {},
  ) {}

  onMessage(h: (data: unknown) => void) {
    this.#onMsg.push(h);
    this.#active?.onMessage(h);
  }
  onError(h: (err: Error) => void) {
    this.#onErr.push(h);
    this.#active?.onError(h);
  }
  async connect(): Promise<void> {
    const bind = <T extends McpTransport>(t: T): T => {
      for (const h of this.#onMsg) t.onMessage(h);
      for (const h of this.#onErr) t.onError(h);
      return t;
    };
    const sse = bind(new SseMcpTransport(this.options.sse));
    this.#active = await connectMcp(
      sse,
      async () => {
        const { WebSocketTransport } = await import("./websocket-transport.ts");
        return bind(new WebSocketTransport(this.options.websocket));
      },
      this.urls,
      this.options.stallMs,
    );
  }
  async disconnect() {
    await this.#active?.disconnect();
  }
  async send(message: unknown) {
    if (!this.#active) throw new Error("Transporte MCP não conectado.");
    await this.#active.send(message);
  }
}

/** Conecta ao Gateway (SSE com fallback WebSocket), realiza handshake MCP e lista tools iniciais. */
export async function connectMcpDiscovery(
  urls: McpUrls,
  options: McpDiscoveryConnectionOptions = {},
): Promise<{
  client: McpRpcClient;
  catalog: McpToolCatalog;
  transport: McpTransport;
  disconnect: () => Promise<void>;
}> {
  const transport = options.transport ?? new GatewayFallbackTransport(urls, options);
  const { client, catalog } = createMcpDiscovery(transport, options.client);
  await client.connect(urls.sse);
  await catalog.discover();
  return { client, catalog, transport, disconnect: () => client.disconnect() };
}

export interface UseMcpDiscoveryResult extends McpDiscoverySnapshot {
  query: string;
  setQuery: (query: string) => void;
  filteredTools: readonly McpToolCatalogEntry[];
  refresh: () => Promise<readonly McpToolCatalogEntry[]>;
}

/** Assina reativamente um `McpToolCatalog` no React (com filtro local e refresh). */
export function useMcpDiscovery(
  catalog: McpToolCatalog,
  autoDiscover = false,
): UseMcpDiscoveryResult {
  const snapshot = useSyncExternalStore(catalog.subscribe, catalog.snapshot, catalog.snapshot);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (autoDiscover && snapshot.status === "idle") void catalog.discover().catch(() => undefined);
  }, [autoDiscover, catalog, snapshot.status]);

  const filteredTools = useMemo(
    () => (query.trim() ? catalog.search(query) : snapshot.tools),
    [catalog, query, snapshot.tools],
  );
  const refresh = useCallback(() => catalog.refresh(), [catalog]);
  return { ...snapshot, query, setQuery, filteredTools, refresh };
}
