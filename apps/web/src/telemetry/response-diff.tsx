import { useMemo, useState } from "react";
import { Badge } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import { cn } from "../lib/cn.ts";
import { formatNumber } from "../lib/format.ts";
import { redactor } from "../lib/redact.ts";

export type DiffSide = {
  label: string;
  text: string;
  latencyMs?: number;
  tokens?: number;
  score?: number;
};

export type DiffLine = {
  id: string;
  kind: "same" | "add" | "del";
  left?: string;
  right?: string;
  lineNoLeft?: number;
  lineNoRight?: number;
};

/** Calcula diff determinístico linha a linha via LCS entre `leftText` e `rightText`. */
export function computeLineDiff(leftText: string, rightText: string): DiffLine[] {
  if (!leftText && !rightText) return [];
  const a = leftText ? leftText.split("\n") : [];
  const b = rightText ? rightText.split("\n") : [];
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i--) {
    const row = dp[i];
    if (!row) continue;
    for (let j = n - 1; j >= 0; j--) {
      row[j] =
        a[i] === b[j]
          ? (dp[i + 1]?.[j + 1] ?? 0) + 1
          : Math.max(dp[i + 1]?.[j] ?? 0, row[j + 1] ?? 0);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({
        id: `s-${i + 1}-${j + 1}`,
        kind: "same",
        left: a[i],
        right: b[j],
        lineNoLeft: i + 1,
        lineNoRight: j + 1,
      });
      i++;
      j++;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      out.push({ id: `d-${i + 1}-${j}`, kind: "del", left: a[i], lineNoLeft: i + 1 });
      i++;
    } else {
      out.push({ id: `a-${i}-${j + 1}`, kind: "add", right: b[j], lineNoRight: j + 1 });
      j++;
    }
  }
  while (i < m) {
    out.push({ id: `d-${i + 1}-${j}`, kind: "del", left: a[i], lineNoLeft: i + 1 });
    i++;
  }
  while (j < n) {
    out.push({ id: `a-${i}-${j + 1}`, kind: "add", right: b[j], lineNoRight: j + 1 });
    j++;
  }
  return out;
}

/** Resume contagens de linhas adicionadas, removidas e preservadas. */
export function diffStats(lines: DiffLine[]) {
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  for (const l of lines) {
    if (l.kind === "add") added++;
    else if (l.kind === "del") removed++;
    else unchanged++;
  }
  return { added, removed, unchanged };
}

const fmtDelta = (val: number, unit: string) =>
  `${val > 0 ? "+" : ""}${formatNumber(val, { maximumFractionDigits: 0 })}${unit}`;

/** Comparador lado a lado (e unificado) de respostas com e sem Cache/RAG. */
export function ResponseDiffViewer({
  left,
  right,
  defaultMode = "split",
  className,
}: {
  left: DiffSide;
  right: DiffSide;
  defaultMode?: "split" | "unified";
  className?: string;
}) {
  const [mode, setMode] = useState<"split" | "unified">(defaultMode);
  const lines = useMemo(() => computeLineDiff(left.text, right.text), [left.text, right.text]);
  const stats = useMemo(() => diffStats(lines), [lines]);
  const redact = redactor();

  const latencyDelta =
    left.latencyMs !== undefined && right.latencyMs !== undefined
      ? right.latencyMs - left.latencyMs
      : undefined;
  const tokensDelta =
    left.tokens !== undefined && right.tokens !== undefined
      ? right.tokens - left.tokens
      : undefined;
  const scoreDelta =
    left.score !== undefined && right.score !== undefined ? right.score - left.score : undefined;

  return (
    <section
      aria-label="Comparador de respostas"
      className={cn("grid gap-4 rounded-lg border border-border bg-surface p-4", className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold text-base">Comparador de Respostas</h2>
          <Badge variant="success">+{stats.added}</Badge>
          <Badge variant="danger">-{stats.removed}</Badge>
          {latencyDelta !== undefined && (
            <Badge variant={latencyDelta <= 0 ? "success" : "warning"}>
              {fmtDelta(latencyDelta, " ms")}
            </Badge>
          )}
          {tokensDelta !== undefined && (
            <Badge variant="neutral">{fmtDelta(tokensDelta, " tok")}</Badge>
          )}
          {scoreDelta !== undefined && (
            <Badge variant={scoreDelta >= 0 ? "success" : "warning"}>
              score {scoreDelta >= 0 ? "+" : ""}
              {formatNumber(scoreDelta, { style: "percent", maximumFractionDigits: 0 })}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant={mode === "split" ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={mode === "split"}
            onClick={() => setMode("split")}
          >
            Lado a lado
          </Button>
          <Button
            variant={mode === "unified" ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={mode === "unified"}
            onClick={() => setMode("unified")}
          >
            Unificado
          </Button>
        </div>
      </header>

      {lines.length === 0 ? (
        <p className="py-6 text-center text-muted-foreground text-sm">
          Nenhuma resposta para comparar.
        </p>
      ) : mode === "split" ? (
        <div className="grid gap-3 md:grid-cols-2">
          {(
            [
              { side: left, isRight: false },
              { side: right, isRight: true },
            ] as const
          ).map(({ side, isRight }) => (
            <article
              key={side.label}
              aria-label={side.label}
              className="grid content-start gap-2 rounded-md border border-border bg-background p-3"
            >
              <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2 text-xs">
                <span className="font-semibold">{side.label}</span>
                {side.latencyMs !== undefined && (
                  <Badge variant="neutral">{side.latencyMs} ms</Badge>
                )}
                {side.tokens !== undefined && <Badge variant="neutral">{side.tokens} tok</Badge>}
              </div>
              <ol className="grid gap-0.5 font-mono text-xs">
                {lines.map((l) => {
                  const text = isRight ? l.right : l.left;
                  if (text === undefined) return null;
                  const marker =
                    !isRight && l.kind === "del" ? "-" : isRight && l.kind === "add" ? "+" : " ";
                  const tone =
                    marker === "-"
                      ? "bg-danger/15 text-foreground"
                      : marker === "+"
                        ? "bg-success/15 text-foreground"
                        : "text-foreground";
                  return (
                    <li
                      key={`${isRight ? "r" : "l"}-${l.id}`}
                      className={cn("flex gap-2 rounded px-1.5 py-0.5", tone)}
                    >
                      <span aria-hidden="true" className="w-3 select-none font-bold">
                        {marker}
                      </span>
                      <span className="whitespace-pre-wrap">{redact.redact(text)}</span>
                    </li>
                  );
                })}
              </ol>
            </article>
          ))}
        </div>
      ) : (
        <ol
          aria-label="Diff unificado"
          className="grid gap-0.5 rounded-md border border-border bg-background p-3 font-mono text-xs"
        >
          {lines.map((l) => {
            const marker = l.kind === "del" ? "-" : l.kind === "add" ? "+" : " ";
            const text = l.kind === "del" ? l.left : (l.right ?? l.left ?? "");
            const tone =
              marker === "-"
                ? "bg-danger/15 text-foreground"
                : marker === "+"
                  ? "bg-success/15 text-foreground"
                  : "text-foreground";
            return (
              <li key={`u-${l.id}`} className={cn("flex gap-2 rounded px-1.5 py-0.5", tone)}>
                <span aria-hidden="true" className="w-3 select-none font-bold">
                  {marker}
                </span>
                <span className="whitespace-pre-wrap">{redact.redact(text ?? "")}</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
