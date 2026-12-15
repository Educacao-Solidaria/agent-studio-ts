import { useId, useMemo, useState } from "react";
import { Icon } from "../components/icons.tsx";
import { Badge, type BadgeProps } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { cn } from "../lib/cn.ts";
import { formatNumber } from "../lib/format.ts";

export type RequestStatus = "ok" | "degraded" | "error";
export type SortKey = "timestamp" | "latencyMs" | "tokens";
export type SortDir = "asc" | "desc";

export type RequestRecord = {
  id: string;
  traceId: string;
  timestamp: number;
  route: string;
  model: string;
  status: RequestStatus;
  cached: boolean;
  latencyMs: number;
  tokens: number;
};

const STATUS_BADGE: Record<RequestStatus, BadgeProps["variant"]> = {
  ok: "success",
  degraded: "warning",
  error: "danger",
};

/** Filtra requisições por texto (`traceId`, `route`, `model`), status, cache e modelo. */
export function filterRequests(
  records: RequestRecord[],
  filters: {
    query?: string;
    status?: "" | RequestStatus;
    cache?: "" | "hit" | "miss";
    model?: string;
  },
): RequestRecord[] {
  const q = filters.query?.trim().toLowerCase() ?? "";
  return records.filter((r) => {
    if (filters.status && r.status !== filters.status) return false;
    if (filters.cache === "hit" && !r.cached) return false;
    if (filters.cache === "miss" && r.cached) return false;
    if (filters.model && r.model !== filters.model) return false;
    if (q && ![r.traceId, r.route, r.model].join(" ").toLowerCase().includes(q)) return false;
    return true;
  });
}

/** Ordena requisições por coluna numérica/temporal preservando imutabilidade. */
export function sortRequests(
  records: RequestRecord[],
  key: SortKey,
  dir: SortDir,
): RequestRecord[] {
  const factor = dir === "asc" ? 1 : -1;
  return [...records].sort((a, b) => (a[key] - b[key]) * factor);
}

/** Fatia a página solicitada com limites seguros `[1, totalPages]`. */
export function paginateRequests(records: RequestRecord[], page: number, pageSize: number) {
  const size = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(records.length / size));
  const safePage = Math.max(1, Math.min(totalPages, page));
  const start = (safePage - 1) * size;
  return { items: records.slice(start, start + size), page: safePage, totalPages };
}

const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "UTC",
  });

const selectCls =
  "h-9 rounded-md border border-border bg-background px-2 text-xs focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

