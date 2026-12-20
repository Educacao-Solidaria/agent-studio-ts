import { useEffect, useId, useMemo, useRef, useState } from "react";
import { sanitizeSourceUri } from "../chat/rag-citations.tsx";
import { Icon } from "../components/icons.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { Input } from "../components/ui/input.tsx";
import { cn } from "../lib/cn.ts";
import { redactor } from "../lib/redact.ts";
import { extractChunkHeading, MarkdownView, stripMarkdown } from "./markdown-view.tsx";

export type RagChunk = {
  id: string;
  document_id: string;
  content: string;
  token_count?: number;
  metadata?: Record<string, unknown>;
};

export type RagSearchResult = {
  chunk: RagChunk;
  dense_score?: number | null;
  sparse_score?: number | null;
  rrf_score: number;
  rank: number;
};

export type RagDocGroup = {
  documentId: string;
  title: string;
  sourceUri: string;
  tenantId?: string;
  items: RagSearchResult[];
};

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
export const formatScore = (v?: number | null) =>
  typeof v === "number" && Number.isFinite(v) ? v.toFixed(3) : "—";

function lineRangeOf(meta?: Record<string, unknown>): string | undefined {
  const pos = meta?.position;
  if (!pos || typeof pos !== "object") return undefined;
  const start = (pos as Record<string, unknown>).line_start;
  const end = (pos as Record<string, unknown>).line_end;
  if (typeof start === "number" && typeof end === "number" && Number.isFinite(start)) {
    return start === end ? `Linha ${start}` : `Linhas ${start}–${end}`;
  }
  return undefined;
}

function relevanceBadge(item: RagSearchResult): { label: string; high: boolean } | undefined {
  if (typeof item.dense_score === "number" && Number.isFinite(item.dense_score)) {
    const pct = Math.max(0, Math.min(100, Math.round(item.dense_score * 100)));
    return { label: `${pct}% semântico`, high: item.dense_score >= 0.65 };
  }
  return undefined;
}

/** Agrupa resultados `SearchResult` por `document_id`, sanitiza URIs e aplica filtro textual. */
export function groupByDocument(
  results: RagSearchResult[],
  query = "",
  tenant = "",
): RagDocGroup[] {
  const q = query.trim().toLowerCase();
  const map = new Map<string, RagDocGroup>();

  for (const res of results) {
    const meta = res.chunk.metadata ?? {};
    const tenantId = str(meta.tenant_id);
    if (tenant && tenantId !== tenant) continue;

    const sourceUri = sanitizeSourceUri(str(meta.source_uri));
    const title = str(meta.title) || sourceUri.split("/").pop() || res.chunk.document_id;
    if (
      q &&
      ![res.chunk.document_id, title, sourceUri, res.chunk.content, res.chunk.id]
        .join(" ")
        .toLowerCase()
        .includes(q)
    ) {
      continue;
    }

    let group = map.get(res.chunk.document_id);
    if (!group) {
      group = { documentId: res.chunk.document_id, title, sourceUri, tenantId, items: [] };
      map.set(res.chunk.document_id, group);
    }
    group.items.push(res);
  }

  for (const g of map.values()) g.items.sort((a, b) => a.rank - b.rank);
  return [...map.values()];
}

function ScoreMeter({ label, score }: { label: string; score: number }) {
  const pct = Math.max(0, Math.min(100, Math.round(score * 100)));
  return (
    <div className="flex items-center gap-2">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full transition-all",
            score >= 0.65 ? "bg-success" : "bg-primary",
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="font-mono text-[11px] text-foreground tabular-nums">{pct}%</span>
    </div>
  );
}

