import { type FormEvent, useId, useMemo, useState } from "react";
import { Icon } from "../components/icons.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { Textarea } from "../components/ui/textarea.tsx";
import { cn } from "../lib/cn.ts";
import { datedFileName, downloadFile } from "../lib/download.ts";
import { redactor } from "../lib/redact.ts";

export type EnvVar = { key: string; value: string; secret?: boolean };

const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const SECRET_KEY_RE = /(_KEY|_SECRET|_TOKEN|_PASSWORD|_PASS|_DSN|API_KEY|AUTH|PRIVATE)/i;

/** Valida nomes de variáveis POSIX/Docker (`[A-Za-z_][A-Za-z0-9_]*`). */
export const isValidEnvKey = (key: string) => ENV_KEY_RE.test(key);

/** Identifica chaves ou valores com formato provável de segredo. */
export function looksLikeSecret(key: string, value = ""): boolean {
  if (SECRET_KEY_RE.test(key)) return true;
  const r = redactor();
  r.redact(value);
  return r.count() > 0;
}

/** Mascara valores secretos mantendo feedback visual sem expor tamanho real. */
export const maskEnvValue = (value: string) => (value.length > 0 ? "••••••••" : "");

function unquoteValue(raw: string): string {
  const s = raw.trim();
  if (s.length >= 2 && ((s[0] === '"' && s.at(-1) === '"') || (s[0] === "'" && s.at(-1) === "'")))
    return s.slice(1, -1).replace(/\\n/g, "\n");
  const comment = s.indexOf(" #");
  return (comment >= 0 ? s.slice(0, comment) : s).trim();
}

/** Faz o parse de texto `.env`, ignorando comentários/linhas vazias e reportando linhas inválidas. */
export function parseDotEnv(raw: string): { entries: EnvVar[]; invalidLines: number[] } {
  const entries: EnvVar[] = [];
  const invalidLines: number[] = [];
  raw.split(/\r?\n/).forEach((rawLine, i) => {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) return;
    const norm = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eq = norm.indexOf("=");
    const key = eq > 0 ? norm.slice(0, eq).trim() : "";
    if (eq <= 0 || !isValidEnvKey(key)) {
      invalidLines.push(i + 1);
      return;
    }
    const value = unquoteValue(norm.slice(eq + 1));
    entries.push({ key, value, secret: looksLikeSecret(key, value) });
  });
  return { entries, invalidLines };
}

