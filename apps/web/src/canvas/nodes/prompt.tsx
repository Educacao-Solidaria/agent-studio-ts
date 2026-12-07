import type { NodeProps } from "@xyflow/react";
import { Icon } from "../../components/icons.tsx";
import { Badge } from "../../components/ui/badge.tsx";
import { formatDuration } from "../../lib/format.ts";
import type { PromptNodeConfig } from "../domain.ts";
import { NODE_LABELS, type StudioFlowNode } from "../flow.ts";
import { nodeCardClass, PortHandle, StatusBadge } from "../node-chrome.tsx";
import { NodeErrorNotice } from "../node-error.tsx";
import { useLiveStatus } from "../node-status.ts";
import { NODE_PORTS } from "../ports.ts";
import { summarizePromptConfig } from "../prompt-template.ts";

export type PromptNodeProps = NodeProps<StudioFlowNode<Partial<PromptNodeConfig>, "prompt">>;

/**
 * Nó visual de template de prompt. Registrado automaticamente por `canvas/node-types.ts`.
 * Exibe prévia com destaque de sintaxe para variáveis `{{variavel}}` e selos detectados/declarados.
 */
export function PromptNode({ id, data, selected }: PromptNodeProps) {
  const { state: contract, error, lastExecutionDurationMs: durationMs, config } = data;
  const status = useLiveStatus(id) ?? { state: contract, error, durationMs };
  const { inputs, outputs } = NODE_PORTS.prompt;
  const summary = summarizePromptConfig(config);
  const shown = summary.variables.slice(0, 3);
  const extra = summary.variables.length - shown.length;

  return (
    <div className={nodeCardClass(selected, status.state, "w-60")}>
      {inputs.map((port, i) => (
        <PortHandle key={port.id} port={port} type="target" index={i} count={inputs.length} />
      ))}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Icon name="copy" size={14} className="shrink-0 text-primary" />
          <span className="truncate font-medium text-sm">{NODE_LABELS.prompt}</span>
        </div>
        <StatusBadge state={status.state} />
      </div>
      <div className="mt-1.5 grid gap-1.5 border-t pt-1.5 text-xs">
        {summary.hasTemplate ? (
          <p className="line-clamp-2 font-mono text-surface-foreground leading-4">
            {summary.tokens.map((token) =>
              token.kind === "variable" ? (
                <span
                  key={token.offset}
                  className="rounded-xs bg-accent px-0.5 font-semibold text-accent-foreground"
                >
                  {token.raw}
                </span>
              ) : (
                token.value
              ),
            )}
          </p>
        ) : (
          <span className="text-muted-foreground">Template vazio</span>
        )}
        <div className="flex flex-wrap items-center gap-1">
          {shown.length > 0 ? (
            <>
              {shown.map((name) => (
                <Badge key={name} variant="neutral" className="font-mono text-[11px]">
                  {`{{${name}}}`}
                </Badge>
              ))}
              {extra > 0 && <span className="text-muted-foreground">+{extra}</span>}
            </>
          ) : (
            <span className="text-muted-foreground">Sem variáveis</span>
          )}
        </div>
      </div>
      <NodeErrorNotice
        nodeId={id}
        nodeType="prompt"
        error={status.error}
        errorStack={status.errorStack}
      />
      {status.durationMs !== undefined && (
        <p className="mt-1 text-muted-foreground text-xs">{formatDuration(status.durationMs)}</p>
      )}
      {outputs.map((port, i) => (
        <PortHandle key={port.id} port={port} type="source" index={i} count={outputs.length} />
      ))}
    </div>
  );
}

export default PromptNode;
