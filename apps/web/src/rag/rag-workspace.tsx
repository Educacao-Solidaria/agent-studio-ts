import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../components/icons.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { FileUpload } from "./file-upload.tsx";
import { RagBrowser, type RagSearchResult } from "./rag-browser.tsx";

const EXAMPLE_QUERY = "Interface vs classe abstrata em TypeScript";
const QUICK_QUERIES = [
  "Interface vs classe abstrata",
  "Type guards e discriminated unions",
  "Generics com extends e infer",
  "Promise.all vs Promise.allSettled",
  "Como funciona o Agent Studio?",
] as const;

export function RagWorkspace() {
  const [query, setQuery] = useState(EXAMPLE_QUERY);
  const [results, setResults] = useState<RagSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [totalFound, setTotalFound] = useState<number | null>(null);
  const [showUpload, setShowUpload] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);

  const runSearch = useCallback(async (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;

    setSearching(true);
    setError(null);
    setSearched(true);
    try {
      const response = await fetch("/api/v1/search", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ query: trimmed, top_k: 5, alpha: 0.5 }),
        signal: controller.signal,
      });
      const json = (await response.json().catch(() => null)) as {
        results?: RagSearchResult[];
        total_found?: number;
        execution_time_ms?: number;
        error?: { message?: string };
      } | null;
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setResults([]);
        setElapsedMs(null);
        setTotalFound(null);
        setError(json?.error?.message ?? `Erro na busca RAG (HTTP ${response.status}).`);
        return;
      }
      const next = Array.isArray(json?.results) ? json.results : [];
      setResults(next);
      setTotalFound(typeof json?.total_found === "number" ? json.total_found : next.length);
      setElapsedMs(
        typeof json?.execution_time_ms === "number" ? Math.round(json.execution_time_ms) : null,
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (controller.signal.aborted) return;
      setResults([]);
      setElapsedMs(null);
      setTotalFound(null);
      setError("Sem conexão com o serviço RAG (/api/v1/search).");
    } finally {
      if (activeRequest.current === controller) {
        setSearching(false);
        activeRequest.current = null;
      }
    }
  }, []);

  useEffect(() => {
    void runSearch(EXAMPLE_QUERY);
    return () => {
      activeRequest.current?.abort();
    };
  }, [runSearch]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runSearch(query);
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 p-gutter">
        <section className="grid gap-4 rounded-xl border border-border bg-surface p-4 sm:p-5">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold text-base text-foreground">
                  Base de Conhecimento RAG
                </h2>
                <Badge variant="neutral">pgvector + texto · RRF</Badge>
              </div>
              <p className="text-muted-foreground text-sm">
                Busca híbrida com leitura formatada em Markdown e inspeção de relevância por trecho.
              </p>
            </div>
            <Button
              type="button"
              variant={showUpload ? "secondary" : "primary"}
              size="sm"
              aria-expanded={showUpload}
              onClick={() => setShowUpload((open) => !open)}
            >
              <Icon name={showUpload ? "close" : "add"} size={15} />
              {showUpload ? "Fechar envio" : "Indexar documentos"}
            </Button>
          </header>

          {showUpload && (
            <div className="grid gap-3 rounded-lg border border-border bg-background p-4">
              <div className="space-y-0.5">
                <h3 className="font-semibold text-foreground text-sm">
                  Enviar arquivos para o RAG
                </h3>
                <p className="text-muted-foreground text-xs">
                  Envie arquivos <code>.md</code>, <code>.txt</code> ou <code>.json</code> para o
                  brain-router (PostgreSQL + pgvector).
                </p>
              </div>
              <FileUpload />
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-wrap gap-2">
            <Input
              aria-label="Consulta RAG"
              placeholder="Ex.: Interface vs classe abstrata em TypeScript"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="min-w-56 flex-1"
            />
            <Button type="submit" disabled={searching || !query.trim()}>
              <Icon name="search" size={16} />
              {searching ? "Buscando…" : "Buscar"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={searching}
              onClick={() => {
                setQuery(EXAMPLE_QUERY);
                void runSearch(EXAMPLE_QUERY);
              }}
            >
              Testar exemplo
            </Button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <fieldset
              className="flex flex-wrap items-center gap-1.5"
              aria-label="Consultas rápidas"
            >
              <span className="mr-1 font-medium text-muted-foreground text-xs">
                Testes rápidos:
              </span>
              {QUICK_QUERIES.map((preset) => {
                const active = query.trim().toLowerCase() === preset.toLowerCase();
                return (
                  <Button
                    key={preset}
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={searching}
                    className={
                      active
                        ? "h-7 border border-primary bg-accent px-2.5 text-accent-foreground text-xs"
                        : "h-7 border border-border bg-background px-2.5 text-foreground text-xs hover:bg-muted"
                    }
                    onClick={() => {
                      setQuery(preset);
                      void runSearch(preset);
                    }}
                  >
                    {preset}
                  </Button>
                );
              })}
            </fieldset>

            {searched && !searching && !error && results.length > 0 && (
              <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {totalFound ?? results.length} trechos
                {elapsedMs !== null ? ` · ${elapsedMs} ms` : ""}
              </p>
            )}
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-md border border-danger/40 bg-danger/10 p-3 text-danger text-sm"
            >
              {error}
            </p>
          ) : null}
        </section>

        {searching && results.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface p-8 text-center text-muted-foreground text-sm">
            Consultando base vetorial e lexical…
          </div>
        ) : !searched ? (
          <div className="rounded-xl border border-border bg-surface p-8 text-center text-muted-foreground text-sm">
            Clique em <strong>Testar exemplo</strong> ou escolha um teste rápido acima para explorar
            os documentos indexados no RAG.
          </div>
        ) : results.length > 0 ? (
          <RagBrowser results={results} />
        ) : !searching && !error ? (
          <div className="rounded-xl border border-border bg-surface p-8 text-center text-muted-foreground text-sm">
            Nenhum trecho encontrado para essa consulta. Tente outro termo ou clique em{" "}
            <strong>Indexar documentos</strong> acima.
          </div>
        ) : null}
      </div>
    </div>
  );
}