/** Serializa variáveis para `.env`, ocultando segredos por padrão. */
export function formatDotEnv(entries: EnvVar[], options: { redactSecrets?: boolean } = {}): string {
  const redact = options.redactSecrets ?? true;
  return entries
    .map((e) => {
      const v =
        e.secret && redact
          ? "[REDACTED]"
          : /[\s#"'\n]/.test(e.value)
            ? `"${e.value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`
            : e.value;
      return `${e.key}=${v}`;
    })
    .join("\n");
}

export function EnvManager({
  initialEntries = [],
  entries: controlled,
  onChange,
  defaultImportOpen = false,
  className,
}: {
  initialEntries?: EnvVar[];
  entries?: EnvVar[];
  onChange?: (entries: EnvVar[]) => void;
  defaultImportOpen?: boolean;
  className?: string;
}) {
  const [internal, setInternal] = useState<EnvVar[]>(initialEntries);
  const items = controlled ?? internal;
  const commit = (next: EnvVar[]) => {
    if (!controlled) setInternal(next);
    onChange?.(next);
  };
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState({ key: "", value: "", secret: false, error: "" });
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<{ key: string; value: string } | null>(null);
  const [imp, setImp] = useState({ open: defaultImportOpen, text: "", warn: "" });
  const [redactExport, setRedactExport] = useState(true);
  const uid = useId();
  const q = search.trim().toLowerCase();
  const filtered = useMemo(
    () => (q ? items.filter((item) => item.key.toLowerCase().includes(q)) : items),
    [items, q],
  );

  const handleAdd = (e: FormEvent) => {
    e.preventDefault();
    const key = draft.key.trim();
    if (!isValidEnvKey(key))
      return setDraft((d) => ({ ...d, error: "Nome inválido (use A-Z, 0-9 e _)." }));
    if (items.some((item) => item.key === key))
      return setDraft((d) => ({ ...d, error: `A variável ${key} já existe.` }));
    const secret = draft.secret || looksLikeSecret(key, draft.value);
    commit([...items, { key, value: draft.value, secret }]);
    setDraft({ key: "", value: "", secret: false, error: "" });
  };

  const saveEdit = () => {
    if (!editing) return;
    commit(items.map((it) => (it.key === editing.key ? { ...it, value: editing.value } : it)));
    setEditing(null);
  };

  const applyImport = () => {
    const { entries, invalidLines } = parseDotEnv(imp.text);
    const byKey = new Map(items.map((item) => [item.key, item]));
    for (const entry of entries) byKey.set(entry.key, entry);
    commit([...byKey.values()]);
    const warn = invalidLines.length
      ? `Linhas ignoradas por formato inválido: ${invalidLines.join(", ")}.`
      : "";
    setImp((prev) => ({ open: Boolean(warn), text: warn ? prev.text : "", warn }));
  };

  const exportEnv = () =>
    downloadFile(
      datedFileName("agent-studio-env", "env", new Date()),
      formatDotEnv(items, { redactSecrets: redactExport }),
      "text/plain",
    );

  return (
    <section
      aria-label="Editor de variáveis de ambiente"
      className={cn("grid gap-4 rounded-lg border border-border bg-surface p-4", className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold text-base">Variáveis de ambiente</h2>
          <Badge variant="neutral">{items.length}</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 text-muted-foreground text-xs">
            <input
              type="checkbox"
              checked={redactExport}
              onChange={(e) => setRedactExport(e.target.checked)}
            />
            Ocultar segredos ao exportar
          </label>
          <Button
            variant="secondary"
            size="sm"
            aria-expanded={imp.open}
            onClick={() => setImp((p) => ({ ...p, open: !p.open }))}
          >
            Importar .env
          </Button>
          <Button variant="secondary" size="sm" disabled={items.length === 0} onClick={exportEnv}>
            <Icon name="download" size={14} />
            Exportar .env
          </Button>
        </div>
      </header>

      {imp.open && (
        <div className="grid gap-2 rounded-md border border-border bg-muted/40 p-3">
          <label htmlFor={`${uid}-imp`} className="font-medium text-xs">
            Cole o conteúdo do arquivo .env
          </label>
          <Textarea
            id={`${uid}-imp`}
            rows={3}
            value={imp.text}
            onChange={(e) => setImp((p) => ({ ...p, text: e.target.value }))}
            placeholder={"GATEWAY_URL=http://localhost:8080\nOPENROUTER_API_KEY=sk-..."}
            className="font-mono text-xs"
          />
          {imp.warn && (
            <p role="alert" className="text-danger text-xs">
              {imp.warn}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setImp((p) => ({ ...p, open: false }))}
            >
              Cancelar
            </Button>
            <Button size="sm" onClick={applyImport} disabled={!imp.text.trim()}>
              Aplicar .env
            </Button>
          </div>
        </div>
      )}

      <form
        onSubmit={handleAdd}
        className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto_auto] sm:items-end"
      >
        <label htmlFor={`${uid}-k`} className="grid gap-1 font-medium text-xs">
          Chave
          <Input
            id={`${uid}-k`}
            value={draft.key}
            onChange={(e) => setDraft((d) => ({ ...d, key: e.target.value, error: "" }))}
            placeholder="EXEMPLO_API_KEY"
            className="h-9 font-mono text-xs"
          />
        </label>
        <label htmlFor={`${uid}-v`} className="grid gap-1 font-medium text-xs">
          Valor
          <Input
            id={`${uid}-v`}
            type={draft.secret ? "password" : "text"}
            value={draft.value}
            onChange={(e) => setDraft((d) => ({ ...d, value: e.target.value }))}
            placeholder="Valor da variável"
            className="h-9 font-mono text-xs"
          />
        </label>
        <label className="flex h-9 cursor-pointer items-center gap-1.5 px-1 text-xs">
          <input
            type="checkbox"
            checked={draft.secret}
            onChange={(e) => setDraft((d) => ({ ...d, secret: e.target.checked }))}
          />
          Segredo
        </label>
        <Button type="submit" size="sm" className="h-9">
          <Icon name="add" size={14} />
          Adicionar
        </Button>
      </form>
      {draft.error && (
        <p role="alert" className="text-danger text-xs">
          {draft.error}
        </p>
      )}

      <div className="relative">
        <label htmlFor={`${uid}-q`} className="sr-only">
          Buscar variável
        </label>
        <Icon
          name="search"
          size={14}
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          id={`${uid}-q`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por chave..."
          className="h-9 pl-8 text-xs"
        />
      </div>

      {filtered.length === 0 ? (
        <p className="py-6 text-center text-muted-foreground text-sm">
          {items.length === 0
            ? "Nenhuma variável cadastrada."
            : "Nenhuma variável corresponde à busca."}
        </p>
      ) : (
        <ul aria-label="Lista de variáveis de ambiente" className="grid gap-2">
          {filtered.map((entry) => {
            const isRevealed = Boolean(revealed[entry.key]);
            const isEditing = editing?.key === entry.key;
            const shown = entry.secret && !isRevealed ? maskEnvValue(entry.value) : entry.value;
            return (
              <li
                key={entry.key}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-mono font-semibold text-xs">{entry.key}</span>
                    {entry.secret && <Badge variant="warning">Segredo</Badge>}
                  </div>
                  {isEditing ? (
                    <div className="mt-1.5 flex items-center gap-2">
                      <Input
                        aria-label={`Editar valor de ${entry.key}`}
                        value={editing.value}
                        onChange={(e) => setEditing({ key: entry.key, value: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveEdit();
                          if (e.key === "Escape") setEditing(null);
                        }}
                        className="h-8 font-mono text-xs"
                      />
                      <Button size="sm" onClick={saveEdit}>
                        Salvar
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
                        Cancelar
                      </Button>
                    </div>
                  ) : (
                    <p className="mt-0.5 truncate font-mono text-muted-foreground text-xs">
                      {shown || <span className="italic">(vazio)</span>}
                    </p>
                  )}
                </div>
                {!isEditing && (
                  <div className="flex items-center gap-1">
                    {entry.secret && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-pressed={isRevealed}
                        aria-label={isRevealed ? `Ocultar ${entry.key}` : `Revelar ${entry.key}`}
                        onClick={() => setRevealed((p) => ({ ...p, [entry.key]: !p[entry.key] }))}
                      >
                        {isRevealed ? "Ocultar" : "Revelar"}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Editar ${entry.key}`}
                      onClick={() => setEditing({ key: entry.key, value: entry.value })}
                    >
                      <Icon name="rename" size={14} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Remover ${entry.key}`}
                      onClick={() => commit(items.filter((it) => it.key !== entry.key))}
                    >
                      <Icon name="delete" size={14} />
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
