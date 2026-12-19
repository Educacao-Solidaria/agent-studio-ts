import { type ChangeEvent, type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Icon } from "../components/icons.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import { fieldClass } from "../components/ui/field.ts";
import { Input } from "../components/ui/input.tsx";
import { Textarea } from "../components/ui/textarea.tsx";
import { cn } from "../lib/cn.ts";
import { NODE_LABELS, type StudioFlowNode } from "./flow.ts";
import {
  type Draft,
  type Field,
  formFor,
  fromDraft,
  nodeDescriptionFor,
  toDraft,
} from "./node-forms.ts";
import type { PipelineLintDiagnostic } from "./pipeline-linter.ts";
import { PromptTemplateEditor } from "./prompt-editor.tsx";
import { getSubgraphDefinition } from "./subgraphs.ts";

type FieldInputProps = {
  field: Field;
  value: Draft[string] | undefined;
  onChange: (value: Draft[string]) => void;
  onSyncVariables?: (variables: string[]) => void;
};

/** Caixa de marcar com rótulo; render function (não componente) para servir às duas formas. */
const check = (label: string, checked: boolean, set: (on: boolean) => void, required = false) => (
  <label key={label} className="flex items-center gap-2 text-sm">
    <input type="checkbox" {...{ checked, required }} onChange={(e) => set(e.target.checked)} />
    {label}
  </label>
);

function FieldInput({ field, value, onChange, onSyncVariables }: FieldInputProps) {
  const id = useId();
  const hintId = useId();
  const hint = field.hint ? (
    <p id={hintId} className="text-muted-foreground text-xs leading-relaxed">
      {field.hint}
    </p>
  ) : null;
  if (field.kind === "checkbox") {
    return (
      <div className="grid gap-1">
        {check(field.label, value === true, onChange)}
        {hint}
      </div>
    );
  }
  if (field.kind === "options") {
    const chosen = Array.isArray(value) ? value : [];
    // "Ao menos uma": enquanto nenhuma está marcada, todas são `required`.
    const required = field.required === true && chosen.length === 0;
    const toggle = (option: string) => (on: boolean) =>
      onChange(on ? [...chosen, option] : chosen.filter((item) => item !== option));
    return (
      <fieldset className="grid gap-1" aria-describedby={field.hint ? hintId : undefined}>
        <legend className="mb-1 text-sm">{field.label}</legend>
        {Object.entries(field.options).map(([v, text]) =>
          check(text, chosen.includes(v), toggle(v), required),
        )}
        {hint}
      </fieldset>
    );
  }
  const props = {
    id,
    required: field.required,
    "aria-describedby": field.hint ? hintId : undefined,
    value: typeof value === "string" ? value : "",
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      onChange(e.target.value),
  };
  let control = <Input {...props} />;
  if (field.kind === "textarea") control = <Textarea {...props} />;
  if (field.kind === "template") {
    control = (
      <PromptTemplateEditor
        id={id}
        required={field.required}
        value={props.value}
        onChange={onChange}
        onSyncVariables={onSyncVariables}
      />
    );
  }
  if (field.kind === "number") {
    control = (
      <Input {...props} type="number" min={field.min} max={field.max} step={field.step ?? "any"} />
    );
  }
  if (field.kind === "select") {
    const options = Object.entries({ "": "Padrão", ...field.options });
    control = (
      <select {...props} className={cn(fieldClass, "h-10")}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    );
  }
  return (
    <div className="grid gap-1 text-sm">
      <label htmlFor={id}>{field.label}</label>
      {control}
      {hint}
    </div>
  );
}

export type NodeDrawerProps = {
  /** O nó selecionado; sem ele o painel some (e os rascunhos ficam guardados). */
  node?: StudioFlowNode;
  onSave: (id: string, config: Record<string, unknown>) => void;
  onClose: (id: string) => void;
  onExpandSubgraph?: (id: string) => void;
  lintIssues?: readonly PipelineLintDiagnostic[];
  /** Move foco para o título ao abrir (desligado quando o tour guiado está conduzindo). */
  autoFocusTitle?: boolean;
};

/** Comparação do memo do painel: ele só lê id, tipo e config do nó; posição e medida não contam. */
export const sameDrawerProps = (a: NodeDrawerProps, b: NodeDrawerProps) =>
  a.onSave === b.onSave &&
  a.onClose === b.onClose &&
  a.onExpandSubgraph === b.onExpandSubgraph &&
  a.lintIssues === b.lintIssues &&
  a.autoFocusTitle === b.autoFocusTitle &&
  a.node?.id === b.node?.id &&
  a.node?.type === b.node?.type &&
  a.node?.data.config === b.node?.data.config;

