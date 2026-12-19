import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { CodeBlock } from "../chat/code-block.tsx";
import { splitFences } from "../chat/fences.ts";
import { Icon } from "../components/icons.tsx";
import { cn } from "../lib/cn.ts";

const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const TS_CODE_CUE =
  /(?:^|\n|\s)(?:type|interface|const|let|var|function|class|export|import)\s|=>|:\s*\w+/;
const HEADING_LINE = /^ {0,3}(#{1,4})\s+(.+?)\s*#*$/;
const UNORDERED_ITEM = /^ {0,3}[-*+]\s+(.*)$/;
const ORDERED_ITEM = /^ {0,3}\d+\.\s+(.*)$/;
const BLOCKQUOTE_LINE = /^ {0,3}>\s?(.*)$/;
const HR_LINE = /^ {0,3}(?:---+|\*\*\*+|___+)\s*$/;
const INLINE_TOKEN =
  /(`[^`\n]+`|\*\*[^*\n]+?\*\*|__[^_\n]+?__|\*[^*\n]+?\*|\[[^\]]+\]\([^)\s]+\))/g;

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
};

function safeHttpUrl(raw: string): string | undefined {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

function stripInlineSyntax(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
    .replace(/\*\*([^*\n]+?)\*\*/g, "$1")
    .replace(/__([^_\n]+?)__/g, "$1")
    .replace(/\*([^*\n]+?)\*/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/[`*]/g, "");
}

/**
 * Corrige chunks que começam no meio de um bloco de código e trazem apenas a cerca de fechamento
 * (``` sem linguagem) no topo, evitando que o restante do Markdown seja engolido como código.
 */
export function normalizeOrphanFences(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const fences: { index: number; info: string }[] = [];
  for (const [index, line] of lines.entries()) {
    const match = FENCE_LINE.exec(line);
    if (match) fences.push({ index, info: (match[2] ?? "").trim() });
  }
  const first = fences[0];
  if (!first || first.info.length > 0) return markdown;

  const before = lines.slice(0, first.index).join("\n");
  if (!before.trim()) return markdown;

  const second = fences[1];
  const looksLikeOrphanClose = fences.length % 2 === 1 || (second ? second.info.length > 0 : false);
  if (!looksLikeOrphanClose) return markdown;

  const lang = TS_CODE_CUE.test(before) ? "ts" : "";
  return `\`\`\`${lang}\n${markdown}`;
}

/** Remove sintaxe Markdown para gerar prévia limpa em texto corrido nos cartões de chunk. */
export function stripMarkdown(markdown: string): string {
  return normalizeOrphanFences(markdown)
    .replace(/^ {0,3}(?:`{3,}|~{3,}).*$/gm, " ")
    .replace(/^ {0,3}#{1,6}\s+/gm, "")
    .replace(/^ {0,3}>\s?/gm, "")
    .replace(/^ {0,3}(?:[-*+]|\d+\.)\s+/gm, "")
    .replace(/^ {0,3}(?:---+|\*\*\*+|___+)\s*$/gm, " ")
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
    .replace(/\*\*([^*\n]+?)\*\*/g, "$1")
    .replace(/__([^_\n]+?)__/g, "$1")
    .replace(/\*([^*\n]+?)\*/g, "$1")
    .replace(/`+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Extrai o primeiro título Markdown fora de blocos de código cercados. */
export function extractChunkHeading(markdown: string): string | undefined {
  const segments = splitFences(normalizeOrphanFences(markdown));
  for (const segment of segments) {
    if (segment.kind !== "text") continue;
    for (const line of segment.text.split(/\r?\n/)) {
      const match = HEADING_LINE.exec(line);
      if (match?.[2] && match[1] && match[1].length <= 3) {
        const cleaned = stripInlineSyntax(match[2]).trim();
        if (cleaned) return cleaned;
      }
    }
  }
  return undefined;
}

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let tokenIndex = 0;
  for (const match of text.matchAll(INLINE_TOKEN)) {
    const start = match.index ?? 0;
    const raw = match[0];
    if (start > cursor) {
      nodes.push(text.slice(cursor, start));
    }
    const key = `tok-${tokenIndex++}-${start}`;
    if (raw.startsWith("`") && raw.endsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="rounded border border-border/80 bg-muted px-1.5 py-0.5 font-mono text-[0.84em] text-foreground"
        >
          {raw.slice(1, -1)}
        </code>,
      );
    } else if (
      (raw.startsWith("**") && raw.endsWith("**")) ||
      (raw.startsWith("__") && raw.endsWith("__"))
    ) {
      nodes.push(
        <strong key={key} className="font-semibold text-foreground">
          {renderInline(raw.slice(2, -2))}
        </strong>,
      );
    } else if (raw.startsWith("*") && raw.endsWith("*")) {
      nodes.push(
        <em key={key} className="italic">
          {renderInline(raw.slice(1, -1))}
        </em>,
      );
    } else if (raw.startsWith("[")) {
      const sep = raw.indexOf("](");
      const label = raw.slice(1, sep);
      const rawUrl = raw.slice(sep + 2, -1);
      const href = safeHttpUrl(rawUrl);
      if (href) {
        nodes.push(
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-primary underline underline-offset-2 hover:opacity-85"
          >
            {renderInline(label)}
          </a>,
        );
      } else {
        nodes.push(renderInline(label));
      }
    } else {
      nodes.push(raw);
    }
    cursor = start + raw.length;
  }
  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes;
}

type TextEntry = { id: string; text: string };
type Block =
  | { id: string; kind: "heading"; level: number; text: string }
  | { id: string; kind: "ul"; items: TextEntry[] }
  | { id: string; kind: "ol"; items: TextEntry[] }
  | { id: string; kind: "blockquote"; lines: TextEntry[] }
  | { id: string; kind: "hr" }
  | { id: string; kind: "paragraph"; text: string };

function parseBlocks(text: string, prefix: string): Block[] {
  const lines = text.split(/\r?\n/);
  const blocks: Block[] = [];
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

    if (UNORDERED_ITEM.test(line)) {
      const items: TextEntry[] = [];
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
      const items: TextEntry[] = [];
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
      const quoteLines: TextEntry[] = [];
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
      if (
        !current.trim() ||
        HR_LINE.test(current) ||
        HEADING_LINE.test(current) ||
        UNORDERED_ITEM.test(current) ||
        ORDERED_ITEM.test(current) ||
        BLOCKQUOTE_LINE.test(current)
      ) {
        break;
      }
      paraLines.push(current.trim());
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push({
        id: `${prefix}-p-${startLine}`,
        kind: "paragraph",
        text: paraLines.join(" "),
      });
    }
  }

  return blocks;
}

