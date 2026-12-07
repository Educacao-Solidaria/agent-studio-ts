import { Fragment, type ReactNode, useRef } from "react";
import type { ChatMessage } from "../../../../src/types/domain.ts";
import { Icon } from "../components/icons.tsx";
import { Badge, type BadgeProps } from "../components/ui/badge.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../components/ui/dialog.tsx";
import { DEFAULT_LOCALE, formatNumber } from "../lib/format.ts";
import { REDACTED, redactor } from "../lib/redact.ts";

export type RagCitation = {
  index: number;
  chunk_id: string;
  document_id?: string;
  source_uri?: string | null;
  title?: string | null;
  score: number;
  excerpt?: string;
  reference?: string | null;
  line_start?: number | null;
  line_end?: number | null;
};

const CTRL = /[\p{Cc}\p{Cf}]/gu;
const UNSAFE = /^\s*(?:javascript|data|vbscript):/i;
const QSEC = /([?&](?:api_?key|token|secret|password|auth|key)=)[^&#\s]+/gi;
const CITE_RE = /(\[(?:\d+(?:\s*,\s*\d+)*|Fonte:\s*[^\]\n]+)\])/g;
const citeCls =
  "mx-0.5 inline-flex items-center rounded border border-primary/40 bg-accent px-1.5 py-0.5 align-baseline font-medium text-accent-foreground text-xs transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";
const pillCls =
  "inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-foreground text-xs transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";
const quoteCls =
  "max-h-56 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted p-3 text-foreground text-sm";

/** Sanitiza `source_uri` removendo credenciais, tokens em query e esquemas XSS. */
export function sanitizeSourceUri(uri?: string | null): string {
  const cleaned = uri ? redactor().redact(uri.replace(CTRL, "")).trim() : "";
  if (!cleaned || UNSAFE.test(cleaned)) return "";
  try {
    const u = new URL(cleaned);
    [u.username, u.password] = ["", ""];
    return u.toString().replace(QSEC, `$1${REDACTED}`);
  } catch {
    return cleaned.replace(/\/\/[^/@\s]+@/, "//").replace(QSEC, `$1${REDACTED}`);
  }
}