/**
 * Painel lateral de propriedades do nó selecionado, com o formulário do tipo dele.
 * Rascunho por nó: trocar de nó, fechar o painel ou clicar no fundo não perde o que foi
 * digitado — volta ao reabrir o nó, com o aviso "Alterações não salvas", até Salvar (valida
 * e grava na config) ou Descartar. Ao abrir, o foco vai para o título; Esc fecha. O rascunho é
 * da config em que foi digitado: trocada por fora (modelo com o mesmo id), ele não aparece.
 */
export function NodeDrawer({
  node,
  onSave,
  onClose,
  onExpandSubgraph,
  lintIssues,
  autoFocusTitle = true,
}: NodeDrawerProps) {
  const [drafts, setDrafts] = useState<Record<string, { base: unknown; draft: Draft }>>({});
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const id = node?.id;
  useEffect(() => {
    if (id !== undefined && autoFocusTitle) title.current?.focus();
  }, [id, autoFocusTitle]);
  if (!node) return null;

  const nodeId = node.id;
  const close = () => onClose(nodeId);
  const fields = formFor(node.type);
  const nodeDescription = nodeDescriptionFor(node.type);
  const subgraph = node.type === "custom" ? getSubgraphDefinition(node) : null;
  const base = node.data.config;
  const saved = toDraft(base, fields);
  const current = (all: typeof drafts) => (all[nodeId]?.base === base ? all[nodeId]?.draft : null);
  const draft = current(drafts) ?? saved;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const change = (key: string) => (value: Draft[string]) =>
    setDrafts((all) => ({
      ...all,
      [nodeId]: { base, draft: { ...(current(all) ?? saved), [key]: value } },
    }));
  const discard = () =>
    setDrafts((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== nodeId)));
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    // Por cima da config: chave que o formulário não mostra (de outro PR, por exemplo) fica.
    onSave(nodeId, { ...node.data.config, ...fromDraft(draft, fields) });
    discard();
  };

  return (
    <aside
      data-tour="node-drawer"
      aria-labelledby={titleId}
      onKeyDown={(event) => event.key === "Escape" && close()}
      className="flex w-80 shrink-0 animate-fade-in flex-col gap-4 overflow-y-auto border-l bg-surface p-gutter text-surface-foreground"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id={titleId} ref={title} tabIndex={-1} className="font-semibold outline-hidden">
            {subgraph ? subgraph.name : NODE_LABELS[node.type]}
          </h2>
          <p className="text-muted-foreground text-xs">{nodeId}</p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Fechar" onClick={close} className="nokey">
          <Icon name="close" />
        </Button>
      </div>
      {!subgraph && nodeDescription ? (
        <p className="rounded-md border border-border bg-background/60 p-2.5 text-muted-foreground text-xs leading-relaxed">
          {nodeDescription}
        </p>
      ) : null}
      {lintIssues && lintIssues.length > 0 && (
        <ul aria-label="Avisos do nó" className="grid gap-1 rounded border p-2 text-xs">
          {lintIssues.map((d, i) => (
            <li key={`${d.code}-${d.portId ?? i}`} className="flex items-start gap-1.5">
              <Badge variant={d.severity === "error" ? "danger" : "warning"}>
                {d.severity === "error" ? "Erro" : "Aviso"}
              </Badge>
              <span>{d.message}</span>
            </li>
          ))}
        </ul>
      )}
      {subgraph ? (
        <div className="nokey grid gap-2 text-sm">
          {subgraph.description && <p className="text-muted-foreground">{subgraph.description}</p>}
          <p className="text-muted-foreground text-xs">
            {subgraph.nodes.length} {subgraph.nodes.length === 1 ? "nó" : "nós"} ·{" "}
            {subgraph.inputs.length} {subgraph.inputs.length === 1 ? "entrada" : "entradas"} ·{" "}
            {subgraph.outputs.length} {subgraph.outputs.length === 1 ? "saída" : "saídas"}
          </p>
          {onExpandSubgraph && (
            <Button variant="secondary" onClick={() => onExpandSubgraph(nodeId)}>
              Expandir subgrafo
            </Button>
          )}
        </div>
      ) : fields.length === 0 ? (
        <p className="text-muted-foreground text-sm">Sem propriedades editáveis neste tipo.</p>
      ) : (
        // nokey: Delete em botão daqui não apaga o nó; no título (foco ao abrir) segue apagando.
        <form onSubmit={submit} className="nokey grid gap-3">
          {fields.map((f) => (
            <FieldInput
              key={f.key}
              field={f}
              value={draft[f.key]}
              onChange={change(f.key)}
              onSyncVariables={
                node.type === "prompt" && f.key === "template"
                  ? (vars) => change("variables")(vars.join(", "))
                  : undefined
              }
            />
          ))}
          <div className="flex items-center gap-2">
            <Button type="submit" disabled={!dirty}>
              Salvar
            </Button>
            <Button variant="secondary" disabled={!dirty} onClick={discard}>
              Descartar
            </Button>
            {dirty && <Badge variant="warning">Alterações não salvas</Badge>}
          </div>
        </form>
      )}
    </aside>
  );
}
