import { Handle, type HandleType, Position } from "@xyflow/react";
import { Icon, type IconName } from "../components/icons.tsx";
import { Badge, type BadgeProps } from "../components/ui/badge.tsx";
import { cn } from "../lib/cn.ts";
import type { NodeExecutionState } from "./domain.ts";
import { PORT_TYPE_LABELS, type Port } from "./ports.ts";

export type StateBadge = { label: string; variant: BadgeProps["variant"]; icon: IconName };

/** Estado não é só cor: cada um tem ícone e texto (o ícone é decorativo; o texto é lido). */
export const STATES: Record<NodeExecutionState, StateBadge> = {
  idle: { label: "Ocioso", variant: "neutral", icon: "idle" },
  queued: { label: "Na fila", variant: "warning", icon: "queued" },
  running: { label: "Executando", variant: "primary", icon: "loading" },
  success: { label: "Concluído", variant: "success", icon: "success" },
  error: { label: "Erro", variant: "danger", icon: "error" },
};

/** Classes compartilhadas da caixa de qualquer nó do canvas (DefaultNode e nós especializados). */
export function nodeCardClass(selected: boolean, state: NodeExecutionState, className?: string) {
  return cn(
    "rounded-md border bg-surface px-3 py-2 text-surface-foreground shadow-sm",
    selected && "border-primary ring-1 ring-primary",
    state === "error" && "border-danger",
    className,
  );
}

/** Selo de estado de execução com ícone e texto em pt-BR. */
export function StatusBadge({ state }: { state: NodeExecutionState }) {
  const meta = STATES[state];
  return (
    <Badge variant={meta.variant} className="shrink-0 gap-1">
      <Icon
        name={meta.icon}
        size={12}
        className={cn(state === "running" && "motion-safe:animate-spin")}
      />
      {meta.label}
    </Badge>
  );
}

type PortHandleProps = { port: Port; type: HandleType; index: number; count: number };

/** Uma porta do nó: entradas à esquerda e saídas à direita, distribuídas na altura. */
export function PortHandle({ port, type, index, count }: PortHandleProps) {
  return (
    <Handle
      id={port.id}
      type={type}
      position={type === "target" ? Position.Left : Position.Right}
      style={{ top: `${((index + 1) / (count + 1)) * 100}%` }}
      title={`${port.label} (${PORT_TYPE_LABELS[port.type]})`}
    />
  );
}