/** Rótulo curto da fonte para badges e títulos de diálogo. */
export function citationSourceLabel(c: RagCitation): string {
  const leaf = sanitizeSourceUri(c.source_uri).split(/[?#]/)[0]?.split("/").filter(Boolean).pop();
  return leaf || c.title?.replace(CTRL, "").trim() || c.document_id?.trim() || c.chunk_id;
}

/** Formata score de relevância (0–1 em % + valor numérico) e variante WCAG AA. */
export function formatRelevanceScore(score: number, locale = DEFAULT_LOCALE) {
  if (!Number.isFinite(score) || score < 0)
    return { percent: "—", raw: "—", variant: "neutral" as const };
  const c = Math.min(1, score);
  return {
    percent: formatNumber(
      c,
      { style: "percent", maximumFractionDigits: c > 0 && c < 0.1 ? 1 : 0 },
      locale,
    ),
    raw: formatNumber(score, { minimumFractionDigits: 2, maximumFractionDigits: 3 }, locale),
    variant: (c >= 0.75 ? "success" : c >= 0.45 ? "primary" : "neutral") as BadgeProps["variant"],
  };
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const num = (v: unknown) => (typeof v === "number" ? v : undefined);

/** Extrai citações de payloads JSON do `brain-router-py` (`HybridSearchOutput` / `GenerateRagAnswerOutput`). */
export function parseCitationsPayload(raw: string): RagCitation[] {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!isObj(data)) return [];
  const out: RagCitation[] = [];
  const items = [
    ...(Array.isArray(data.citations) ? data.citations : []),
    ...(Array.isArray(data.results) ? data.results : []),
  ];
  for (const it of items) {
    if (!isObj(it)) continue;
    const ch = isObj(it.chunk) ? it.chunk : null;
    const id = ch ? str(ch.id) : str(it.chunk_id);
    if (!id) continue;
    const hit = out.find((c) => c.chunk_id === id);
    if (hit) {
      hit.excerpt ??= ch ? str(ch.content) : str(it.excerpt);
      continue;
    }
    const meta = ch && isObj(ch.metadata) ? ch.metadata : it;
    const pos = isObj(meta.position) ? meta.position : {};
    out.push({
      index: Math.max(1, (ch ? num(it.rank) : num(it.index)) ?? out.length + 1),
      chunk_id: id,
      document_id: str(ch ? ch.document_id : it.document_id),
      source_uri: str(meta.source_uri) ?? null,
      title: str(meta.title) ?? null,
      score: num(it.dense_score) ?? num(it.rrf_score) ?? num(it.score) ?? 0,
      excerpt: ch ? str(ch.content) : str(it.excerpt),
      reference: str(it.reference) ?? null,
      line_start: num(pos.line_start) ?? null,
      line_end: num(pos.line_end) ?? null,
    });
  }
  return out;
}

/** Coleta citações de mensagens `role: "tool"` pertencentes ao turno atual da conversa. */
export function citationsForTurn(
  messages: readonly ChatMessage[],
  targetIndex: number,
): RagCitation[] {
  let start = 0;
  for (let i = targetIndex; i >= 0; i--)
    if (messages[i]?.role === "user") {
      start = i + 1;
      break;
    }
  const nextUser = messages.findIndex((m, idx) => idx > targetIndex && m.role === "user");
  const merged: RagCitation[] = [];
  for (const m of messages.slice(start, nextUser === -1 ? messages.length : nextUser)) {
    if (m.role !== "tool") continue;
    for (const c of parseCitationsPayload(m.content))
      if (!merged.some((e) => e.chunk_id === c.chunk_id))
        merged.push({ ...c, index: merged.length + 1 });
  }
  return merged;
}

const citeBtn = (
  key: string,
  c: RagCitation,
  full: boolean,
  onClick?: (c: RagCitation) => void,
) => (
  <button key={key} type="button" onClick={() => onClick?.(c)} className={citeCls}>
    [{c.index}]{" "}
    {full ? (
      citationSourceLabel(c)
    ) : (
      <span className="sr-only">Fonte: {citationSourceLabel(c)}</span>
    )}
  </button>
);

/** Substitui marcadores `[N]` e `[Fonte: ...]` em texto plano por badges clicáveis. */
export function renderCitedSegment(
  text: string,
  keyBase: number,
  citations?: readonly RagCitation[],
  onClick?: (c: RagCitation) => void,
): ReactNode {
  if (!citations?.length) return <Fragment key={`${keyBase}-t`}>{text}</Fragment>;
  const byIndex = new Map(citations.map((c) => [c.index, c]));
  return text.split(CITE_RE).map((seg, i) => {
    if (!seg) return null;
    const key = `${keyBase}-c-${i}`;
    const m = /^\[(\d+(?:\s*,\s*\d+)*)\]$/.exec(seg);
    if (m) {
      const found = (m[1] ?? "")
        .split(",")
        .map((n) => byIndex.get(Number(n.trim())))
        .filter((c): c is RagCitation => Boolean(c));
      return found.length ? (
        found.map((c) => citeBtn(`${key}-${c.index}`, c, false, onClick))
      ) : (
        <Fragment key={key}>{seg}</Fragment>
      );
    }
    const tagged = seg.startsWith("[Fonte:")
      ? citations.find((c) => c.reference === seg || seg.includes(`#${c.chunk_id}`))
      : undefined;
    return tagged ? citeBtn(key, tagged, true, onClick) : <Fragment key={key}>{seg}</Fragment>;
  });
}

/** Detalhe estruturado de uma citação RAG (score, chunk, origem sanitizada e trecho original). */
export function RagCitationDetail({ citation }: { citation: RagCitation }) {
  const rel = formatRelevanceScore(citation.score);
  const uri = sanitizeSourceUri(citation.source_uri);
  const lines =
    citation.line_start != null && citation.line_end != null
      ? `L${citation.line_start}–L${citation.line_end}`
      : null;
  const fallback = citation.title || citation.document_id || "Fonte não informada";
  return (
    <div className="grid gap-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={rel.variant}>Relevância: {rel.percent}</Badge>
        <Badge variant="neutral">Score {rel.raw}</Badge>
        <Badge variant="neutral">#{citation.chunk_id}</Badge>
        {lines && <Badge variant="neutral">{lines}</Badge>}
      </div>
      <div className="grid gap-1">
        <span className="font-medium text-muted-foreground text-xs">Origem do documento</span>
        {!uri ? (
          <span className="text-muted-foreground text-xs">{fallback}</span>
        ) : /^https?:\/\//i.test(uri) ? (
          <a
            href={uri}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-primary text-xs underline underline-offset-2"
          >
            {uri}
          </a>
        ) : (
          <code className="break-all rounded bg-muted px-2 py-1 font-mono text-foreground text-xs">
            {uri}
          </code>
        )}
      </div>
      <div className="grid gap-1">
        <span className="font-medium text-muted-foreground text-xs">Trecho recuperado</span>
        <blockquote className={quoteCls}>
          {citation.excerpt ? redactor().redact(citation.excerpt) : "Trecho completo indisponível."}
        </blockquote>
      </div>
    </div>
  );
}

/** Modal acessível (Radix Dialog) para inspeção da citação recuperada pelo RAG. */
export function RagCitationDialog({
  citation,
  onClose,
}: {
  citation: RagCitation | null;
  onClose: () => void;
}) {
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  const last = useRef<RagCitation | null>(null);
  const open = citation !== null;
  if (open && !wasOpen.current && typeof document !== "undefined")
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  wasOpen.current = open;
  if (citation) last.current = citation;
  const shown = citation ?? last.current;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="max-w-lg"
        onCloseAutoFocus={(e) => {
          if (opener.current?.isConnected) {
            e.preventDefault();
            opener.current.focus();
          }
          opener.current = null;
        }}
      >
        <DialogTitle className="flex items-center gap-2 pr-6">
          <Icon name="search" size={18} className="shrink-0 text-primary" />
          <span>{shown ? `Fonte [${shown.index}]: ${citationSourceLabel(shown)}` : "Fonte"}</span>
        </DialogTitle>
        <DialogDescription>
          Trecho recuperado pelo RAG, metadados de origem e score de relevância.
        </DialogDescription>
        {shown && <RagCitationDetail citation={shown} />}
      </DialogContent>
    </Dialog>
  );
}

/** Barra compacta de citações disponíveis no rodapé de uma resposta RAG. */
export function RagCitationList({
  citations,
  onSelect,
}: {
  citations: readonly RagCitation[];
  onSelect: (c: RagCitation) => void;
}) {
  if (!citations.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-1">
      <span className="text-muted-foreground text-xs">Fontes:</span>
      {citations.map((c) => (
        <button
          key={`${c.index}-${c.chunk_id}`}
          type="button"
          onClick={() => onSelect(c)}
          className={pillCls}
        >
          <span className="font-semibold">[{c.index}]</span>{" "}
          <span className="max-w-36 truncate">{citationSourceLabel(c)}</span>
        </button>
      ))}
    </div>
  );
}
