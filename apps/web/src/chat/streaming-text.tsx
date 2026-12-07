import { Fragment, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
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
const INLINE_TOKEN = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\([^)\s]+\))/g;

export type CitationRenderOptions = {
  citations?: readonly RagCitation[];
  onCitationClick?: (citation: RagCitation) => void;
};

/** Renderiza spans inline (código, negrito, itálico, links seguros e citações RAG) sem XSS. */
export function renderInlineMarkdown(
  text: string,
  citationOpts?: CitationRenderOptions,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let offset = 0;
  for (const part of text.split(INLINE_TOKEN)) {
    if (!part) continue;
    const key = offset;
    offset += part.length;
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      nodes.push(
        <code key={`${key}-c`} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">
          {part.slice(1, -1)}
        </code>,
      );
    } else if (part.startsWith("**") && part.endsWith("**") && part.length >= 4) {
      nodes.push(
        <strong key={`${key}-b`} className="font-semibold">
          {part.slice(2, -2)}
        </strong>,
      );
    } else if (part.startsWith("*") && part.endsWith("*") && part.length >= 2) {
      nodes.push(<em key={`${key}-i`}>{part.slice(1, -1)}</em>);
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
              className="text-primary underline underline-offset-2 hover:opacity-85"
            >
              {label}
            </a>,
          );
          continue;
        }
        nodes.push(<Fragment key={`${key}-u`}>{label}</Fragment>);
        continue;
      }
      nodes.push(
        renderCitedSegment(part, key, citationOpts?.citations, citationOpts?.onCitationClick),
      );
    } else {
      nodes.push(
        renderCitedSegment(part, key, citationOpts?.citations, citationOpts?.onCitationClick),
      );
    }
  }
  return nodes;
}

export type StreamingTextProps = UseTypewriterOptions & {
  text: string;
  citations?: readonly RagCitation[];
  onCitationClick?: (citation: RagCitation) => void;
  className?: string;
  /** Rótulo opcional da região de texto para leitores de tela. */
  "aria-label"?: string;
};

/**
 * Renderizador de texto streaming com efeito typewriter, destaque progressivo de blocos de código
 * (`CodeBlock`), suporte a markdown inline seguro (sem `dangerouslySetInnerHTML`) e respeito a
 * `prefers-reduced-motion`.
 */
export function StreamingText({
  text,
  streaming = false,
  charsPerSecond,
  instant,
  citations,
  onCitationClick,
  className,
  "aria-label": ariaLabel,
}: StreamingTextProps) {
  const { shown, typing } = useTypewriter(text, { streaming, charsPerSecond, instant });
  const segments = splitFences(shown);
  const cursor = typing ? (
    <span
      aria-hidden="true"
      data-cursor="active"
      className="ml-0.5 inline-block h-[1em] w-0.5 translate-y-0.5 bg-primary motion-safe:animate-pulse"
    />
  ) : null;

  let segOffset = 0;
  const rendered = segments.flatMap((seg, sIdx) => {
    const isLastSegment = sIdx === segments.length - 1;
    const base = segOffset;
    if (seg.kind === "code") {
      segOffset += seg.code.length + seg.lang.length + 6;
      return (
        <div key={`${base}-code`} className="grid gap-1">
          <CodeBlock code={seg.code} lang={seg.lang} />
          {isLastSegment && cursor}
        </div>
      );
    }
    const paragraphs = seg.text.split(/\n{2,}/);
    let pOffset = base;
    segOffset += seg.text.length;
    return paragraphs.map((para, pIdx) => {
      const key = pOffset;
      pOffset += para.length + 2;
      const isLast = isLastSegment && pIdx === paragraphs.length - 1;
      return (
        <p key={`${key}-p`} className="whitespace-pre-wrap">
          {renderInlineMarkdown(para, { citations, onCitationClick })}
          {isLast && cursor}
        </p>
      );
    });
  });

  return (
    <section
      aria-label={ariaLabel}
      aria-busy={streaming}
      data-streaming={streaming ? "true" : "false"}
      className={cn("grid gap-2 text-foreground text-sm leading-relaxed", className)}
    >
      {rendered.length === 0 ? (
        <p className="min-h-[1.25rem] whitespace-pre-wrap">{cursor}</p>
      ) : (
        rendered
      )}
    </section>
  );
}
