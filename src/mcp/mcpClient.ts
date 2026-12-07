import type { McpClientHost, McpPromptDefinition, McpResourceDefinition, McpToolDefinition, McpTransport } from './client.ts';
import type { McpJsonRpcNotification, McpJsonRpcRequest, McpJsonRpcResponse } from './transport.ts';

export class McpRpcError extends Error {
  public readonly code: number;
  public readonly data?: unknown;
  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = 'McpRpcError';
    this.code = code;
    this.data = data;
  }
}

export interface McpClientOptions {
  protocolVersion?: string;
  clientInfo?: { name: string; version: string };
  requestTimeoutMs?: number;
  autoInitialize?: boolean;
  onNotification?: (n: McpJsonRpcNotification) => void;
  onError?: (err: Error) => void;
}

type Pending = { resolve: (v: unknown) => void; reject: (err: Error) => void; timer?: ReturnType<typeof setTimeout> };

/** Cliente MCP JSON-RPC 2.0 sobre qualquer McpTransport (SSE, WebSocket ou Mock). */
export class McpRpcClient implements McpClientHost {
  public isConnected = false;
  public serverInfo?: { name: string; version: string };
  private readonly transport: McpTransport;
  private readonly options: McpClientOptions;
  private readonly pending = new Map<string | number, Pending>();
  private nextId = 1;

  constructor(transport: McpTransport, options: McpClientOptions = {}) {
    this.transport = transport;
    this.options = options;
    this.transport.onMessage((data) => this.handleMessage(data));
    this.transport.onError((err) => this.options.onError?.(err));
  }

  public async connect(endpoint: string): Promise<void> {
    await this.transport.connect(endpoint);
    if (this.options.autoInitialize !== false) {
      try {
        const init = await this.sendRequest<{ serverInfo?: { name: string; version: string } }>('initialize', {
          protocolVersion: this.options.protocolVersion ?? '2025-03-26',
          capabilities: {},
          clientInfo: this.options.clientInfo ?? { name: 'agent-studio-ts', version: '0.1.0' },
        });
        this.serverInfo = init?.serverInfo;
        await this.notify('notifications/initialized');
      } catch (err) {
        await this.disconnect().catch(() => undefined);
        throw err;
      }
    }
    this.isConnected = true;
  }

  public async disconnect(): Promise<void> {
    this.isConnected = false;
    for (const [id] of this.pending) this.settle(id, undefined, new Error('Cliente MCP desconectado.'));
    await this.transport.disconnect();
  }

  public request<TResult = unknown>(method: string, params?: Record<string, unknown>): Promise<TResult> {
    return this.isConnected ? this.sendRequest<TResult>(method, params) : Promise.reject(new Error('Cliente MCP desconectado.'));
  }
  public notify(method: string, params?: Record<string, unknown>): Promise<void> {
    return this.transport.send(params ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', method });
  }
  public listTools = (): Promise<McpToolDefinition[]> => this.list('tools/list', 'tools');
  public callTool = <TResult = unknown>(name: string, args: Record<string, unknown> = {}) =>
    this.request<TResult>('tools/call', { name, arguments: args });
  public listResources = (): Promise<McpResourceDefinition[]> => this.list('resources/list', 'resources');
  public listPrompts = (): Promise<McpPromptDefinition[]> => this.list('prompts/list', 'prompts');
  private async list<T>(method: string, key: string): Promise<T[]> {
    return (await this.request<Record<string, T[]>>(method))?.[key] ?? [];
  }

  private sendRequest<TResult>(method: string, params?: Record<string, unknown>): Promise<TResult> {
    const id = this.nextId++;
    const payload: McpJsonRpcRequest = params ? { jsonrpc: '2.0', id, method, params } : { jsonrpc: '2.0', id, method };
    const ms = this.options.requestTimeoutMs ?? 30_000;
    return new Promise<TResult>((resolve, reject) => {
      const timer = Number.isFinite(ms) && ms > 0 ? setTimeout(() => this.settle(id, undefined, new Error(`Timeout na requisicao MCP "${method}"`)), ms) : undefined;
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.transport.send(payload).catch((err: unknown) => this.settle(id, undefined, err instanceof Error ? err : new Error(String(err))));
    });
  }

  private settle(id: string | number, result?: unknown, error?: Error): void {
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    if (entry.timer) clearTimeout(entry.timer);
    if (error) entry.reject(error);
    else entry.resolve(result);
  }

  private handleMessage(data: unknown): void {
    if (!data || typeof data !== 'object') return;
    const msg = data as Partial<McpJsonRpcResponse & McpJsonRpcNotification>;
    if (msg.jsonrpc !== '2.0') return;
    if (typeof msg.method === 'string' && msg.id === undefined) return void this.options.onNotification?.(msg as McpJsonRpcNotification);
    if (msg.id === undefined || msg.id === null) return;
    if (msg.error) this.settle(msg.id, undefined, new McpRpcError(msg.error.code, msg.error.message, msg.error.data));
    else this.settle(msg.id, msg.result);
  }
}