/** Tabela paginada de histórico de requisições com filtros, ordenação e acessibilidade WCAG AA. */
export function RequestHistoryTable({
  records,
  pageSize = 10,
  onSelect,
  className,
}: {
  records: RequestRecord[];
  pageSize?: number;
  onSelect?: (record: RequestRecord) => void;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"" | RequestStatus>("");
  const [cache, setCache] = useState<"" | "hit" | "miss">("");
  const [model, setModel] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({
    key: "timestamp",
    dir: "desc",
  });
  const [page, setPage] = useState(1);
  const uid = useId();

  const models = useMemo(() => [...new Set(records.map((r) => r.model))].sort(), [records]);
  const filtered = useMemo(
    () => filterRequests(records, { query, status, cache, model }),
    [records, query, status, cache, model],
  );
  const sorted = useMemo(() => sortRequests(filtered, sort.key, sort.dir), [filtered, sort]);
  const paged = useMemo(() => paginateRequests(sorted, page, pageSize), [sorted, page, pageSize]);

  const toggleSort = (key: SortKey) => {
    setPage(1);
    setSort((cur) =>
      cur.key === key ? { key, dir: cur.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" },
    );
  };

  const sortAttr = (key: SortKey) =>
    sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : "none";
  const sortArrow = (key: SortKey) => (sort.key === key ? (sort.dir === "asc" ? " ↑" : " ↓") : "");

  return (
    <section
      aria-label="Histórico de requisições"
      className={cn("grid gap-4 rounded-lg border border-border bg-surface p-4", className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold text-base">Histórico de Requisições</h2>
          <Badge variant="neutral">{filtered.length} registros</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-52">
            <label htmlFor={`${uid}-q`} className="sr-only">
              Buscar por trace ou rota
            </label>
            <Icon
              name="search"
              size={14}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id={`${uid}-q`}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Buscar trace_id, rota ou modelo..."
              className="h-9 pl-8 text-xs"
            />
          </div>
          <select
            aria-label="Filtrar por status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as "" | RequestStatus);
              setPage(1);
            }}
            className={selectCls}
          >
            <option value="">Status: todos</option>
            <option value="ok">ok</option>
            <option value="degraded">degraded</option>
            <option value="error">error</option>
          </select>
          <select
            aria-label="Filtrar por cache"
            value={cache}
            onChange={(e) => {
              setCache(e.target.value as "" | "hit" | "miss");
              setPage(1);
            }}
            className={selectCls}
          >
            <option value="">Cache: todos</option>
            <option value="hit">hit</option>
            <option value="miss">miss</option>
          </select>
          {models.length > 0 && (
            <select
              aria-label="Filtrar por modelo"
              value={model}
              onChange={(e) => {
                setModel(e.target.value);
                setPage(1);
              }}
              className={selectCls}
            >
              <option value="">Modelo: todos</option>
              {models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          )}
        </div>
      </header>

      {paged.items.length === 0 ? (
        <p className="py-6 text-center text-muted-foreground text-sm">
          {records.length === 0
            ? "Nenhuma requisição registrada."
            : "Nenhuma requisição corresponde aos filtros."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table
            aria-label="Tabela de histórico de requisições"
            className="w-full border-collapse text-left text-xs"
          >
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th scope="col" aria-sort={sortAttr("timestamp")} className="px-2 py-2 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("timestamp")}
                    className="hover:text-foreground"
                  >
                    Horário{sortArrow("timestamp")}
                  </button>
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  Trace / Rota
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  Modelo
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  Status
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  Cache
                </th>
                <th
                  scope="col"
                  aria-sort={sortAttr("latencyMs")}
                  className="px-2 py-2 text-right font-medium"
                >
                  <button
                    type="button"
                    onClick={() => toggleSort("latencyMs")}
                    className="hover:text-foreground"
                  >
                    Latência{sortArrow("latencyMs")}
                  </button>
                </th>
                <th
                  scope="col"
                  aria-sort={sortAttr("tokens")}
                  className="px-2 py-2 text-right font-medium"
                >
                  <button
                    type="button"
                    onClick={() => toggleSort("tokens")}
                    className="hover:text-foreground"
                  >
                    Tokens{sortArrow("tokens")}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {paged.items.map((r) => (
                <tr
                  key={r.id}
                  onClick={onSelect ? () => onSelect(r) : undefined}
                  className={cn(
                    "border-b border-border/60 last:border-0",
                    onSelect && "cursor-pointer hover:bg-muted/60",
                  )}
                >
                  <td className="whitespace-nowrap px-2 py-2 font-mono text-muted-foreground tabular-nums">
                    {fmtTime(r.timestamp)}
                  </td>
                  <td className="px-2 py-2 font-mono">
                    <span className="font-semibold">{r.traceId}</span>{" "}
                    <span className="text-muted-foreground">{r.route}</span>
                  </td>
                  <td className="px-2 py-2 font-mono">{r.model}</td>
                  <td className="px-2 py-2">
                    <Badge variant={STATUS_BADGE[r.status]}>{r.status}</Badge>
                  </td>
                  <td className="px-2 py-2">
                    <Badge variant={r.cached ? "success" : "neutral"}>
                      {r.cached ? "hit" : "miss"}
                    </Badge>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-right font-mono tabular-nums">
                    {formatNumber(r.latencyMs, { maximumFractionDigits: 0 })} ms
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-right font-mono tabular-nums">
                    {formatNumber(r.tokens, { maximumFractionDigits: 0 })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <footer className="flex items-center justify-between border-t border-border pt-3 text-xs">
        <span className="text-muted-foreground tabular-nums">
          Página {paged.page} de {paged.totalPages}
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={paged.page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Anterior
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={paged.page >= paged.totalPages}
            onClick={() => setPage((p) => Math.min(paged.totalPages, p + 1))}
          >
            Próxima
          </Button>
        </div>
      </footer>
    </section>
  );
}
