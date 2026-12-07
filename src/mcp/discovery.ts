import type { McpClientHost, McpToolDefinition, McpTransport } from './client.ts';
import { type McpClientOptions, McpRpcClient } from './mcpClient.ts';
import type { McpJsonRpcNotification } from './transport.ts';

export interface McpToolParameter {
  name: string;
  type: string;
  description: string;
  required: boolean;
  enumValues?: unknown[];
  defaultValue?: unknown;
}

export interface McpToolCatalogEntry extends McpToolDefinition {
  parameters: McpToolParameter[];
  requiredParams: string[];
  discoveredAt: number;
}

export type McpDiscoveryStatus = 'idle' | 'discovering' | 'ready' | 'error';

export interface McpDiscoverySnapshot {
  status: McpDiscoveryStatus;
  tools: readonly McpToolCatalogEntry[];
  lastUpdatedAt: number | null;
  error: string | null;
}

/** Extrai parâmetros tipados a partir do JSON Schema (`properties`/`required`) da tool MCP. */
export function extractToolParameters(inputSchema?: Record<string, unknown>): McpToolParameter[] {
  if (!inputSchema || typeof inputSchema !== 'object') return [];
  const rawProps = inputSchema.properties;
  if (!rawProps || typeof rawProps !== 'object' || Array.isArray(rawProps)) return [];
  const reqList = Array.isArray(inputSchema.required)
    ? inputSchema.required.filter((v): v is string => typeof v === 'string')
    : [];
  const reqSet = new Set(reqList);

  return Object.entries(rawProps as Record<string, unknown>)
    .map(([name, spec]): McpToolParameter => {
      const s = spec && typeof spec === 'object' && !Array.isArray(spec) ? (spec as Record<string, unknown>) : {};
      const type = Array.isArray(s.type)
        ? s.type.filter((t): t is string => typeof t === 'string').join(' | ') || 'unknown'
        : typeof s.type === 'string'
          ? s.type
          : 'unknown';
      return {
        name,
        type,
        description: typeof s.description === 'string' ? s.description : '',
        required: reqSet.has(name),
        ...(Array.isArray(s.enum) ? { enumValues: s.enum } : {}),
        ...('default' in s ? { defaultValue: s.default } : {}),
      };
    })
    .sort((a, b) => (a.required !== b.required ? (a.required ? -1 : 1) : a.name.localeCompare(b.name)));
}

/** Catálogo dinâmico de tools MCP descobertas no Gateway, com singleflight e refresh por notificação. */
export class McpToolCatalog {
  private readonly client: McpClientHost;
  private readonly now: () => number;
  private readonly listeners = new Set<() => void>();
  private inflight?: Promise<readonly McpToolCatalogEntry[]>;
  private dirty = false;
  private current: McpDiscoverySnapshot = { status: 'idle', tools: [], lastUpdatedAt: null, error: null };

  constructor(client: McpClientHost, options: { now?: () => number } = {}) {
    this.client = client;
    this.now = options.now ?? Date.now;
  }

  public snapshot = (): McpDiscoverySnapshot => this.current;

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  public getTool(name: string): McpToolCatalogEntry | undefined {
    return this.current.tools.find((t) => t.name === name);
  }

  public search(query: string): McpToolCatalogEntry[] {
    const q = query.trim().toLowerCase();
    if (!q) return [...this.current.tools];
    return this.current.tools.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.parameters.some((p) => p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q))
    );
  }

  public clear(): void {
    this.dirty = false;
    this.setSnapshot({ status: 'idle', tools: [], lastUpdatedAt: null, error: null });
  }

  public handleNotification = (notification: McpJsonRpcNotification): void => {
    if (notification.method === 'notifications/tools/list_changed') {
      void this.refresh().catch(() => undefined);
    }
  };

  public refresh(): Promise<readonly McpToolCatalogEntry[]> {
    return this.discover(true);
  }

  public discover(force = false): Promise<readonly McpToolCatalogEntry[]> {
    if (this.inflight) {
      if (force) this.dirty = true;
      return this.inflight;
    }
    this.setSnapshot({ ...this.current, status: 'discovering', error: null });
    this.inflight = this.runDiscovery().finally(() => {
      this.inflight = undefined;
    });
    return this.inflight;
  }

  private async runDiscovery(): Promise<readonly McpToolCatalogEntry[]> {
    try {
      let entries: McpToolCatalogEntry[];
      do {
        this.dirty = false;
        const raw = await this.client.listTools();
        const at = this.now();
        entries = raw
          .filter((t): t is McpToolDefinition => Boolean(t && typeof t.name === 'string' && t.name.trim()))
          .map((t) => {
            const schema = t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : {};
            const parameters = extractToolParameters(schema);
            return {
              name: t.name,
              description: typeof t.description === 'string' ? t.description : '',
              inputSchema: schema,
              parameters,
              requiredParams: parameters.filter((p) => p.required).map((p) => p.name),
              discoveredAt: at,
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name));
        this.setSnapshot({ status: 'ready', tools: entries, lastUpdatedAt: at, error: null });
      } while (this.dirty);
      return entries;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.setSnapshot({ ...this.current, status: 'error', error: message });
      throw err;
    }
  }

  private setSnapshot(next: McpDiscoverySnapshot): void {
    this.current = next;
    for (const listener of this.listeners) listener();
  }
}

/** Instancia `McpRpcClient` + `McpToolCatalog` já ligados para `notifications/tools/list_changed`. */
export function createMcpDiscovery(
  transport: McpTransport,
  options: McpClientOptions & { now?: () => number } = {}
): { client: McpRpcClient; catalog: McpToolCatalog } {
  const { now, onNotification, ...clientOptions } = options;
  let catalog: McpToolCatalog | undefined;
  const client = new McpRpcClient(transport, {
    ...clientOptions,
    onNotification: (n) => {
      catalog?.handleNotification(n);
      onNotification?.(n);
    },
  });
  catalog = new McpToolCatalog(client, { now });
  return { client, catalog };
}
