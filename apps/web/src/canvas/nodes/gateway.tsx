import type { NodeProps } from "@xyflow/react";
import { Icon } from "../../components/icons.tsx";
import { cn } from "../../lib/cn.ts";
import { formatDuration, formatNumber } from "../../lib/format.ts";
import { redactor } from "../../lib/redact.ts";
import type { GatewayNodeConfig } from "../domain.ts";
import { NODE_LABELS, type StudioFlowNode } from "../flow.ts";
import { nodeCardClass, PortHandle, StatusBadge } from "../node-chrome.tsx";
import { NodeErrorNotice } from "../node-error.tsx";
import { useLiveStatus } from "../node-status.ts";
import { NODE_PORTS } from "../ports.ts";

export type GatewayNodeProps = NodeProps<StudioFlowNode<Partial<GatewayNodeConfig>, "gateway">>;

const DEFAULT_TEMPERATURE = 0.7;
const RAW_SECRET = /^(?:sk-|bearer\s+)/i;

/** Resume a configuração do gateway OpenRouter para exibição segura no nó visual. */
export function summarizeGatewayConfig(config?: Partial<GatewayNodeConfig>) {
  const model =
    typeof config?.model === "string" && config.model.trim() ? config.model.trim() : null;
  const temperature =
    typeof config?.temperature === "number" && Number.isFinite(config.temperature)
      ? config.temperature
      : DEFAULT_TEMPERATURE;
  const maxTokens =
    typeof config?.maxTokens === "number" &&
    Number.isFinite(config.maxTokens) &&
    config.maxTokens > 0
      ? Math.trunc(config.maxTokens)
      : null;
  const stream = config?.stream !== false;
  const fallbackCount = Array.isArray(config?.fallbackModels)
    ? config.fallbackModels.filter((item) => typeof item === "string" && item.trim().length > 0)
        .length
    : 0;

  const rawKey = typeof config?.apiKeyRef === "string" ? config.apiKeyRef.trim() : "";
  const { redact, count } = redactor();
  const isSecret =
    rawKey !== "" && (redact(rawKey) !== rawKey || count() > 0 || RAW_SECRET.test(rawKey));
  const hasApiKey = rawKey !== "";
  const apiKeyLabel = !hasApiKey
    ? "Chave padrão"
    : isSecret
      ? "Chave protegida"
      : `Chave: ${rawKey}`;
  const apiKeyTitle = hasApiKey && !isSecret ? rawKey : undefined;

  return {
    model,
    temperature,
    maxTokens,
    stream,
    fallbackCount,
    hasApiKey,
    apiKeyLabel,
    apiKeyTitle,
  };
}

/**
 * Nó visual do Gateway OpenRouter. Registrado automaticamente por `canvas/node-types.ts`.
 * Exibe modelo, parâmetros (temperatura, max_tokens, streaming, fallbacks) e referência
 * da chave de API sem expor segredos no DOM ou na árvore de acessibilidade.
 */
export function GatewayNode({ id, data, selected }: GatewayNodeProps) {
  const { state: contract, error, lastExecutionDurationMs: durationMs, config } = data;
  const status = useLiveStatus(id) ?? { state: contract, error, durationMs };
  const { inputs, outputs } = NODE_PORTS.gateway;
  const summary = summarizeGatewayConfig(config);

  return (
    <div className={nodeCardClass(selected, status.state, "w-60")}>
      {inputs.map((port, i) => (
        <PortHandle key={port.id} port={port} type="target" index={i} count={inputs.length} />
      ))}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Icon name="agent" size={14} className="shrink-0 text-primary" />
          <span className="font-medium text-sm">{NODE_LABELS.gateway}</span>
        </div>
        <StatusBadge state={status.state} />
      </div>
      <div className="mt-1.5 grid gap-1 border-t pt-1.5 text-xs">
        <div className="flex items-center justify-between gap-1.5">
          <span
            className={cn(
              "truncate font-mono",
              summary.model ? "text-surface-foreground" : "text-muted-foreground",
            )}
            title={summary.model ?? undefined}
          >
            {summary.model ?? "Modelo não definido"}
          </span>
          <span className="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 font-medium text-muted-foreground">
            OpenRouter
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-muted-foreground tabular-nums">
          <span>Temp. {formatNumber(summary.temperature, { maximumFractionDigits: 2 })}</span>
          <span aria-hidden="true">·</span>
          <span>
            {summary.maxTokens !== null ? `Max ${formatNumber(summary.maxTokens)}` : "Max livre"}
          </span>
          <span aria-hidden="true">·</span>
          <span>{summary.stream ? "Stream" : "Batch"}</span>
          {summary.fallbackCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>+{summary.fallbackCount} reserva</span>
            </>
          )}
        </div>
        <span
          className={cn(
            "truncate",
            summary.hasApiKey ? "text-surface-foreground" : "text-muted-foreground",
          )}
          title={summary.apiKeyTitle}
        >
          {summary.apiKeyLabel}
        </span>
      </div>
      <NodeErrorNotice
        nodeId={id}
        nodeType="gateway"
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

export default GatewayNode;
