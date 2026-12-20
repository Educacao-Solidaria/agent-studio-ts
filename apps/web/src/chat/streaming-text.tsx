import { Fragment, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "../components/icons.tsx";
import { cn } from "../lib/cn.ts";
import { CodeBlock } from "./code-block.tsx";
import { splitFences } from "./fences.ts";
import { type RagCitation, renderCitedSegment } from "./rag-citations.tsx";

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeMotion(cb: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const mql = window.matchMedia(REDUCED_QUERY);
  mql.addEventListener?.("change", cb);
  return () => mql.removeEventListener?.("change", cb);
}

const readMotion = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia(REDUCED_QUERY).matches;

/** Segue `prefers-reduced-motion: reduce` em tempo real (seguro no SSR). */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeMotion, readMotion, () => false);
}

export type UseTypewriterOptions = {
  /** Quando `true`, revela o texto progressivamente com efeito typewriter via `requestAnimationFrame`. */
  streaming?: boolean;
  /** Taxa base de caracteres por segundo (padrão: 90). */
  charsPerSecond?: number;
  /** Desativa o efeito typewriter e exibe o texto completo imediatamente. */
  instant?: boolean;
};

/**
 * Controla a revelação progressiva de texto chegando em streaming.
 * Respeita `prefers-reduced-motion`, acelera automaticamente para absorver rajadas SSE e
 * entrega todo o texto imediatamente quando `streaming` termina ou `instant` está ativo.
 */
export function useTypewriter(
  text: string,
  { streaming = false, charsPerSecond = 90, instant = !streaming }: UseTypewriterOptions = {},
) {
  const reducedMotion = usePrefersReducedMotion();
  const skipAnimation = instant || reducedMotion;
  const [count, setCount] = useState(() => (skipAnimation ? text.length : 0));
  const prevText = useRef(text);

  // Reinicia se o texto foi substituído por outro não-prefixo; se `skipAnimation` ou fim do stream, exibe tudo.
  const target = text.length;
  let visibleCount = count;
  if (skipAnimation || !streaming) {
    visibleCount = target;
  } else if (!text.startsWith(prevText.current.slice(0, visibleCount))) {
    visibleCount = 0;
  } else if (visibleCount > target) {
    visibleCount = target;
  }

  useEffect(() => {
    prevText.current = text;
    setCount((cur) => {
      if (skipAnimation || !streaming) return text.length;
      if (!text.startsWith(prevText.current.slice(0, cur))) return 0;
      return Math.min(cur, text.length);
    });
  }, [text, streaming, skipAnimation]);

  useEffect(() => {
    if (skipAnimation || !streaming || visibleCount >= target) return;
    const baseRate = Number.isFinite(charsPerSecond) && charsPerSecond > 0 ? charsPerSecond : 90;
    let last = performance.now();
    let carry = 0;
    let frame = 0;

    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(100, now - last)) / 1000;
      last = now;
      let done = false;
      setCount((cur) => {
        const backlog = text.length - cur;
        if (backlog <= 0) {
          done = true;
          return cur;
        }
        // Acelera suavemente se houver fila acumulada de chunks rápidos.
        const rate = Math.max(baseRate, backlog * 4);
        carry += dt * rate;
        const step = Math.floor(carry);
        if (step <= 0) return cur;
        carry -= step;
        const next = Math.min(text.length, cur + step);
        if (next >= text.length) done = true;
        return next;
      });
      if (!done) frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [skipAnimation, streaming, visibleCount, target, charsPerSecond, text]);

  const shown = text.slice(0, visibleCount);
  const typing = streaming || visibleCount < target;
  return { shown, typing, reducedMotion };
}