function CodeBlockCard({ code, lang }: { code: string; lang: string }) {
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
    <div className="my-3 min-w-0 max-w-full overflow-hidden rounded-lg border border-border bg-background">
      <div className="flex items-center justify-between gap-2 border-border border-b bg-muted/60 px-3 py-1.5">
        <span className="font-mono font-medium text-[11px] text-muted-foreground">{label}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-[11px] text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon name={copied ? "success" : "copy"} size={12} />
          {copied ? "Copiado" : "Copiar"}
        </button>
      </div>
      <CodeBlock
        code={code}
        lang={lang}
        className="rounded-none border-0 bg-transparent text-[13px] leading-relaxed"
      />
    </div>
  );
}

/** Renderizador Markdown seguro (somente nós React, sem HTML bruto) para leitura de chunks RAG. */
export function MarkdownView({ content, className }: { content: string; className?: string }) {
  const entries = useMemo(() => {
    const rawSegments = splitFences(normalizeOrphanFences(content));
    let offset = 0;
    return rawSegments.map((segment) => {
      const id = `seg-${offset}-${segment.kind}`;
      offset += (segment.kind === "code" ? segment.code.length : segment.text.length) + 1;
      if (segment.kind === "code") {
        return { id, kind: "code" as const, lang: segment.lang, code: segment.code };
      }
      return { id, kind: "blocks" as const, blocks: parseBlocks(segment.text, id) };
    });
  }, [content]);

  return (
    <div className={cn("min-w-0 break-words text-foreground text-sm", className)}>
      {entries.map((entry) => {
        if (entry.kind === "code") {
          return <CodeBlockCard key={entry.id} code={entry.code} lang={entry.lang} />;
        }
        return entry.blocks.map((block) => {
          if (block.kind === "heading") {
            if (block.level === 1) {
              return (
                <h3
                  key={block.id}
                  className="mt-5 mb-2 border-border/70 border-b pb-1.5 font-semibold text-base text-foreground tracking-tight first:mt-0"
                >
                  {renderInline(block.text)}
                </h3>
              );
            }
            if (block.level === 2) {
              return (
                <h4
                  key={block.id}
                  className="mt-4 mb-1.5 font-semibold text-[15px] text-foreground tracking-tight first:mt-0"
                >
                  {renderInline(block.text)}
                </h4>
              );
            }
            return (
              <h5
                key={block.id}
                className="mt-3.5 mb-1 font-semibold text-foreground text-sm first:mt-0"
              >
                {renderInline(block.text)}
              </h5>
            );
          }
          if (block.kind === "ul") {
            return (
              <ul
                key={block.id}
                className="my-2 list-disc space-y-1.5 pl-5 text-foreground/90 text-sm leading-relaxed marker:text-primary"
              >
                {block.items.map((item) => (
                  <li key={item.id}>{renderInline(item.text)}</li>
                ))}
              </ul>
            );
          }
          if (block.kind === "ol") {
            return (
              <ol
                key={block.id}
                className="my-2 list-decimal space-y-1.5 pl-5 text-foreground/90 text-sm leading-relaxed marker:text-primary"
              >
                {block.items.map((item) => (
                  <li key={item.id}>{renderInline(item.text)}</li>
                ))}
              </ol>
            );
          }
          if (block.kind === "blockquote") {
            return (
              <blockquote
                key={block.id}
                className="my-2.5 rounded-r-md border-primary border-l-2 bg-accent/40 py-2 pr-3 pl-3.5 text-muted-foreground text-sm italic"
              >
                {block.lines.map((line) => (
                  <p key={line.id}>{renderInline(line.text)}</p>
                ))}
              </blockquote>
            );
          }
          if (block.kind === "hr") {
            return <hr key={block.id} className="my-3 border-border" />;
          }
          return (
            <p
              key={block.id}
              className="my-2 text-foreground/90 text-sm leading-relaxed first:mt-0 last:mb-0"
            >
              {renderInline(block.text)}
            </p>
          );
        });
      })}
    </div>
  );
}
