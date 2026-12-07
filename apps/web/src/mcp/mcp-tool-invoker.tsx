import {
  type ChangeEvent,
  type FormEvent,
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
} from "react";
import type { McpToolCatalog } from "../../../../src/mcp/discovery.ts";
import {
  createInitialToolDraft,
  type McpToolInvoker,
  schemaToFormFields,
  type ToolFormDraft,
  type ToolFormField,
} from "../../../../src/mcp/invoker.ts";
import { Badge } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import { fieldClass } from "../components/ui/field.ts";
import { Input } from "../components/ui/input.tsx";
import { Textarea } from "../components/ui/textarea.tsx";
import { cn } from "../lib/cn.ts";
import { formatDuration } from "../lib/format.ts";
import { useMcpDiscovery } from "./use-mcp-discovery.ts";

export interface McpToolInvokerPanelProps {
  catalog: McpToolCatalog;
  invoker: McpToolInvoker;
  initialTool?: string;
}
type Ev = ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>;
const selectCls = cn(fieldClass, "h-10");
const opt = (v: string) => (
  <option key={v} value={v}>
    {v}
  </option>
);

function DynamicField({
  field: f,
  value,
  error,
  onChange,
}: {
  field: ToolFormField;
  value: string | boolean | undefined;
  error?: string;
  onChange: (v: string | boolean) => void;
}) {
  const id = useId();
  const errId = error ? `${id}-err` : undefined;
  const p = {
    id,
    "aria-invalid": Boolean(error) || undefined,
    "aria-describedby": errId,
    value: typeof value === "string" ? value : "",
    onChange: (e: Ev) => onChange(e.target.value),
  };
  let ctrl = <Input {...p} />;
  if (f.kind === "select")
    ctrl = (
      <select {...p} className={selectCls}>
        <option value="">Selecione…</option>
        {(f.options ?? []).map(opt)}
      </select>
    );
  else if (f.kind === "number" || f.kind === "integer")
    ctrl = (
      <Input {...p} type="number" min={f.min} max={f.max} step={f.kind === "integer" ? 1 : "any"} />
    );
  else if (f.kind === "json")
    ctrl = (
      <Textarea
        {...p}
        rows={3}
        className="font-mono text-xs"
        placeholder={f.schemaType.startsWith("array") ? "[]" : "{}"}
      />
    );

  const isCheck = f.kind === "checkbox";
  const onCheck = (e: ChangeEvent<HTMLInputElement>) => onChange(e.target.checked);
  const labelCls = isCheck
    ? "flex items-center gap-2 font-medium"
    : "flex items-center gap-1.5 font-medium";
  return (
    <div className="grid gap-1 text-sm">
      <label htmlFor={id} className={labelCls}>
        {isCheck && <input id={id} type="checkbox" checked={value === true} onChange={onCheck} />}
        {f.label}
        {!isCheck && f.required && <Badge variant="neutral">obrigatório</Badge>}
      </label>
      {!isCheck && ctrl}
      {f.description && <p className="text-muted-foreground text-xs">{f.description}</p>}
      {error && (
        <p id={errId} role="alert" className="text-danger text-xs">
          {error}
        </p>
      )}
    </div>
  );
}

/** Painel de invocação manual de tools MCP com geração dinâmica de formulário por JSON Schema. */
export function McpToolInvokerPanel({ catalog, invoker, initialTool }: McpToolInvokerPanelProps) {
  const { filteredTools, query, setQuery, status: discStatus } = useMcpDiscovery(catalog);
  const res = useSyncExternalStore(invoker.subscribe, invoker.snapshot, invoker.snapshot);
  const [selected, setSelected] = useState(initialTool ?? "");
  const [selectId, filterId] = [useId(), useId()];
  const tool = filteredTools.find((t) => t.name === selected) ?? filteredTools[0];
  const fields = tool ? schemaToFormFields(tool) : [];
  const [draft, setDraft] = useState<ToolFormDraft>(() => createInitialToolDraft(fields));

  useEffect(() => {
    setDraft(createInitialToolDraft(tool ? schemaToFormFields(tool) : []));
    invoker.reset();
  }, [tool, invoker]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (tool) void invoker.invoke(tool, draft);
  };
  const clear = () => {
    setDraft(createInitialToolDraft(fields));
    invoker.reset();
  };
  const busy = res.status === "running";
  const ok = res.status === "success";
  const empty =
    discStatus === "discovering"
      ? "Carregando catálogo MCP…"
      : "Conecte-se ao Gateway para descobrir ferramentas MCP.";
  const opts = filteredTools.length ? (
    filteredTools.map((t) => opt(t.name))
  ) : (
    <option value="">Nenhuma tool disponível</option>
  );
  const dur = res.durationMs !== null ? formatDuration(res.durationMs) : "";
  const out = res.error ? (
    <p role="alert" className="text-danger text-sm">
      {res.error}
    </p>
  ) : (
    <pre className="max-h-60 overflow-auto rounded-md bg-muted p-3 font-mono text-xs">
      {JSON.stringify(res.output, null, 2)}
    </pre>
  );
  const fieldProps = (f: ToolFormField) => ({
    field: f,
    value: draft[f.name],
    error: res.fieldErrors[f.name],
    onChange: (v: string | boolean) => setDraft((p) => ({ ...p, [f.name]: v })),
  });

  return (
    <section
      aria-label="Invocador de ferramentas MCP"
      className="grid gap-4 rounded-lg border bg-surface p-gutter text-surface-foreground"
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="grid gap-1 text-sm">
          <label htmlFor={filterId} className="font-medium">
            Filtrar ferramentas
          </label>
          <Input
            id={filterId}
            placeholder="Nome ou descrição…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="grid gap-1 text-sm">
          <label htmlFor={selectId} className="font-medium">
            Ferramenta MCP
          </label>
          <select
            id={selectId}
            value={tool?.name ?? ""}
            onChange={(e) => setSelected(e.target.value)}
            disabled={!filteredTools.length}
            className={selectCls}
          >
            {opts}
          </select>
        </div>
      </div>
      {tool ? (
        <form onSubmit={onSubmit} noValidate className="grid gap-3">
          <p className="text-muted-foreground text-sm">
            {tool.description || "Sem descrição informada."}
          </p>
          {fields.length ? (
            fields.map((f) => <DynamicField key={f.name} {...fieldProps(f)} />)
          ) : (
            <p className="text-muted-foreground text-xs">Esta ferramenta não requer parâmetros.</p>
          )}
          <div className="flex items-center gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? "Executando…" : "Executar tool"}
            </Button>
            <Button variant="secondary" onClick={clear}>
              Limpar
            </Button>
          </div>
        </form>
      ) : (
        <p role="status" className="text-muted-foreground text-sm">
          {empty}
        </p>
      )}
      {res.status !== "idle" && !busy && (
        <div aria-live="polite" className="grid gap-2 border-t pt-3 text-sm">
          <div className="flex items-center gap-2">
            <Badge variant={ok ? "success" : "danger"}>{ok ? "Sucesso" : "Erro"}</Badge>
            {dur && <span className="text-muted-foreground text-xs">{dur}</span>}
          </div>
          {out}
        </div>
      )}
    </section>
  );
}
