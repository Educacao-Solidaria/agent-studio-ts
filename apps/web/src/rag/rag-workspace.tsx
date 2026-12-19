import { type FormEvent, useState } from "react";
import { Icon } from "../components/icons.tsx";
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

  async function runSearch(term: string) {
    const trimmed = term.trim();
    if (!trimmed) return;
    setSearching(true);
    setError(null);
    setSearched(true);
    try {
      const response = await fetch("/api/v1/search", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ query: trimmed, top_k: 5, alpha: 0.5 }),
      });
      const json = (await response.json().catch(() => null)) as {
        results?: RagSearchResult[];
        error?: { message?: string };
      } | null;
      if (!response.ok) {
        setResults([]);
        setError(json?.error?.message ?? `Erro na busca RAG (HTTP ${response.status}).`);
        return;
      }
      setResults(Array.isArray(json?.results) ? json.results : []);
    } catch {
      setResults([]);
      setError("Sem conexão com o serviço RAG (/api/v1/search).");
    } finally {
      setSearching(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runSearch(query);
  }

  return (
    <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-gutter lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
      <section className="grid content-start gap-3 rounded-lg border border-border bg-surface p-4">
        <header className="space-y-1">
          <h2 className="font-semibold text-base">Indexar documentos</h2>
          <p className="text-muted-foreground text-sm">
            Envie arquivos <code>.md</code>, <code>.txt</code> ou <code>.json</code> para o
            brain-router (PostgreSQL + pgvector).
          </p>
        </header>
        <FileUpload />
      </section>

      <section className="grid content-start gap-4 rounded-lg border border-border bg-surface p-4">
        <header className="space-y-1">
          <h2 className="font-semibold text-base">Busca híbrida (pgvector + texto)</h2>
          <p className="text-muted-foreground text-sm">
            Teste a recuperação vetorial e lexical combinada por RRF diretamente na base indexada.
          </p>
        </header>

        <form onSubmit={handleSubmit} className="flex flex-wrap gap-2">
          <Input
            aria-label="Consulta RAG"
            placeholder="Ex.: Como funciona o Agent Studio?"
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

        <fieldset className="flex flex-wrap items-center gap-1.5" aria-label="Consultas rápidas">
          <span className="text-muted-foreground text-xs">Testes rápidos:</span>
          {QUICK_QUERIES.map((preset) => (
            <Button
              key={preset}
              type="button"
              variant="ghost"
              size="sm"
              disabled={searching}
              className="h-7 border border-border px-2.5 text-xs"
              onClick={() => {
                setQuery(preset);
                void runSearch(preset);
              }}
            >
              {preset}
            </Button>
          ))}
        </fieldset>

        {error ? (
          <p
            role="alert"
            className="rounded-md border border-danger/40 bg-danger/10 p-3 text-danger text-sm"
          >
            {error}
          </p>
        ) : null}

        {!searched ? (
          <p className="text-muted-foreground text-sm">
            Clique em <strong>Testar exemplo</strong> ou digite uma pergunta para consultar os
            documentos indexados no RAG.
          </p>
        ) : results.length > 0 ? (
          <RagBrowser results={results} />
        ) : !searching && !error ? (
          <p className="text-muted-foreground text-sm">
            Nenhum trecho encontrado para essa consulta. Tente outro termo ou indexe um documento ao
            lado.
          </p>
        ) : null}
      </section>
    </div>
  );
}
