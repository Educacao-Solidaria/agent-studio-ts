import { useEffect, useId, useMemo, useState } from "react";
import { sanitizeSourceUri } from "../chat/rag-citations.tsx";
import { Icon } from "../components/icons.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { Input } from "../components/ui/input.tsx";
import { cn } from "../lib/cn.ts";
import { redactor } from "../lib/redact.ts";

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
  const uid = useId();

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

  return (
    <section
      aria-label="Navegador de documentos e chunks RAG"
      className={cn("grid gap-4 rounded-lg border border-border bg-surface p-4", className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold text-base">Navegador RAG</h2>
          <Badge variant="neutral">{groups.length} docs</Badge>
          <Badge variant="neutral">{totalChunks} chunks</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {tenants.length > 1 && (
            <select
              aria-label="Filtrar por tenant"
              value={tenant}
              onChange={(e) => setTenant(e.target.value)}
              className="h-9 rounded-md border border-border bg-background px-2 text-xs focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Todos os tenants</option>
              {tenants.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          )}
          <div className="relative min-w-56">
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
        <p className="py-8 text-center text-muted-foreground text-sm">
          {results.length === 0
            ? "Nenhum chunk indexado ou recuperado."
            : "Nenhum documento ou chunk corresponde ao filtro."}
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-[15rem_1fr]">
          <ul aria-label="Documentos indexados" className="grid content-start gap-1.5">
            {groups.map((doc) => {
              const selected = doc.documentId === activeDoc?.documentId;
              return (
                <li key={doc.documentId}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setDocId(doc.documentId)}
                    className={cn(
                      "grid w-full gap-0.5 rounded-md border px-3 py-2 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "border-primary bg-accent text-accent-foreground"
                        : "border-border bg-background hover:bg-muted",
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-xs">{doc.title}</span>
                      <Badge variant="neutral">{doc.items.length}</Badge>
                    </span>
                    {doc.sourceUri && (
                      <span className="truncate font-mono text-[11px] text-muted-foreground">
                        {doc.sourceUri}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="grid gap-3">
            <ul aria-label="Chunks do documento" className="grid gap-2">
              {activeDoc?.items.map((item) => {
                const selected = item.chunk.id === activeItem?.chunk.id;
                return (
                  <li key={item.chunk.id}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setChunkId(item.chunk.id)}
                      className={cn(
                        "grid w-full gap-1 rounded-md border px-3 py-2 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                        selected
                          ? "border-primary bg-accent/50"
                          : "border-border bg-background hover:bg-muted",
                      )}
                    >
                      <span className="flex flex-wrap items-center gap-2 font-mono text-xs">
                        <Badge variant="primary">#{item.rank}</Badge>
                        <span className="font-semibold">{item.chunk.id}</span>
                        <span className="ml-auto text-muted-foreground">
                          RRF {formatScore(item.rrf_score)}
                        </span>
                      </span>
                      <span className="line-clamp-2 text-muted-foreground text-xs">
                        {item.chunk.content}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {activeItem && (
              <aside
                aria-label="Detalhes do chunk"
                className="grid gap-2 rounded-md border border-border bg-background p-3"
              >
                <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2 font-mono text-xs">
                  <span className="font-semibold">{activeItem.chunk.id}</span>
                  <Badge variant="neutral">doc: {activeItem.chunk.document_id}</Badge>
                  <Badge variant="neutral">{activeItem.chunk.token_count ?? 0} tokens</Badge>
                  <span className="ml-auto text-muted-foreground">
                    RRF {formatScore(activeItem.rrf_score)} · Denso{" "}
                    {formatScore(activeItem.dense_score)} · Esparso{" "}
                    {formatScore(activeItem.sparse_score)}
                  </span>
                </div>
                <p className="whitespace-pre-wrap rounded bg-muted p-2.5 text-sm">
                  {activeItem.chunk.content}
                </p>
                {activeItem.chunk.metadata && Object.keys(activeItem.chunk.metadata).length > 0 && (
                  <dl className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs">
                    {Object.entries(activeItem.chunk.metadata).map(([k, v]) => (
                      <div key={k} className="flex gap-1">
                        <dt className="text-muted-foreground">{k}:</dt>
                        <dd>{redact.redact(typeof v === "string" ? v : JSON.stringify(v))}</dd>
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