export function RagBrowser({
  results,
  initialDocId,
  initialChunkId,
  className,
}: {
  results: RagSearchResult[];
  initialDocId?: string;
  initialChunkId?: string;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const [tenant, setTenant] = useState("");
  const [viewMode, setViewMode] = useState<"markdown" | "raw">("markdown");
  const [copiedChunk, setCopiedChunk] = useState(false);
  const copyTimerRef = useRef<number | undefined>(undefined);
  const uid = useId();

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const tenants = useMemo(
    () =>
      [
        ...new Set(results.map((r) => str(r.chunk.metadata?.tenant_id)).filter(Boolean)),
      ] as string[],
    [results],
  );
  const groups = useMemo(() => groupByDocument(results, query, tenant), [results, query, tenant]);
  const [docId, setDocId] = useState(initialDocId ?? groups[0]?.documentId ?? "");
  const activeDoc = groups.find((g) => g.documentId === docId) ?? groups[0];

  const [chunkId, setChunkId] = useState(initialChunkId ?? activeDoc?.items[0]?.chunk.id ?? "");
  useEffect(() => {
    if (activeDoc && !activeDoc.items.some((i) => i.chunk.id === chunkId)) {
      setChunkId(activeDoc.items[0]?.chunk.id ?? "");
    }
  }, [activeDoc, chunkId]);

  const activeItem = activeDoc?.items.find((i) => i.chunk.id === chunkId) ?? activeDoc?.items[0];
  const totalChunks = groups.reduce((acc, g) => acc + g.items.length, 0);
  const redact = redactor();
  const activeLineRange = lineRangeOf(activeItem?.chunk.metadata);
  const activeRelevance = activeItem ? relevanceBadge(activeItem) : undefined;

  async function handleCopyChunk() {
    if (!activeItem) return;
    try {
      await navigator.clipboard?.writeText(activeItem.chunk.content);
      setCopiedChunk(true);
      if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedChunk(false), 1500);
    } catch {
      setCopiedChunk(false);
    }
  }

  return (
    <section
      aria-label="Navegador de documentos e chunks RAG"
      className={cn(
        "grid min-w-0 gap-4 overflow-hidden rounded-xl border border-border bg-surface p-4",
        className,
      )}
    >
      <header className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-border border-b pb-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="font-semibold text-base">Navegador RAG</h2>
          <Badge variant="neutral">{groups.length} docs</Badge>
          <Badge variant="neutral">{totalChunks} chunks</Badge>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {tenants.length > 1 && (
            <select
              aria-label="Filtrar por tenant"
              value={tenant}
              onChange={(e) => setTenant(e.target.value)}
              className="h-9 rounded-md border border-border bg-background px-2.5 text-xs focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Todos os tenants</option>
              {tenants.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          )}
          <div className="relative min-w-56 flex-1 sm:w-72 sm:flex-none">
            <label htmlFor={`${uid}-q`} className="sr-only">
              Filtrar documentos e chunks
            </label>
            <Icon
              name="search"
              size={14}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id={`${uid}-q`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrar por documento, URI ou texto..."
              className="h-9 pl-8 text-xs"
            />
          </div>
        </div>
      </header>

      {groups.length === 0 ? (
        <p className="py-10 text-center text-muted-foreground text-sm">
          {results.length === 0
            ? "Nenhum chunk indexado ou recuperado."
            : "Nenhum documento ou chunk corresponde ao filtro."}
        </p>
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <div className="grid min-w-0 content-start gap-2">
            <p className="px-1 font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
              Documentos
            </p>
            <ul aria-label="Documentos indexados" className="grid min-w-0 content-start gap-2">
              {groups.map((doc) => {
                const selected = doc.documentId === activeDoc?.documentId;
                return (
                  <li key={doc.documentId} className="min-w-0">
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setDocId(doc.documentId)}
                      className={cn(
                        "grid w-full min-w-0 gap-1 overflow-hidden rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                        selected
                          ? "border-primary bg-accent text-accent-foreground"
                          : "border-border bg-background hover:bg-muted",
                      )}
                    >
                      <span className="flex min-w-0 items-center justify-between gap-2">
                        <span
                          className="min-w-0 flex-1 truncate font-medium text-xs"
                          title={doc.title}
                        >
                          {doc.title}
                        </span>
                        <Badge variant={selected ? "primary" : "neutral"} className="shrink-0">
                          {doc.items.length}
                        </Badge>
                      </span>
                      {doc.sourceUri && (
                        <span
                          className={cn(
                            "block min-w-0 truncate font-mono text-[11px]",
                            selected ? "text-accent-foreground/80" : "text-muted-foreground",
                          )}
                          title={doc.sourceUri}
                        >
                          {doc.sourceUri}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="grid min-w-0 content-start gap-4">
            <div className="grid min-w-0 gap-2">
              <p className="px-1 font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
                Trechos recuperados ({activeDoc?.items.length ?? 0})
              </p>
              <ul aria-label="Chunks do documento" className="grid min-w-0 gap-2">
                {activeDoc?.items.map((item) => {
                  const selected = item.chunk.id === activeItem?.chunk.id;
                  const heading = extractChunkHeading(item.chunk.content);
                  const preview = stripMarkdown(item.chunk.content);
                  const rel = relevanceBadge(item);
                  return (
                    <li key={item.chunk.id} className="min-w-0">
                      <button
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setChunkId(item.chunk.id)}
                        className={cn(
                          "grid w-full min-w-0 gap-1.5 overflow-hidden rounded-lg border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                          selected
                            ? "border-primary bg-accent text-accent-foreground"
                            : "border-border bg-background hover:bg-muted",
                        )}
                      >
                        <span className="flex min-w-0 flex-wrap items-center gap-2">
                          <Badge variant="primary" className="shrink-0 tabular-nums">
                            #{item.rank}
                          </Badge>
                          {heading && (
                            <span
                              className="min-w-0 max-w-full truncate font-medium text-foreground text-xs"
                              title={heading}
                            >
                              {heading}
                            </span>
                          )}
                          <span
                            className={cn(
                              "min-w-0 max-w-64 truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground",
                              selected && "bg-background/80 text-foreground",
                            )}
                            title={item.chunk.id}
                          >
                            {item.chunk.id}
                          </span>
                          <span className="ml-auto flex shrink-0 items-center gap-2">
                            {rel && (
                              <Badge
                                variant={rel.high ? "success" : "neutral"}
                                className="tabular-nums"
                              >
                                {rel.label}
                              </Badge>
                            )}
                            <span
                              className={cn(
                                "font-mono text-[11px] tabular-nums",
                                selected ? "text-accent-foreground/80" : "text-muted-foreground",
                              )}
                            >
                              RRF {formatScore(item.rrf_score)}
                            </span>
                          </span>
                        </span>
                        <span
                          className={cn(
                            "line-clamp-2 min-w-0 break-words text-xs leading-relaxed",
                            selected ? "text-accent-foreground/90" : "text-muted-foreground",
                          )}
                        >
                          {preview}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            {activeItem && (
              <aside
                aria-label="Detalhes do chunk"
                className="grid min-w-0 gap-4 rounded-xl border border-border bg-background p-4 sm:p-5"
              >
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-3 border-border border-b pb-3">
                  <div className="grid min-w-0 gap-1.5">
                    <h3 className="truncate font-semibold text-foreground text-sm">
                      {activeDoc?.title ?? activeItem.chunk.document_id}
                    </h3>
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <Badge variant="neutral" className="tabular-nums">
                        {activeItem.chunk.token_count ?? 0} tokens
                      </Badge>
                      {activeLineRange && (
                        <Badge variant="neutral" className="tabular-nums">
                          {activeLineRange}
                        </Badge>
                      )}
                      <span
                        className="max-w-64 truncate rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
                        title={activeItem.chunk.id}
                      >
                        {activeItem.chunk.id}
                      </span>
                      <span
                        className="max-w-44 truncate rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
                        title={`doc: ${activeItem.chunk.document_id}`}
                      >
                        doc: {activeItem.chunk.document_id}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-md border border-border bg-surface p-0.5">
                      <button
                        type="button"
                        aria-pressed={viewMode === "markdown"}
                        onClick={() => setViewMode("markdown")}
                        className={cn(
                          "rounded px-2.5 py-1 font-medium text-xs transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                          viewMode === "markdown"
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Markdown
                      </button>
                      <button
                        type="button"
                        aria-pressed={viewMode === "raw"}
                        onClick={() => setViewMode("raw")}
                        className={cn(
                          "rounded px-2.5 py-1 font-medium text-xs transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                          viewMode === "raw"
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Texto bruto
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyChunk()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 font-medium text-xs text-foreground transition-colors hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Icon name={copiedChunk ? "success" : "copy"} size={13} />
                      {copiedChunk ? "Copiado" : "Copiar"}
                    </button>
                  </div>
                </div>

                <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-border/80 bg-surface px-3 py-2">
                  <div className="flex flex-wrap items-center gap-3">
                    {activeRelevance && (
                      <Badge variant={activeRelevance.high ? "success" : "neutral"}>
                        {activeRelevance.high ? "Alta relevância" : "Relevância moderada"}
                      </Badge>
                    )}
                    {typeof activeItem.dense_score === "number" &&
                      Number.isFinite(activeItem.dense_score) && (
                        <ScoreMeter label="Denso" score={activeItem.dense_score} />
                      )}
                    {typeof activeItem.sparse_score === "number" &&
                      Number.isFinite(activeItem.sparse_score) && (
                        <ScoreMeter label="Esparso" score={activeItem.sparse_score} />
                      )}
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    RRF {formatScore(activeItem.rrf_score)} · Denso{" "}
                    {formatScore(activeItem.dense_score)} · Esparso{" "}
                    {formatScore(activeItem.sparse_score)}
                  </span>
                </div>

                {viewMode === "markdown" ? (
                  <div className="max-h-[34rem] min-w-0 overflow-y-auto rounded-lg border border-border/80 bg-surface px-5 py-4">
                    <MarkdownView content={activeItem.chunk.content} />
                  </div>
                ) : (
                  <pre className="max-h-[34rem] min-w-0 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border/80 bg-muted p-4 font-mono text-foreground text-xs leading-relaxed">
                    {activeItem.chunk.content}
                  </pre>
                )}

                {activeItem.chunk.metadata && Object.keys(activeItem.chunk.metadata).length > 0 && (
                  <dl className="flex min-w-0 flex-wrap gap-x-4 gap-y-1.5 border-border/80 border-t pt-3 font-mono text-[11px] text-muted-foreground">
                    {Object.entries(activeItem.chunk.metadata).map(([k, v]) => (
                      <div key={k} className="flex min-w-0 max-w-full gap-1">
                        <dt className="shrink-0 font-medium text-foreground/80">{k}:</dt>
                        <dd className="min-w-0 break-all">
                          {redact.redact(typeof v === "string" ? v : JSON.stringify(v))}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </aside>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