const SAFE_URL = /^(?:https?:\/\/|\/(?!\/))/i;
const INLINE_TOKEN =
  /(`[^`\n]+`|\*\*[^*\n]+?\*\*|__[^_\n]+?__|\*[^*\n]+?\*|\[[^\]\n]+\]\([^)\s]+\))/g;

const HEADING_LINE = /^ {0,3}(#{1,4})\s+(.+?)\s*#*$/;
const UNORDERED_ITEM = /^ {0,3}[-*+]\s+(.*)$/;
const ORDERED_ITEM = /^ {0,3}\d+\.\s+(.*)$/;
const BLOCKQUOTE_LINE = /^ {0,3}>\s?(.*)$/;
const HR_LINE = /^ {0,3}(?:---+|\*\*\*+|___+)\s*$/;
const TABLE_SEP_LINE = /^\|?(?:\s*:?-{3,}:?\s*\|)+\s*(?::?-{3,}:?\s*)?\|?$/;

const LANG_LABELS: Record<string, string> = {
  ts: "TypeScript",
  typescript: "TypeScript",
  mts: "TypeScript",
  cts: "TypeScript",
  tsx: "TSX",
  js: "JavaScript",
  javascript: "JavaScript",
  mjs: "JavaScript",
  cjs: "JavaScript",
  jsx: "JSX",
  py: "Python",
  python: "Python",
  go: "Go",
  golang: "Go",
  rs: "Rust",
  rust: "Rust",
  sh: "Shell",
  bash: "Bash",
  shell: "Shell",
  zsh: "Shell",
  json: "JSON",
  jsonc: "JSON",
  sql: "SQL",
  yaml: "YAML",
  yml: "YAML",
  html: "HTML",
  css: "CSS",
  md: "Markdown",
  markdown: "Markdown",
};

export type CitationRenderOptions = {
  citations?: readonly RagCitation[];
  onCitationClick?: (citation: RagCitation) => void;
};

/** Renderiza spans inline (código, negrito/itálico aninhados, links seguros e citações RAG) sem XSS. */
export function renderInlineMarkdown(
  text: string,
  citationOpts?: CitationRenderOptions,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let seq = 0;
  for (const match of text.matchAll(INLINE_TOKEN)) {
    const start = match.index ?? 0;
    const part = match[0];
    if (start > cursor) {
      nodes.push(
        renderCitedSegment(
          text.slice(cursor, start),
          cursor,
          citationOpts?.citations,
          citationOpts?.onCitationClick,
        ),
      );
    }
    const key = `tok-${seq++}-${start}`;
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      nodes.push(
        <code
          key={`${key}-c`}
          className="rounded border border-border/80 bg-muted px-1.5 py-0.5 font-mono text-[0.84em] text-foreground"
        >
          {part.slice(1, -1)}
        </code>,
      );
    } else if (
      (part.startsWith("**") && part.endsWith("**") && part.length >= 4) ||
      (part.startsWith("__") && part.endsWith("__") && part.length >= 4)
    ) {
      nodes.push(
        <strong key={`${key}-b`} className="font-bold text-foreground">
          {renderInlineMarkdown(part.slice(2, -2), citationOpts)}
        </strong>,
      );
    } else if (part.startsWith("*") && part.endsWith("*") && part.length >= 2) {
      nodes.push(
        <em key={`${key}-i`} className="italic">
          {renderInlineMarkdown(part.slice(1, -1), citationOpts)}
        </em>,
      );
    } else if (part.startsWith("[")) {
      const m = /^\[([^\]\n]+)\]\(([^)\s]+)\)$/.exec(part);
      if (m) {
        const [, label = "", href = ""] = m;
        if (SAFE_URL.test(href)) {
          nodes.push(
            <a
              key={`${key}-a`}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary underline underline-offset-2 hover:opacity-85"
            >
              {label}
            </a>,
          );
        } else {
          nodes.push(<Fragment key={`${key}-u`}>{label}</Fragment>);
        }
      } else {
        nodes.push(
          renderCitedSegment(part, start, citationOpts?.citations, citationOpts?.onCitationClick),
        );
      }
    } else {
      nodes.push(
        renderCitedSegment(part, start, citationOpts?.citations, citationOpts?.onCitationClick),
      );
    }
    cursor = start + part.length;
  }
  if (cursor < text.length) {
    nodes.push(
      renderCitedSegment(
        text.slice(cursor),
        cursor,
        citationOpts?.citations,
        citationOpts?.onCitationClick,
      ),
    );
  }
  return nodes;
}

type CellEntry = { id: string; text: string };
type RowEntry = { id: string; cells: CellEntry[] };
type StreamBlock =
  | { id: string; kind: "heading"; level: number; text: string }
  | { id: string; kind: "ul"; items: CellEntry[] }
  | { id: string; kind: "ol"; items: CellEntry[] }
  | { id: string; kind: "blockquote"; lines: CellEntry[] }
  | { id: string; kind: "table"; headers: CellEntry[]; rows: RowEntry[] }
  | { id: string; kind: "hr" }
  | { id: string; kind: "paragraph"; text: string };

function splitTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function parseStreamBlocks(text: string, prefix: string): StreamBlock[] {
  const lines = text.split(/\r?\n/);
  const blocks: StreamBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const startLine = i;
    const line = lines[i] ?? "";
    if (!line.trim()) {
      i++;
      continue;
    }

    if (HR_LINE.test(line)) {
      blocks.push({ id: `${prefix}-hr-${startLine}`, kind: "hr" });
      i++;
      continue;
    }

    const heading = HEADING_LINE.exec(line);
    if (heading?.[1] && heading[2]) {
      blocks.push({
        id: `${prefix}-h-${startLine}`,
        kind: "heading",
        level: heading[1].length,
        text: heading[2].trim(),
      });
      i++;
      continue;
    }

    const nextLine = lines[i + 1] ?? "";
    if (line.includes("|") && nextLine.trim() && TABLE_SEP_LINE.test(nextLine.trim())) {
      const headers = splitTableCells(line).map((cell, cIdx) => ({
        id: `${prefix}-th-${startLine}-${cIdx}`,
        text: cell,
      }));
      i += 2;
      const rows: RowEntry[] = [];
      while (i < lines.length) {
        const rowLine = lines[i] ?? "";
        if (!rowLine.trim() || !rowLine.includes("|")) break;
        const rowIdx = i;
        rows.push({
          id: `${prefix}-tr-${rowIdx}`,
          cells: splitTableCells(rowLine).map((cell, cIdx) => ({
            id: `${prefix}-td-${rowIdx}-${cIdx}`,
            text: cell,
          })),
        });
        i++;
      }
      blocks.push({ id: `${prefix}-tbl-${startLine}`, kind: "table", headers, rows });
      continue;
    }

    if (UNORDERED_ITEM.test(line)) {
      const items: CellEntry[] = [];
      while (i < lines.length) {
        const match = UNORDERED_ITEM.exec(lines[i] ?? "");
        if (!match) break;
        items.push({ id: `${prefix}-ul-${startLine}-${i}`, text: (match[1] ?? "").trim() });
        i++;
      }
      blocks.push({ id: `${prefix}-ul-${startLine}`, kind: "ul", items });
      continue;
    }

    if (ORDERED_ITEM.test(line)) {
      const items: CellEntry[] = [];
      while (i < lines.length) {
        const match = ORDERED_ITEM.exec(lines[i] ?? "");
        if (!match) break;
        items.push({ id: `${prefix}-ol-${startLine}-${i}`, text: (match[1] ?? "").trim() });
        i++;
      }
      blocks.push({ id: `${prefix}-ol-${startLine}`, kind: "ol", items });
      continue;
    }

    if (BLOCKQUOTE_LINE.test(line)) {
      const quoteLines: CellEntry[] = [];
      while (i < lines.length) {
        const match = BLOCKQUOTE_LINE.exec(lines[i] ?? "");
        if (!match) break;
        quoteLines.push({ id: `${prefix}-q-${startLine}-${i}`, text: (match[1] ?? "").trim() });
        i++;
      }
      blocks.push({ id: `${prefix}-q-${startLine}`, kind: "blockquote", lines: quoteLines });
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length) {
      const current = lines[i] ?? "";
      const upcoming = lines[i + 1] ?? "";
      if (
        !current.trim() ||
        HR_LINE.test(current) ||
        HEADING_LINE.test(current) ||
        UNORDERED_ITEM.test(current) ||
        ORDERED_ITEM.test(current) ||
        BLOCKQUOTE_LINE.test(current) ||
        (current.includes("|") && upcoming.trim() && TABLE_SEP_LINE.test(upcoming.trim()))
      ) {
        break;
      }
      paraLines.push(current);
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push({
        id: `${prefix}-p-${startLine}`,
        kind: "paragraph",
        text: paraLines.join("\n"),
      });
    }
  }

  return blocks;
}

function StreamCodeCard({
  code,
  lang,
  blockIndex,
  onOpenCode,
  cursor,
}: {
  code: string;
  lang: string;
  blockIndex: number;
  onOpenCode?: (code: string, lang: string, blockIndex: number) => void;
  cursor?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    };
  }, []);

  const label = LANG_LABELS[lang.toLowerCase()] ?? (lang.trim() || "Código");

  async function handleCopy() {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="my-2 min-w-0 max-w-full overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-border border-b bg-muted px-3 py-1.5">
        <span className="inline-flex items-center gap-1.5 font-medium font-mono text-[11px] text-foreground">
          <Icon name="code" size={12} className="text-muted-foreground" />
          {label}
        </span>
        <div className="flex items-center gap-1.5">
          {onOpenCode && (
            <button
              type="button"
              onClick={() => onOpenCode(code, lang, blockIndex)}
              className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 font-medium text-[11px] text-foreground transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="fileCode" size={12} />
              Abrir no editor
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium text-[11px] text-foreground transition-colors hover:bg-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon name={copied ? "success" : "copy"} size={12} />
            {copied ? "Copiado" : "Copiar"}
          </button>
        </div>
      </div>
      <CodeBlock
        code={code}
        lang={lang}
        className="rounded-none border-0 bg-background text-[13px] leading-relaxed"
      />
      {cursor}
    </div>
  );
}

export type StreamingTextProps = UseTypewriterOptions & {
  text: string;
  citations?: readonly RagCitation[];
  onCitationClick?: (citation: RagCitation) => void;
  onOpenCode?: (code: string, lang: string, blockIndex: number) => void;
  className?: string;
  /** Rótulo opcional da região de texto para leitores de tela. */
  "aria-label"?: string;
};

/**
 * Renderizador de texto streaming com efeito typewriter, Markdown completo seguro (títulos, listas,
 * tabelas, citações, divisores, negrito/código aninhados), cartões de código com destaque Shiki e
 * respeito a `prefers-reduced-motion`.
 */
export function StreamingText({
  text,
  streaming = false,
  charsPerSecond,
  instant,
  citations,
  onCitationClick,
  onOpenCode,
  className,
  "aria-label": ariaLabel,
}: StreamingTextProps) {
  const { shown, typing } = useTypewriter(text, { streaming, charsPerSecond, instant });
  const segments = splitFences(shown);
  const citationOpts = { citations, onCitationClick };
  const cursor = typing ? (
    <span
      aria-hidden="true"
      data-cursor="active"
      className="ml-0.5 inline-block h-[1em] w-0.5 translate-y-0.5 bg-primary motion-safe:animate-pulse"
    />
  ) : null;

  type StreamEntry =
    | {
        id: string;
        kind: "code";
        seg: { kind: "code"; lang: string; code: string };
        blockIndex: number;
      }
    | { id: string; kind: "block"; block: StreamBlock };

  let segOffset = 0;
  let codeCounter = 0;
  const entries: StreamEntry[] = [];
  for (const seg of segments) {
    const base = segOffset;
    if (seg.kind === "code") {
      const idx = codeCounter++;
      segOffset += seg.code.length + seg.lang.length + 6;
      entries.push({ id: `${base}-code-${idx}`, kind: "code", seg, blockIndex: idx });
    } else {
      segOffset += seg.text.length + 1;
      for (const block of parseStreamBlocks(seg.text, `seg-${base}`)) {
        entries.push({ id: block.id, kind: "block", block });
      }
    }
  }

  const lastEntryId = entries[entries.length - 1]?.id;

  return (
    <section
      aria-label={ariaLabel}
      aria-busy={streaming}
      data-streaming={streaming ? "true" : "false"}
      className={cn(
        "grid min-w-0 gap-2 break-words text-foreground text-sm leading-relaxed",
        className,
      )}
    >
      {entries.length === 0 ? (
        <p className="min-h-[1.25rem] whitespace-pre-wrap">{cursor}</p>
      ) : (
        entries.map((entry) => {
          const isLast = entry.id === lastEntryId;
          if (entry.kind === "code") {
            return (
              <StreamCodeCard
                key={entry.id}
                code={entry.seg.code}
                lang={entry.seg.lang}
                blockIndex={entry.blockIndex}
                onOpenCode={onOpenCode}
                cursor={isLast ? cursor : undefined}
              />
            );
          }
          const { block } = entry;
          if (block.kind === "heading") {
            if (block.level === 1) {
              return (
                <h3
                  key={block.id}
                  className="mt-4 mb-1 border-border/70 border-b pb-1.5 font-bold text-base text-foreground tracking-tight first:mt-0"
                >
                  {renderInlineMarkdown(block.text, citationOpts)}
                  {isLast && cursor}
                </h3>
              );
            }
            if (block.level === 2) {
              return (
                <h4
                  key={block.id}
                  className="mt-3.5 mb-0.5 font-bold text-[15px] text-foreground tracking-tight first:mt-0"
                >
                  {renderInlineMarkdown(block.text, citationOpts)}
                  {isLast && cursor}
                </h4>
              );
            }
            return (
              <h5
                key={block.id}
                className="mt-3 mb-0.5 font-bold text-foreground text-sm first:mt-0"
              >
                {renderInlineMarkdown(block.text, citationOpts)}
                {isLast && cursor}
              </h5>
            );
          }
          if (block.kind === "hr") {
            return <hr key={block.id} className="my-2 border-border" />;
          }
          if (block.kind === "ul") {
            return (
              <ul
                key={block.id}
                className="my-1 list-disc space-y-1 pl-5 text-foreground/90 text-sm leading-relaxed marker:text-primary"
              >
                {block.items.map((item, idx) => (
                  <li key={item.id}>
                    {renderInlineMarkdown(item.text, citationOpts)}
                    {isLast && idx === block.items.length - 1 && cursor}
                  </li>
                ))}
              </ul>
            );
          }
          if (block.kind === "ol") {
            return (
              <ol
                key={block.id}
                className="my-1 list-decimal space-y-1 pl-5 text-foreground/90 text-sm leading-relaxed marker:text-primary"
              >
                {block.items.map((item, idx) => (
                  <li key={item.id}>
                    {renderInlineMarkdown(item.text, citationOpts)}
                    {isLast && idx === block.items.length - 1 && cursor}
                  </li>
                ))}
              </ol>
            );
          }
          if (block.kind === "blockquote") {
            return (
              <blockquote
                key={block.id}
                className="my-1.5 rounded-r-md border-primary border-l-2 bg-accent/40 py-1.5 pr-3 pl-3.5 text-muted-foreground text-sm italic"
              >
                {block.lines.map((line, idx) => (
                  <p key={line.id}>
                    {renderInlineMarkdown(line.text, citationOpts)}
                    {isLast && idx === block.lines.length - 1 && cursor}
                  </p>
                ))}
              </blockquote>
            );
          }
          if (block.kind === "table") {
            return (
              <div
                key={block.id}
                className="my-1.5 min-w-0 max-w-full overflow-x-auto rounded-lg border border-border"
              >
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-muted text-foreground">
                    <tr>
                      {block.headers.map((header) => (
                        <th
                          key={header.id}
                          className="border-border border-b px-3 py-2 font-semibold"
                        >
                          {renderInlineMarkdown(header.text, citationOpts)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row) => (
                      <tr key={row.id} className="border-border/70 border-b last:border-b-0">
                        {row.cells.map((cell) => (
                          <td key={cell.id} className="px-3 py-2 text-foreground/90">
                            {renderInlineMarkdown(cell.text, citationOpts)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }
          return (
            <p
              key={block.id}
              className="whitespace-pre-wrap text-foreground/90 text-sm leading-relaxed"
            >
              {renderInlineMarkdown(block.text, citationOpts)}
              {isLast && cursor}
            </p>
          );
        })
      )}
    </section>
  );
}
