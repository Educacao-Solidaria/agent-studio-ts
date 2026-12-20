import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/icons.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { cn } from "../lib/cn.ts";
import { downloadFile } from "../lib/download.ts";
import { MarkdownView } from "../rag/markdown-view.tsx";
import type { ChatArtifact } from "./artifacts.ts";
import { type Grammar, grammarOf, loadHighlighter } from "./code-block.tsx";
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
 * abas de arquivos abertos, numeração de linhas, destaque Shiki, preview Markdown/JSON, cópia,
 * download e explorador Workspace recolhível.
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
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | undefined>(undefined);

  const active = artifacts.find((a) => a.id === activeId) ?? artifacts[artifacts.length - 1];
  const isMarkdown = active?.ext === "md" || active?.lang === "md";
  const isJson = active?.ext === "json" || active?.lang === "json";
  const previewMode = Boolean(active && previewFileId === active.id);

  useEffect(() => {
    return () => {
      if (copyTimer.current !== undefined) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const agentFiles = useMemo(() => artifacts.filter((a) => a.source === "assistant"), [artifacts]);
  const userFiles = useMemo(() => artifacts.filter((a) => a.source === "user"), [artifacts]);

  const displayedCode = active
    ? isJson && previewMode
      ? tryFormatJson(active.code)
      : active.code
    : "";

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
              conversa — aparece aqui automaticamente com numeração de linhas, destaque de sintaxe,
              preview e download.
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
            {active.lineCount} {active.lineCount === 1 ? "linha" : "linhas"}
          </Badge>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {(isMarkdown || isJson) && (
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
        {isMarkdown && previewMode ? (
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-background px-6 py-5">
            <MarkdownView content={active.code} />
          </div>
        ) : (
          <LineCodeViewer code={displayedCode} lang={active.lang} docKey={active.id} />
        )}

        {showTree && (
          <aside
            aria-label="Arquivos do Workspace"
            className="flex w-52 shrink-0 flex-col overflow-y-auto border-border border-l bg-surface"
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
