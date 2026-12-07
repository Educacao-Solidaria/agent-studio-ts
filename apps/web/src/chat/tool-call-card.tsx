import { useId, useState } from "react";
import type { ChatMessage, ToolCall } from "../../../../src/types/domain.ts";
import { Icon, type IconName } from "../components/icons.tsx";
import { cn } from "../lib/cn.ts";
import { formatDuration } from "../lib/format.ts";
import { REDACTED, redactor } from "../lib/redact.ts";

export type ToolCallStatus = "running" | "success" | "error";

export type ToolCallCardProps = {
  id?: string;
  name: string;
  status?: ToolCallStatus;
  arguments?: unknown;
  result?: unknown;
  error?: string | null;
  durationMs?: number | null;
  defaultExpanded?: boolean;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  className?: string;
};

const EXTRA_SECRET =
  /([?&](?:api_?key|token|secret|password)=)[^\s&]+|((?:authorization|x-api-key)\s*:\s*)[^\n\r]+/gi;
const SENSITIVE_KEY =
  /^(?:.*(?:api[_-]?key|secret|password|passwd|credential)|(?:access[_-]?|refresh[_-]?|id[_-]?|auth[_-]?)?token|authorization|x-api-key)$/i;

/** Remove segredos conhecidos (`sk-*`, `Bearer`, headers e query params) antes de exibir. */
export function sanitizeToolText(text: string): string {
  return redactor().redact(text).replace(EXTRA_SECRET, `$1$2${REDACTED}`);
}

function redactValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === "string") return sanitizeToolText(value);
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return "[circular]";
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, seen));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    const nonEmpty = v !== null && v !== undefined && v !== "";
    out[k] = SENSITIVE_KEY.test(k) && nonEmpty ? REDACTED : redactValue(v, seen);
  }
  return out;
}

function parseJson(raw: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch {
    return { ok: false };
  }
}

/** Formata parâmetros ou retorno como JSON legível com redação de segredos. */
export function formatToolPayload(payload: unknown): string {
  if (payload === undefined) return "";
  if (typeof payload === "string") {
    const trimmed = payload.trim();
    if (!trimmed) return "";
    const parsed = parseJson(trimmed);
    return parsed.ok
      ? sanitizeToolText(JSON.stringify(redactValue(parsed.value), null, 2))
      : sanitizeToolText(payload);
  }
  return sanitizeToolText(JSON.stringify(redactValue(payload), null, 2) ?? String(payload));
}

function extractToolError(raw: string): string | null {
  const parsed = parseJson(raw.trim());
  if (!parsed.ok || typeof parsed.value !== "object" || parsed.value === null) return null;
  const obj = parsed.value as Record<string, unknown>;
  if (typeof obj.error === "string" && obj.error.trim()) return obj.error;
  if (typeof obj.error === "object" && obj.error !== null) {
    const msg = (obj.error as Record<string, unknown>).message;
    if (typeof msg === "string" && msg.trim()) return msg;
  }
  if (obj.isError === true) {
    return typeof obj.message === "string" && obj.message.trim() ? obj.message : raw;
  }
  return null;
}

/** Indexa mensagens `role: "tool"` pelo `toolCallId` para acoplar retornos aos cartões. */
export function indexToolResults(
  messages: readonly ChatMessage[],
): ReadonlyMap<string, ChatMessage> {
  const map = new Map<string, ChatMessage>();
  for (const m of messages) if (m.role === "tool" && m.toolCallId) map.set(m.toolCallId, m);
  return map;
}

const STATUS_STYLE: Record<
  ToolCallStatus,
  { icon: IconName; label: string; cls: string; spin?: boolean }
> = {
  running: {
    icon: "loading",
    label: "Executando",
    cls: "bg-muted text-muted-foreground",
    spin: true,
  },
  success: { icon: "success", label: "Concluída", cls: "bg-success text-success-foreground" },
  error: { icon: "error", label: "Erro", cls: "border border-danger bg-surface text-danger" },
};

