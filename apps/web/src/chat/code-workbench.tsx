import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/icons.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { cn } from "../lib/cn.ts";
import { downloadFile } from "../lib/download.ts";
import { MarkdownView } from "../rag/markdown-view.tsx";
import type { ChatArtifact } from "./artifacts.ts";
import { type Grammar, grammarOf, loadHighlighter } from "./code-block.tsx";
import {
  type BackendExecResult,
  createFrontendPreview,
  type HttpRequestSpec,
  inferRunKind,
  type PreviewResult,
  type RunKind,
  runBackendCode,
} from "./code-runner.ts";
import type { Line, Tokenize } from "./highlight.ts";

const EXT_BADGE: Record<string, { label: string; tone: string }> = {
  ts: { label: "TS", tone: "bg-primary/15 text-primary" },
  mts: { label: "TS", tone: "bg-primary/15 text-primary" },
  cts: { label: "TS", tone: "bg-primary/15 text-primary" },
  tsx: { label: "TSX", tone: "bg-primary/15 text-primary" },
  js: { label: "JS", tone: "bg-warning/20 text-warning" },
  mjs: { label: "JS", tone: "bg-warning/20 text-warning" },
  cjs: { label: "JS", tone: "bg-warning/20 text-warning" },
  jsx: { label: "JSX", tone: "bg-warning/20 text-warning" },
  py: { label: "PY", tone: "bg-success/15 text-success" },
  go: { label: "GO", tone: "bg-primary/15 text-primary" },
  rs: { label: "RS", tone: "bg-danger/15 text-danger" },
  json: { label: "{}", tone: "bg-warning/20 text-warning" },
  md: { label: "MD", tone: "bg-muted text-foreground" },
  sql: { label: "SQL", tone: "bg-accent text-accent-foreground" },
  sh: { label: "SH", tone: "bg-success/15 text-success" },
  html: { label: "<>", tone: "bg-danger/15 text-danger" },
  css: { label: "#", tone: "bg-primary/15 text-primary" },
  yml: { label: "YML", tone: "bg-muted text-foreground" },
};

const RUNNABLE_EXTS = new Set([
  "ts",
  "mts",
  "cts",
  "tsx",
  "js",
  "mjs",
  "cjs",
  "jsx",
  "html",
  "css",
  "py",
  "sql",
  "sh",
  "json",
]);

const RUN_MODES: readonly { id: RunKind; label: string }[] = [
  { id: "frontend", label: "Frontend (Preview)" },
  { id: "backend", label: "Backend (Terminal)" },
  { id: "http", label: "Backend (HTTP)" },
];

type ConsoleEntry = {
  id: string;
  level: "log" | "info" | "warn" | "error";
  text: string;
};

function ExtBadge({ ext }: { ext: string }) {
  const info = EXT_BADGE[ext.toLowerCase()] ?? {
    label: ext.slice(0, 3).toUpperCase() || "TXT",
    tone: "bg-muted text-muted-foreground",
  };
  return (
    <span
      className={cn(
        "inline-flex h-4 min-w-5 shrink-0 items-center justify-center rounded px-1 font-bold font-mono text-[9px] leading-none",
        info.tone,
      )}
    >
      {info.label}
    </span>
  );
}

function tryFormatJson(code: string): string {
  try {
    return JSON.stringify(JSON.parse(code), null, 2);
  } catch {
    return code;
  }
}

