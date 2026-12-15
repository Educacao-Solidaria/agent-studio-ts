import { useCallback, useState } from "react";
import type { SSEEvent } from "../../../../src/types/sse.ts";
import { Button } from "../components/ui/button.tsx";
import { cn } from "../lib/cn.ts";
import { redactor } from "../lib/redact.ts";
import { CodeBlock } from "./code-block.tsx";

/** Evento bruto recebido do gateway, na ordem de chegada (`seq`), com o instante relativo. */
export type RawEvent = { seq: number; atMs: number; event: SSEEvent };

/** Cada evento SSE com o `event:` do gateway; cor só reforça o rótulo, nunca o substitui. */
const TONE: Record<SSEEvent["event"], string> = {
  chunk: "text-muted-foreground",
  metadata: "text-primary",
  tool_call: "text-primary",
  error: "text-danger",
  done: "text-success",
};

const perfNow = () => performance.now();

/**
 * Guarda os eventos SSE crus da sessão, só em memória (nunca persistidos nem enviados): o JSON
 * pode conter o texto do usuário. Acima de `limit`, os mais antigos saem primeiro.
 * Ao exibir, segredos reconhecidos pelo `redactor` (chaves de API, tokens) são mascarados.
 */
export function useRawEvents(limit = 500, now = perfNow) {
  const [state, setState] = useState<{ start: number; events: RawEvent[] }>({
    start: 0,
    events: [],
  });
  const record = useCallback(
    (event: SSEEvent) =>
      setState(({ start, events }) => {
        const t = now();
        const origin = events.length ? start : t;
        const last = events[events.length - 1]?.seq ?? 0;
        const next = [...events, { seq: last + 1, atMs: Math.round(t - origin), event }];
        return { start: origin, events: next.slice(-limit) };
      }),
    [limit, now],
  );
  const clear = useCallback(() => setState({ start: 0, events: [] }), []);
  return { events: state.events, record, clear };
}

/** Alterna entre a conversa renderizada e o JSON dos eventos (Enter/Espaço, como todo botão). */
export function RawModeToggle({
  raw,
  onChange,
}: {
  raw: boolean;
  onChange: (raw: boolean) => void;
}) {
  return (
    <Button
      variant={raw ? "secondary" : "ghost"}
      size="sm"
      aria-pressed={raw}
      title="Alternar entre a visualização amigável e o JSON dos eventos brutos"
      onClick={() => onChange(!raw)}
    >
      {"{ }"} JSON bruto
    </Button>
  );
}

/** Lista dos eventos SSE crus, um bloco JSON por evento, com tipo, id e tempo desde o 1º. */
export function RawEventLog({ events, className }: { events: RawEvent[]; className?: string }) {
  if (!events.length)
    return (
      <div className={cn("flex items-center justify-center p-6", className)}>
        <p className="text-center text-muted-foreground text-sm">
          Nenhum evento recebido ainda. Envie uma mensagem para ver o JSON do stream.
        </p>
      </div>
    );
  return (
    <ol
      aria-label="Eventos brutos do stream"
      className={cn("grid content-start gap-2 overflow-y-auto", className)}
    >
      {events.map(({ seq, atMs, event }) => (
        <li key={seq} className="grid gap-1 rounded-md border border-border bg-surface p-2">
          <p className="flex flex-wrap items-baseline gap-x-3 font-mono text-xs">
            <span className="text-muted-foreground">#{seq}</span>
            <span className={cn("font-semibold", TONE[event.event])}>{event.event}</span>
            {event.id && <span className="text-muted-foreground">id: {event.id}</span>}
            <span className="ml-auto text-muted-foreground">+{atMs} ms</span>
          </p>
          <CodeBlock lang="json" code={redactor().redact(JSON.stringify(event.data, null, 2))} />
        </li>
      ))}
    </ol>
  );
}