const btnCls =
  "flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-xs transition-colors hover:bg-muted/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const preCls =
  "max-h-48 overflow-auto rounded border border-border bg-muted p-2.5 font-mono text-foreground text-xs";
const alertCls = "rounded border border-danger bg-surface px-2.5 py-1.5 text-danger text-xs";

function CodeBox({ text, empty }: { text: string; empty: string }) {
  if (!text) return <p className="text-muted-foreground">{empty}</p>;
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: bloco rolável acessível por Tab (WCAG 2.1.1)
    <pre tabIndex={0} className={preCls}>
      {text}
    </pre>
  );
}

/** Cartão visual expansível para chamadas e retornos de MCP tools com redação de segredos. */
export function ToolCallCard(props: ToolCallCardProps) {
  const { id, name, status = "success", durationMs, className } = props;
  const [uncontrolled, setUncontrolled] = useState(props.defaultExpanded ?? false);
  const panelId = useId();
  const open = props.expanded ?? uncontrolled;
  const toggle = () => {
    const next = !open;
    if (props.expanded === undefined) setUncontrolled(next);
    props.onExpandedChange?.(next);
  };
  const badge = STATUS_STYLE[status];
  const argsText = formatToolPayload(props.arguments);
  const resultText = formatToolPayload(props.result);
  const errorText = props.error
    ? sanitizeToolText(props.error)
    : status === "error" && resultText
      ? resultText
      : null;
  const timeText = durationMs != null ? formatDuration(durationMs) : "";
  const emptyResult =
    status === "running"
      ? "Aguardando retorno da ferramenta…"
      : "Nenhum retorno detalhado registrado.";

  return (
    <div
      data-tool-id={id}
      data-status={status}
      className={cn("rounded-md border border-border bg-background text-foreground", className)}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={toggle}
        className={btnCls}
      >
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <Icon name="tool" size={14} className="shrink-0 text-muted-foreground" />
          <code className="truncate font-medium font-mono text-foreground">{name}</code>
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-sm px-2 py-0.5 font-medium text-xs",
              badge.cls,
            )}
          >
            <Icon
              name={badge.icon}
              size={12}
              className={badge.spin ? "motion-safe:animate-spin" : undefined}
            />
            {badge.label}
          </span>
          {timeText && <span className="text-muted-foreground tabular-nums">{timeText}</span>}
        </span>
        <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
          <span>{open ? "Ocultar" : "Detalhes"}</span>
          <Icon
            name="expand"
            size={14}
            className={cn("transition-transform", open && "rotate-180")}
          />
        </span>
      </button>

      {open && (
        <div id={panelId} className="grid gap-2.5 border-t px-3 py-2.5 text-xs">
          <div className="grid gap-1">
            <span className="font-medium text-muted-foreground">Parâmetros enviados</span>
            <CodeBox text={argsText} empty="Sem parâmetros informados." />
          </div>
          <div className="grid gap-1">
            <span className="font-medium text-muted-foreground">
              {status === "error" ? "Erro retornado" : "Resposta da ferramenta"}
            </span>
            {errorText ? (
              <p role="alert" className={alertCls}>
                {errorText}
              </p>
            ) : (
              <CodeBox text={resultText} empty={emptyResult} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Renderiza uma lista de `ToolCall` acoplando os respectivos retornos `role: "tool"`. */
export function ToolCallCards({
  toolCalls,
  results,
  streaming = false,
}: {
  toolCalls: readonly ToolCall[];
  results?: ReadonlyMap<string, ChatMessage>;
  streaming?: boolean;
}) {
  const calls = toolCalls.filter(Boolean);
  if (!calls.length) return null;
  return (
    <div className="grid gap-2">
      {calls.map((tc) => {
        const reply = results?.get(tc.id);
        const err = reply ? extractToolError(reply.content) : null;
        const status: ToolCallStatus = err ? "error" : reply || !streaming ? "success" : "running";
        return (
          <ToolCallCard
            key={tc.id}
            id={tc.id}
            name={tc.function.name}
            status={status}
            arguments={tc.function.arguments}
            result={err ? undefined : reply?.content}
            error={err}
          />
        );
      })}
    </div>
  );
}