function LineCodeViewer({ code, lang, docKey }: { code: string; lang: string; docKey: string }) {
  const grammar = grammarOf(lang);
  const [ready, setReady] = useState<{ grammar: Grammar; tokenize: Tokenize }>();

  useEffect(() => {
    if (!grammar) return;
    let live = true;
    loadHighlighter()
      .then((engine) => engine.tokenizerFor(grammar))
      .then((tokenize) => live && setReady({ grammar, tokenize }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [grammar]);

  const normalized = code.replaceAll("\r\n", "\n");
  const tokenize = ready && ready.grammar === grammar ? ready.tokenize : undefined;
  const rows = useMemo(() => {
    if (tokenize) {
      const result = tokenize(normalized);
      if (result) {
        const allLines: Line[] = [...result.lines, result.tail];
        return allLines.map((tokens, index) => ({
          id: `${docKey}-ln-${index + 1}`,
          num: index + 1,
          tokens,
        }));
      }
    }
    return normalized.split("\n").map((text, index) => ({
      id: `${docKey}-ln-${index + 1}`,
      num: index + 1,
      text,
    }));
  }, [tokenize, normalized, docKey]);

  return (
    <div
      // biome-ignore lint/a11y/noNoninteractiveTabindex: editor rolável acessível via teclado (WCAG 2.1.1)
      tabIndex={0}
      className="syntax min-h-0 min-w-0 flex-1 overflow-auto bg-background py-3 font-mono text-[13px] leading-6 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      data-lang={grammar}
    >
      <div className="min-w-max">
        {rows.map((row) => (
          <div key={row.id} className="flex items-start px-2 transition-colors hover:bg-muted/40">
            <span
              aria-hidden="true"
              className="w-10 shrink-0 select-none pr-3 text-right text-muted-foreground/60 text-xs tabular-nums leading-6"
            >
              {row.num}
            </span>
            <span className="min-w-0 flex-1 whitespace-pre pr-6 text-foreground leading-6">
              {"tokens" in row
                ? row.tokens.length > 0
                  ? row.tokens.map((tok) => (
                      <span
                        key={tok.offset}
                        style={tok.color === "inherit" ? undefined : { color: tok.color }}
                      >
                        {tok.content}
                      </span>
                    ))
                  : " "
                : row.text || " "}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export type CodeWorkbenchProps = {
  artifacts: readonly ChatArtifact[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onClose?: () => void;
  className?: string;
};

/**
 * Visualizador lateral estilo Antigravity para código e arquivos gerados ou enviados no chat:
 * abas de arquivos abertos, numeração de linhas, destaque Shiki, edição rápida, preview Markdown/JSON,
 * cópia, download, explorador Workspace recolhível e execução real isolada (Frontend & Backend).
 */
export function CodeWorkbench({
  artifacts,
  activeId,
  onSelect,
  onClose,
  className,
}: CodeWorkbenchProps) {
  const [showTree, setShowTree] = useState(true);
  const [previewFileId, setPreviewFileId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editedById, setEditedById] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | undefined>(undefined);

  // Runner state
  const [runnerOpen, setRunnerOpen] = useState(false);
  const [runKind, setRunKind] = useState<RunKind>("backend");
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [consoleLogs, setConsoleLogs] = useState<ConsoleEntry[]>([]);
  const [execResult, setExecResult] = useState<BackendExecResult | null>(null);
  const [httpMethod, setHttpMethod] = useState<HttpRequestSpec["method"]>("GET");
  const [httpPath, setHttpPath] = useState("/");
  const [httpBody, setHttpBody] = useState("");
  const logSeq = useRef(0);

  const active = artifacts.find((a) => a.id === activeId) ?? artifacts[artifacts.length - 1];
  const isMarkdown = active?.ext === "md" || active?.lang === "md";
  const isJson = active?.ext === "json" || active?.lang === "json";
  const canRun = Boolean(active && RUNNABLE_EXTS.has(active.ext.toLowerCase()));
  const previewMode = Boolean(active && previewFileId === active.id);
  const activeEdited = active ? editedById[active.id] : undefined;
  const activeCode = active ? (activeEdited ?? active.code) : "";
  const isModified = activeEdited !== undefined && activeEdited !== active?.code;

  useEffect(() => {
    return () => {
      if (copyTimer.current !== undefined) window.clearTimeout(copyTimer.current);
    };
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as {
        source?: string;
        previewId?: string;
        level?: string;
        args?: unknown[];
      } | null;
      if (data?.source !== "studio-sandbox") return;
      if (!preview || data.previewId !== preview.id) return;
      const level =
        data.level === "error" || data.level === "warn" || data.level === "info"
          ? data.level
          : "log";
      const text = Array.isArray(data.args) ? data.args.map(String).join(" ") : "";
      setConsoleLogs((prev) => [
        ...prev.slice(-199),
        { id: `log-${++logSeq.current}`, level, text },
      ]);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [preview]);

  const agentFiles = useMemo(() => artifacts.filter((a) => a.source === "assistant"), [artifacts]);
  const userFiles = useMemo(() => artifacts.filter((a) => a.source === "user"), [artifacts]);

  const displayedCode = active
    ? isJson && previewMode
      ? tryFormatJson(activeCode)
      : activeCode
    : "";
  const lineCount = activeCode ? activeCode.replaceAll("\r\n", "\n").split("\n").length : 0;

  const workspacePayload = () =>
    artifacts.map((a) => ({
      filename: a.filename,
      lang: a.lang,
      code: editedById[a.id] ?? a.code,
    }));

  async function executeWithKind(kind: RunKind) {
    if (!active) return;
    setRunnerOpen(true);
    setRunKind(kind);
    setRunning(true);
    setRunError(null);
    try {
      const files = workspacePayload();
      if (kind === "frontend") {
        setConsoleLogs([]);
        const res = await createFrontendPreview(files, active.filename);
        setPreview(res);
      } else if (kind === "http") {
        const res = await runBackendCode({
          files,
          entry: active.filename,
          mode: "http",
          httpRequest: {
            method: httpMethod,
            path: httpPath.trim() || "/",
            body: httpBody.trim() || undefined,
          },
        });
        setExecResult(res);
      } else {
        const res = await runBackendCode({
          files,
          entry: active.filename,
          mode: "cli",
        });
        setExecResult(res);
      }
    } catch (err) {
      setRunError(err instanceof Error ? err.message : "Erro ao executar no sandbox.");
    } finally {
      setRunning(false);
    }
  }

  function handleRunClick() {
    if (!active) return;
    const kind = inferRunKind(active, artifacts);
    void executeWithKind(kind);
  }

  async function handleCopy() {
    if (!active) return;
    try {
      await navigator.clipboard?.writeText(displayedCode);
      setCopied(true);
      if (copyTimer.current !== undefined) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  function handleDownload() {
    if (!active) return;
    downloadFile(active.filename, displayedCode, active.mimeType);
  }

  if (artifacts.length === 0 || !active) {
    return (
      <section
        aria-label="Visualizador de código e arquivos"
        className={cn(
          "flex h-full min-h-0 min-w-0 flex-col bg-background text-foreground",
          className,
        )}
      >
        <header className="flex h-11 shrink-0 items-center justify-between border-border border-b bg-surface px-3">
          <span className="inline-flex items-center gap-2 font-medium text-muted-foreground text-xs">
            <Icon name="fileCode" size={14} />
            Workspace
          </span>
          {onClose && (
            <button
              type="button"
              aria-label="Fechar visualizador"
              onClick={onClose}
              className="inline-flex size-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="close" size={14} />
            </button>
          )}
        </header>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <div className="flex size-12 items-center justify-center rounded-xl border border-border bg-surface text-muted-foreground">
            <Icon name="fileCode" size={22} />
          </div>
          <div className="max-w-sm space-y-1.5">
            <h3 className="font-semibold text-foreground text-sm">
              Visualizador de Código e Arquivos
            </h3>
            <p className="text-muted-foreground text-xs leading-relaxed">
              Qualquer código, JSON, SQL ou documento Markdown gerado pelo agente — ou colado na
              conversa — aparece aqui automaticamente com edição, execução isolada (Frontend e
              Backend), preview e download.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Visualizador de código e arquivos"
      className={cn(
        "flex h-full min-h-0 min-w-0 flex-col bg-background text-foreground",
        className,
      )}
    >
      <div className="flex h-10 shrink-0 items-stretch justify-between border-border border-b bg-surface">
        <div
          role="tablist"
          aria-label="Arquivos abertos"
          className="flex min-w-0 flex-1 items-stretch overflow-x-auto"
        >
          {artifacts.map((artifact) => {
            const selected = artifact.id === active.id;
            const dirty =
              editedById[artifact.id] !== undefined && editedById[artifact.id] !== artifact.code;
            return (
              <button
                key={artifact.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => onSelect(artifact.id)}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 border-border border-r px-3 font-medium text-xs transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  selected
                    ? "border-b-2 border-b-primary bg-background text-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <ExtBadge ext={artifact.ext} />
                <span className="max-w-36 truncate">{artifact.filename}</span>
                {dirty && <span className="size-1.5 rounded-full bg-warning" title="Editado" />}
              </button>
            );
          })}
        </div>
        <div className="flex shrink-0 items-center gap-0.5 border-border border-l px-1.5">
          <button
            type="button"
            aria-label="Alternar explorador Workspace"
            aria-pressed={showTree}
            title="Explorador Workspace"
            onClick={() => setShowTree((prev) => !prev)}
            className={cn(
              "inline-flex size-7 items-center justify-center rounded transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
              showTree
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon name="folder" size={14} />
          </button>
          {onClose && (
            <button
              type="button"
              aria-label="Fechar visualizador"
              onClick={onClose}
              className="inline-flex size-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="close" size={14} />
            </button>
          )}
        </div>
      </div>

      <div className="flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-2 border-border border-b bg-surface px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">workspace</span>
          <span aria-hidden="true" className="text-muted-foreground/60">
            ›
          </span>
          <ExtBadge ext={active.ext} />
          <span className="truncate font-medium font-mono text-foreground">{active.filename}</span>
          <Badge variant="neutral" className="ml-1 shrink-0 tabular-nums">
            {lineCount} {lineCount === 1 ? "linha" : "linhas"}
          </Badge>
          {isModified && <Badge variant="warning">Editado</Badge>}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {canRun && (
            <button
              type="button"
              disabled={running}
              onClick={handleRunClick}
              className="inline-flex h-7 items-center gap-1 rounded bg-primary px-2.5 font-medium text-[11px] text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="run" size={12} />
              {running ? "Executando…" : "Executar"}
            </button>
          )}
          <button
            type="button"
            aria-pressed={editing}
            onClick={() => setEditing((prev) => !prev)}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded border px-2 font-medium text-[11px] transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
              editing
                ? "border-primary bg-accent text-accent-foreground"
                : "border-border bg-background text-foreground hover:bg-muted",
            )}
          >
            <Icon name="rename" size={12} />
            {editing ? "Ver código" : "Editar"}
          </button>
          {isModified && (
            <button
              type="button"
              onClick={() =>
                setEditedById((prev) => {
                  const next = { ...prev };
                  delete next[active.id];
                  return next;
                })
              }
              className="inline-flex h-7 items-center gap-1 rounded border border-border bg-background px-2 font-medium text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              Restaurar
            </button>
          )}
          {(isMarkdown || isJson) && !editing && (
            <button
              type="button"
              aria-pressed={previewMode}
              onClick={() => setPreviewFileId((prev) => (prev === active.id ? null : active.id))}
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded border px-2 font-medium text-[11px] transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                previewMode
                  ? "border-primary bg-accent text-accent-foreground"
                  : "border-border bg-background text-foreground hover:bg-muted",
              )}
            >
              <Icon name={previewMode ? "code" : "fileText"} size={12} />
              {isMarkdown
                ? previewMode
                  ? "Código"
                  : "Preview"
                : previewMode
                  ? "Bruto"
                  : "Formatar"}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex h-7 items-center gap-1 rounded border border-border bg-background px-2 font-medium text-[11px] text-foreground transition-colors hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon name={copied ? "success" : "copy"} size={12} />
            {copied ? "Copiado" : "Copiar"}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex h-7 items-center gap-1 rounded border border-border bg-background px-2 font-medium text-[11px] text-foreground transition-colors hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon name="download" size={12} />
            Baixar
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {editing ? (
            <textarea
              aria-label={`Editar ${active.filename}`}
              spellCheck={false}
              value={activeCode}
              onChange={(e) => setEditedById((prev) => ({ ...prev, [active.id]: e.target.value }))}
              className="min-h-0 min-w-0 flex-1 resize-none bg-background p-4 font-mono text-[13px] text-foreground leading-6 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            />
          ) : isMarkdown && previewMode ? (
            <div className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-background px-6 py-5">
              <MarkdownView content={activeCode} />
            </div>
          ) : (
            <LineCodeViewer code={displayedCode} lang={active.lang} docKey={active.id} />
          )}

          {runnerOpen && (
            <section
              aria-label="Execução ao vivo"
              className="flex h-[48%] min-h-56 shrink-0 flex-col border-border border-t bg-surface"
            >
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-border border-b px-3 py-1.5">
                <div className="flex flex-wrap items-center gap-1">
                  {RUN_MODES.map((mode) => {
                    const selected = runKind === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => void executeWithKind(mode.id)}
                        className={cn(
                          "rounded px-2 py-1 font-medium text-[11px] transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                          selected
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                      >
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => void executeWithKind(runKind)}
                    className="inline-flex h-6 items-center gap-1 rounded border border-border bg-background px-2 font-medium text-[11px] text-foreground hover:bg-muted disabled:opacity-60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Icon name="run" size={11} />
                    Rodar de novo
                  </button>
                  <button
                    type="button"
                    aria-label="Fechar painel de execução"
                    onClick={() => setRunnerOpen(false)}
                    className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Icon name="close" size={13} />
                  </button>
                </div>
              </div>

              {runError && (
                <p
                  role="alert"
                  className="m-2 rounded border border-danger/40 bg-danger/10 px-3 py-2 text-danger text-xs"
                >
                  {runError}
                </p>
              )}

              {runKind === "frontend" ? (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  {preview?.warnings && preview.warnings.length > 0 && (
                    <div className="border-border border-b bg-warning/10 px-3 py-1 text-warning text-xs">
                      {preview.warnings.join(" · ")}
                    </div>
                  )}
                  {preview ? (
                    <iframe
                      key={preview.id}
                      src={preview.url}
                      title={`Preview de ${active.filename}`}
                      sandbox="allow-scripts allow-modals allow-forms"
                      className="min-h-0 w-full flex-1 border-0 bg-background"
                    />
                  ) : (
                    <div className="flex flex-1 items-center justify-center text-muted-foreground text-xs">
                      {running ? "Preparando preview isolado…" : "Clique em Rodar de novo."}
                    </div>
                  )}
                  <div className="max-h-24 shrink-0 overflow-y-auto border-border border-t bg-background px-3 py-1.5 font-mono text-[11px]">
                    <div className="mb-1 flex items-center justify-between text-muted-foreground">
                      <span>Console ({consoleLogs.length})</span>
                      {consoleLogs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setConsoleLogs([])}
                          className="text-[10px] hover:text-foreground"
                        >
                          Limpar
                        </button>
                      )}
                    </div>
                    {consoleLogs.length === 0 ? (
                      <p className="text-muted-foreground/70">Sem logs no console.</p>
                    ) : (
                      consoleLogs.map((entry) => (
                        <div
                          key={entry.id}
                          className={cn(
                            "whitespace-pre-wrap break-words",
                            entry.level === "error"
                              ? "text-danger"
                              : entry.level === "warn"
                                ? "text-warning"
                                : "text-foreground",
                          )}
                        >
                          {entry.text}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : runKind === "http" ? (
                <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Método HTTP"
                      value={httpMethod}
                      onChange={(e) => setHttpMethod(e.target.value as HttpRequestSpec["method"])}
                      className="h-8 rounded border border-border bg-background px-2 font-mono text-xs"
                    >
                      <option value="GET">GET</option>
                      <option value="POST">POST</option>
                      <option value="PUT">PUT</option>
                      <option value="DELETE">DELETE</option>
                    </select>
                    <input
                      aria-label="Caminho HTTP"
                      value={httpPath}
                      onChange={(e) => setHttpPath(e.target.value)}
                      placeholder="/rota"
                      className="h-8 min-w-36 flex-1 rounded border border-border bg-background px-2.5 font-mono text-xs"
                    />
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => void executeWithKind("http")}
                      className="inline-flex h-8 items-center gap-1 rounded bg-primary px-3 font-medium text-primary-foreground text-xs hover:bg-primary/90 disabled:opacity-60"
                    >
                      Testar Rota
                    </button>
                  </div>
                  {(httpMethod === "POST" || httpMethod === "PUT") && (
                    <textarea
                      aria-label="Corpo JSON da requisição"
                      rows={2}
                      value={httpBody}
                      onChange={(e) => setHttpBody(e.target.value)}
                      placeholder='{"nome": "Maria"}'
                      className="rounded border border-border bg-background p-2 font-mono text-xs"
                    />
                  )}
                  <div className="min-h-0 flex-1 overflow-auto rounded border border-border bg-background p-3 font-mono text-xs">
                    {execResult ? (
                      <div className="grid gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="neutral">{execResult.runtime}</Badge>
                          {execResult.httpResponse && (
                            <Badge
                              variant={execResult.httpResponse.status < 400 ? "success" : "warning"}
                            >
                              HTTP {execResult.httpResponse.status}{" "}
                              {execResult.httpResponse.statusText}
                            </Badge>
                          )}
                          <span className="text-muted-foreground tabular-nums">
                            {execResult.durationMs} ms
                          </span>
                        </div>
                        {execResult.httpResponse?.body && (
                          <pre className="whitespace-pre-wrap break-words text-foreground">
                            {tryFormatJson(execResult.httpResponse.body)}
                          </pre>
                        )}
                        {execResult.stderr && (
                          <pre className="whitespace-pre-wrap break-words rounded bg-danger/10 p-2 text-danger">
                            {execResult.stderr}
                          </pre>
                        )}
                        {execResult.stdout && (
                          <pre className="whitespace-pre-wrap break-words border-border border-t pt-2 text-muted-foreground">
                            {execResult.stdout}
                          </pre>
                        )}
                      </div>
                    ) : (
                      <p className="text-muted-foreground">
                        {running
                          ? "Subindo servidor temporário e enviando requisição…"
                          : "Configure método/rota e clique em Testar Rota."}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto bg-background p-3 font-mono text-xs">
                  {execResult ? (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="neutral">{execResult.runtime}</Badge>
                        <Badge variant={execResult.ok ? "success" : "danger"}>
                          {execResult.timedOut
                            ? "Tempo esgotado"
                            : execResult.ok
                              ? `Sucesso · código ${execResult.exitCode}`
                              : `Erro · código ${execResult.exitCode}`}
                        </Badge>
                        <span className="text-muted-foreground tabular-nums">
                          {execResult.durationMs} ms
                        </span>
                      </div>
                      {execResult.stdout ? (
                        <pre className="whitespace-pre-wrap break-words text-foreground leading-relaxed">
                          {execResult.stdout}
                        </pre>
                      ) : !execResult.stderr ? (
                        <p className="text-muted-foreground">(sem saída no stdout)</p>
                      ) : null}
                      {execResult.stderr && (
                        <pre className="whitespace-pre-wrap break-words rounded bg-danger/10 p-2 text-danger leading-relaxed">
                          {execResult.stderr}
                        </pre>
                      )}
                    </>
                  ) : (
                    <p className="text-muted-foreground">
                      {running
                        ? "Executando código em container isolado…"
                        : "Clique em Executar para rodar este arquivo."}
                    </p>
                  )}
                </div>
              )}
            </section>
          )}
        </div>

        {showTree && (
          <aside
            aria-label="Arquivos do Workspace"
            className="flex w-48 shrink-0 flex-col overflow-y-auto border-border border-l bg-surface"
          >
            <div className="flex items-center justify-between border-border border-b px-3 py-2">
              <span className="font-semibold text-[11px] text-foreground uppercase tracking-wide">
                Workspace
              </span>
              <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                {artifacts.length}
              </span>
            </div>

            <div className="grid gap-3 p-2">
              {agentFiles.length > 0 && (
                <div className="grid gap-1">
                  <p className="px-1.5 font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                    Gerados pelo agente
                  </p>
                  <ul className="grid gap-0.5">
                    {agentFiles.map((file) => {
                      const selected = file.id === active.id;
                      return (
                        <li key={file.id} className="min-w-0">
                          <button
                            type="button"
                            aria-pressed={selected}
                            onClick={() => onSelect(file.id)}
                            className={cn(
                              "flex w-full min-w-0 items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                              selected
                                ? "bg-accent font-medium text-accent-foreground"
                                : "text-muted-foreground hover:bg-muted hover:text-foreground",
                            )}
                          >
                            <ExtBadge ext={file.ext} />
                            <span className="min-w-0 flex-1 truncate">{file.filename}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {userFiles.length > 0 && (
                <div className="grid gap-1">
                  <p className="px-1.5 font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                    Enviados no chat
                  </p>
                  <ul className="grid gap-0.5">
                    {userFiles.map((file) => {
                      const selected = file.id === active.id;
                      return (
                        <li key={file.id} className="min-w-0">
                          <button
                            type="button"
                            aria-pressed={selected}
                            onClick={() => onSelect(file.id)}
                            className={cn(
                              "flex w-full min-w-0 items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                              selected
                                ? "bg-accent font-medium text-accent-foreground"
                                : "text-muted-foreground hover:bg-muted hover:text-foreground",
                            )}
                          >
                            <ExtBadge ext={file.ext} />
                            <span className="min-w-0 flex-1 truncate">{file.filename}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </section>
  );
}
