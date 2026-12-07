import type { McpClientHost, McpToolDefinition } from './client.ts';
import { extractToolParameters, type McpToolCatalogEntry } from './discovery.ts';

export type ToolFieldKind = 'text' | 'number' | 'integer' | 'checkbox' | 'select' | 'json';
export interface ToolFormField {
  name: string; label: string; kind: ToolFieldKind; required: boolean; description: string;
  schemaType: string; min?: number; max?: number; options?: string[]; defaultValue?: unknown;
}
export type ToolFormDraft = Record<string, string | boolean>;
export type ToolArgumentsResult = { ok: true; args: Record<string, unknown> } | { ok: false; errors: Record<string, string> };
export interface McpInvocationState {
  status: 'idle' | 'running' | 'success' | 'error'; toolName: string | null; args: Record<string, unknown> | null;
  output: unknown; error: string | null; fieldErrors: Record<string, string>; durationMs: number | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const kindOf = (t: string, hasEnum: boolean): ToolFieldKind =>
  hasEnum ? 'select' : t === 'boolean' ? 'checkbox' : t === 'integer' || t === 'number' ? t : t === 'array' || t === 'object' ? 'json' : 'text';

/** Converte o JSON Schema de uma tool MCP em campos de formulário. */
export function schemaToFormFields(tool: McpToolDefinition | McpToolCatalogEntry): ToolFormField[] {
  const schema = isObj(tool.inputSchema) ? tool.inputSchema : {};
  const rawProps = isObj(schema.properties) ? schema.properties : {};
  const params = 'parameters' in tool ? tool.parameters : extractToolParameters(schema);
  return params.map((p): ToolFormField => {
    const rawProp = rawProps[p.name];
    const prop = isObj(rawProp) ? rawProp : {};
    return {
      name: p.name, label: p.name, kind: kindOf(p.type.split('|')[0]?.trim() ?? 'unknown', Boolean(p.enumValues?.length)),
      required: p.required, description: p.description, schemaType: p.type,
      ...(typeof prop.minimum === 'number' ? { min: prop.minimum } : {}),
      ...(typeof prop.maximum === 'number' ? { max: prop.maximum } : {}),
      ...(p.enumValues ? { options: p.enumValues.map(String) } : {}),
      ...(p.defaultValue !== undefined ? { defaultValue: p.defaultValue } : {}),
    };
  });
}

/** Cria o rascunho inicial de formulário respeitando `default` do JSON Schema. */
export function createInitialToolDraft(fields: readonly ToolFormField[]): ToolFormDraft {
  return Object.fromEntries(fields.map((f) => [f.name, f.kind === 'checkbox' ? f.defaultValue === true : f.defaultValue === undefined ? '' : f.kind === 'json' ? JSON.stringify(f.defaultValue) : String(f.defaultValue)]));
}

function parseField(f: ToolFormField, raw: string | boolean | undefined): { value?: unknown; error?: string } {
  if (f.kind === 'checkbox') return typeof raw === 'boolean' ? { value: raw } : f.required ? { error: 'Campo obrigatório.' } : {};
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return f.required ? { error: 'Campo obrigatório.' } : {};
  if (f.kind === 'number' || f.kind === 'integer') {
    const n = Number(text);
    if (!Number.isFinite(n)) return { error: 'Informe um número válido.' };
    if (f.kind === 'integer' && !Number.isInteger(n)) return { error: 'Informe um número inteiro.' };
    if (f.min !== undefined && n < f.min) return { error: `Valor mínimo: ${f.min}.` };
    if (f.max !== undefined && n > f.max) return { error: `Valor máximo: ${f.max}.` };
    return { value: n };
  }
  if (f.kind === 'select') return f.options && !f.options.includes(text) ? { error: `Opção inválida (${f.options.join(', ')}).` } : { value: text };
  if (f.kind === 'json') {
    try {
      const parsed = JSON.parse(text) as unknown;
      const wantArr = f.schemaType.split('|')[0]?.trim() === 'array';
      if (wantArr ? !Array.isArray(parsed) : !isObj(parsed)) return { error: wantArr ? 'Informe um array JSON válido.' : 'Informe um objeto JSON válido.' };
      return { value: parsed };
    } catch { return { error: 'JSON inválido.' }; }
  }
  return { value: typeof raw === 'string' ? raw : text };
}

/** Valida e converte o rascunho em argumentos tipados prontos para `tools/call`. */
export function buildToolArguments(fields: readonly ToolFormField[], draft: ToolFormDraft): ToolArgumentsResult {
  const [args, errors] = [{} as Record<string, unknown>, {} as Record<string, string>];
  for (const f of fields) {
    const res = parseField(f, draft[f.name]);
    if (res.error) errors[f.name] = res.error;
    else if ('value' in res) args[f.name] = res.value;
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, args };
}

const IDLE: McpInvocationState = { status: 'idle', toolName: null, args: null, output: null, error: null, fieldErrors: {}, durationMs: null };

/** Invocador manual de tools MCP com validação por JSON Schema e estado reativo. */
export class McpToolInvoker {
  private readonly client: McpClientHost;
  private readonly now: () => number;
  private readonly listeners = new Set<() => void>();
  private state: McpInvocationState = IDLE;
  constructor(client: McpClientHost, options: { now?: () => number } = {}) { [this.client, this.now] = [client, options.now ?? Date.now]; }
  public snapshot = (): McpInvocationState => this.state;
  public subscribe = (fn: () => void): (() => void) => (this.listeners.add(fn), () => this.listeners.delete(fn));
  public reset = (): void => void this.setState(IDLE);
  public async invoke(tool: McpToolDefinition | McpToolCatalogEntry, draft: ToolFormDraft): Promise<McpInvocationState> {
    const parsed = buildToolArguments(schemaToFormFields(tool), draft);
    if (!parsed.ok) return this.setState({ ...IDLE, status: 'error', toolName: tool.name, error: 'Corrija os campos destacados.', fieldErrors: parsed.errors });
    const started = this.now();
    this.setState({ ...IDLE, status: 'running', toolName: tool.name, args: parsed.args });
    try {
      const output = await this.client.callTool(tool.name, parsed.args);
      return this.setState({ ...IDLE, status: 'success', toolName: tool.name, args: parsed.args, output, durationMs: Math.max(0, this.now() - started) });
    } catch (err) {
      return this.setState({ ...IDLE, status: 'error', toolName: tool.name, args: parsed.args, error: err instanceof Error ? err.message : String(err), durationMs: Math.max(0, this.now() - started) });
    }
  }
  private setState(next: McpInvocationState): McpInvocationState {
    this.state = next;
    for (const l of this.listeners) l();
    return next;
  }
}
