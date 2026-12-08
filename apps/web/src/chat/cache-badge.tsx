import type { ChatMessage } from "../../../../src/types/domain.ts";
import { Icon } from "../components/icons.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { cn } from "../lib/cn.ts";
import { formatDuration, formatNumber } from "../lib/format.ts";

/** Resultado do cache semântico numa resposta terminada. */
export type CacheOutcome =
  | { status: "hit"; durationMs?: number; savedMs?: number }
  | { status: "miss"; durationMs?: number };

const finiteMs = (value: number | undefined) =>
  value !== undefined && Number.isFinite(value) && value >= 0 ? value : undefined;

const isAnswer = (m: ChatMessage) => m.role === "assistant" && m.metadata?.cached !== undefined;

/**
 * Referência do "tempo sem cache": a mediana da duração das respostas geradas pelo modelo (miss)
 * na conversa. Mediana, não média: uma resposta lenta isolada não infla a economia. Sem nenhuma
 * miss medida não há referência, e a economia fica desconhecida em vez de inventada.
 */
export function missBaseline(messages: readonly ChatMessage[]): number | undefined {
  const durations = messages
    .filter((m) => isAnswer(m) && m.metadata?.cached === false)
    .flatMap((m) => {
      const ms = finiteMs(m.metadata?.durationMs);
      return ms === undefined ? [] : [ms];
    })
    .sort((a, b) => a - b);
  if (!durations.length) return undefined;
  const mid = Math.floor(durations.length / 2);
  return durations.length % 2
    ? durations[mid]
    : ((durations[mid - 1] ?? 0) + (durations[mid] ?? 0)) / 2;
}

/** Hit/miss de uma resposta; `null` enquanto ela não terminou (sem `metadata.cached`). */
export function cacheOutcome(message: ChatMessage, baselineMs?: number): CacheOutcome | null {
  if (!isAnswer(message)) return null;
  const durationMs = finiteMs(message.metadata?.durationMs);
  if (!message.metadata?.cached) return { status: "miss", durationMs };
  const base = finiteMs(baselineMs);
  const savedMs =
    base !== undefined && durationMs !== undefined ? Math.max(0, base - durationMs) : undefined;
  return { status: "hit", durationMs, savedMs };
}

export type CacheSummary = { hits: number; total: number; savedMs?: number };

/** Totais da conversa: hits sobre respostas terminadas e a soma do tempo economizado conhecido. */
export function cacheSummary(messages: readonly ChatMessage[]): CacheSummary {
  const baseline = missBaseline(messages);
  let hits = 0;
  let total = 0;
  let savedMs: number | undefined;
  for (const m of messages) {
    const outcome = cacheOutcome(m, baseline);
    if (!outcome) continue;
    total++;
    if (outcome.status !== "hit") continue;
    hits++;
    if (outcome.savedMs !== undefined) savedMs = (savedMs ?? 0) + outcome.savedMs;
  }
  return { hits, total, savedMs };
}

function detailOf(outcome: CacheOutcome) {
  if (outcome.status === "hit" && outcome.savedMs !== undefined && outcome.savedMs > 0) {
    return `${formatDuration(outcome.savedMs)} economizados`;
  }
  if (outcome.durationMs === undefined) return null;
  return `${outcome.status === "hit" ? "em" : "gerada em"} ${formatDuration(outcome.durationMs)}`;
}

export type CacheBadgeProps = { outcome: CacheOutcome | null; className?: string };

/**
 * Selo de hit/miss do cache semântico. No hit, destaque verde com o tempo economizado em relação
 * às respostas geradas; no miss, selo neutro com a duração. O texto visível já diz tudo (cor nunca
 * é a única pista) e o leitor de tela ouve a frase completa.
 */
export function CacheBadge({ outcome, className }: CacheBadgeProps) {
  if (!outcome) return null;
  const hit = outcome.status === "hit";
  const detail = detailOf(outcome);
  return (
    <span
      data-cache={outcome.status}
      className={cn("inline-flex items-center gap-1.5 text-xs", className)}
    >
      <Badge
        variant={hit ? "success" : "neutral"}
        className={cn("gap-1", hit && "ring-2 ring-success/30")}
      >
        {hit && <Icon name="cache" size={12} />}
        {hit ? "Cache" : "Sem cache"}
        <span className="sr-only">
          {hit ? ": resposta instantânea do cache semântico" : ": resposta gerada pelo modelo"}
        </span>
      </Badge>
      {detail && <span className="text-muted-foreground tabular-nums">{detail}</span>}
    </span>
  );
}

/** Resumo do rodapé: quantas respostas vieram do cache e quanto tempo isso poupou. */
export function CacheSavingsSummary({
  summary,
  className,
}: {
  summary: CacheSummary;
  className?: string;
}) {
  if (!summary.total) return null;
  const saved =
    summary.savedMs !== undefined && summary.savedMs > 0
      ? ` · ${formatDuration(summary.savedMs)} economizados`
      : "";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-muted-foreground text-xs tabular-nums",
        className,
      )}
    >
      <Icon name="cache" />
      Cache: {formatNumber(summary.hits)} de {formatNumber(summary.total)}
      {summary.total === 1 ? " resposta" : " respostas"}
      {saved}
    </span>
  );
}
