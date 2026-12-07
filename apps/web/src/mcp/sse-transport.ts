import type { McpTransport } from "../../../../src/mcp/client.ts";
import {
  createSSEParser,
  readSSEBody,
  readSSEMessages,
  SSEError,
  type SSEMessage,
  type SSEOptions,
} from "../chat/sse-reader.ts";

export const MAX_MESSAGE_BYTES = 1 << 20;
export type SseTransportOptions = Pick<
  SSEOptions,
  "maxRetries" | "baseDelayMs" | "maxDelayMs" | "maxEventLength"
> & { headers?: Record<string, string>; messageUrl?: string; onReconnect?: () => void };

const encoder = new TextEncoder();
const isId = (v: unknown): v is string | number => typeof v === "string" || typeof v === "number";

function isValidJsonRpc(msg: unknown): boolean {
  if (typeof msg !== "object" || msg === null || Array.isArray(msg)) return false;
  const { jsonrpc, method, id } = msg as Record<string, unknown>;
  if (jsonrpc !== "2.0") return false;
  return typeof method === "string"
    ? id === undefined || isId(id)
    : isId(id) && ("result" in msg || "error" in msg);
}

/** Resolve o endpoint POST de `event: endpoint` garantindo a mesma origem do stream SSE. */
export function resolveEndpointUrl(sseUrl: string, rawData: string): string {
  let uri = rawData.trim();
  if (!uri) throw new SSEError("invalid_event", "evento endpoint SSE sem URL");
  try {
    if (uri.startsWith("{") || uri.startsWith('"')) {
      const p = JSON.parse(uri) as Record<string, unknown> | string;
      uri = typeof p === "string" ? p : String(p?.endpoint ?? p?.uri ?? p?.url ?? "");
    }
    const base = new URL(sseUrl, globalThis.location?.href ?? "http://localhost");
    const resolved = new URL(uri, base);
    if (resolved.origin !== base.origin)
      throw new SSEError("invalid_event", "endpoint SSE de outra origem");
    return /^https?:\/\//i.test(sseUrl)
      ? resolved.href
      : `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch (err) {
    if (err instanceof SSEError) throw err;
    throw new SSEError("invalid_event", "evento endpoint SSE inválido");
  }
}

/** `McpTransport` da raiz sobre HTTP SSE (`flow-gateway-go` + `connectMcp`). */
export class SseMcpTransport implements McpTransport {
  #active = false;
  #connected = false;
  #sseUrl = "";
  #postUrl = "";
  #session?: AbortController;
  #rejectConnect?: (error: Error) => void;
  readonly #onMsg: Array<(data: unknown) => void> = [];
  readonly #onErr: Array<(error: Error) => void> = [];

  constructor(private readonly options: SseTransportOptions = {}) {}
  get postUrl() {
    return this.#postUrl;
  }
  onMessage(h: (data: unknown) => void) {
    this.#onMsg.push(h);
  }
  onError(h: (error: Error) => void) {
    this.#onErr.push(h);
  }

  async connect(url: string): Promise<void> {
    if (this.#active) throw new Error("SSE do MCP já conectado.");
    [this.#active, this.#connected, this.#sseUrl] = [true, false, url];
    this.#postUrl = this.options.messageUrl ?? url;
    const session = new AbortController();
    this.#session = session;
    return new Promise<void>((resolve, reject) => {
      const settle = (err?: Error) => {
        if (!this.#rejectConnect) return;
        this.#rejectConnect = undefined;
        this.#connected = !err;
        if (err) {
          this.#active = false;
          reject(err);
        } else resolve();
      };
      this.#rejectConnect = settle;
      void this.#pump(session.signal, settle);
    });
  }

  async disconnect(): Promise<void> {
    this.#connected = this.#active = false;
    this.#session?.abort();
    this.#rejectConnect?.(new SSEError("interrupted", "conexão SSE encerrada"));
  }

  async send(message: unknown): Promise<void> {
    if (!isValidJsonRpc(message)) throw this.#err(new Error("Payload JSON-RPC 2.0 inválido."));
    const signal = this.#session?.signal;
    if (!this.#connected || signal?.aborted) throw this.#err(new Error("desconectado"));
    const body = JSON.stringify(message);
    if (encoder.encode(body).length > MAX_MESSAGE_BYTES)
      throw this.#err(new Error("mensagem acima de 1 MiB"));
    const headers = new Headers(this.options.headers);
    headers.set("Content-Type", "application/json");
    headers.set("Accept", "application/json, text/event-stream");
    const res = await fetch(this.#postUrl, { method: "POST", headers, body, signal });
    if (!res.ok)
      throw this.#err(new SSEError("http_status", `status ${res.status}`, { status: res.status }));
    const type = res.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase();
    if (type === "application/json") {
      const parsed = JSON.parse((await res.text()) || "null") as unknown;
      for (const item of Array.isArray(parsed) ? parsed : [parsed])
        if (item !== null) this.#deliver(item);
    } else if (type === "text/event-stream" && res.body) {
      const parser = createSSEParser({ maxEventLength: this.options.maxEventLength });
      for await (const msg of readSSEBody(res.body, parser, signal)) this.#handle(msg);
    }
  }

  async #pump(signal: AbortSignal, settle: (err?: Error) => void): Promise<void> {
    const { headers, onReconnect, ...sseOpts } = this.options;
    const req = { url: this.#sseUrl, headers };
    const opts = {
      ...sseOpts,
      signal,
      requireLastEventId: false,
      onOpen: (r: boolean) => r && onReconnect?.(),
    };
    try {
      for await (const msg of readSSEMessages(req, opts)) {
        this.#handle(msg);
        settle();
      }
      if (!this.#connected) settle(new SSEError("interrupted", "conexão SSE encerrada"));
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (!this.#connected) return settle(error);
      this.#active = this.#connected = false;
      this.#err(error);
    }
  }

  #handle(msg: SSEMessage): void {
    const event = msg.event || "message";
    if (event === "endpoint") this.#postUrl = resolveEndpointUrl(this.#sseUrl, msg.data);
    else if (event === "message") {
      try {
        this.#deliver(JSON.parse(msg.data));
      } catch {
        this.#err(new SSEError("invalid_event", "evento SSE do MCP não é JSON válido"));
      }
    }
  }

  #deliver(message: unknown): void {
    for (const h of this.#onMsg) {
      try {
        h(message);
      } catch (err) {
        this.#err(err instanceof Error ? err : new Error(String(err)));
      }
    }
  }

  #err(error: Error): Error {
    for (const h of this.#onErr) h(error);
    return error;
  }
}
