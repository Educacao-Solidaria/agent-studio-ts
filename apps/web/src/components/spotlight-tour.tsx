import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { saveTourState, type TourStep } from "./onboarding-tour.tsx";
import { Badge } from "./ui/badge.tsx";
import { Button } from "./ui/button.tsx";

export type SpotlightStep = TourStep & {
  /** Seletor CSS do elemento focado na interface (ex.: `[data-tour="tab-chat"]`). */
  target: string;
  /** Segundo seletor iluminado junto ao principal (ex.: painel lateral `NodeDrawer`). */
  secondaryTarget?: string;
  /** Lista opcional explicando cada campo/configuração do card focado. */
  items?: readonly string[];
  /** Caminho estático do áudio narrado (ex.: `/audio/tour/01-prompt.mp3`). */
  audioSrc?: string;
};

export type PopoverPosition = {
  top: number;
  left: number;
  placement: "bottom" | "top" | "center";
};

const EDGE_MARGIN = 16;
const SPOTLIGHT_PAD = 6;
const POPOVER_GAP = 14;
const DEFAULT_POPOVER = { width: 416, height: 300 };

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(Math.max(min, max), value));

const hasSize = (rect: DOMRect | null): rect is DOMRect =>
  rect !== null && rect.width > 0 && rect.height > 0;

/** Calcula a posição do balão flutuante em volta do elemento focado, evitando `avoidRect`. */
export function computePopoverPosition(
  rect: DOMRect | null,
  viewport: { width: number; height: number },
  popoverSize: { width: number; height: number } = DEFAULT_POPOVER,
  avoidRect: DOMRect | null = null,
): PopoverPosition {
  const width = Math.min(popoverSize.width, Math.max(240, viewport.width - EDGE_MARGIN * 2));
  const height = popoverSize.height;
  const maxRight =
    hasSize(avoidRect) && avoidRect.left >= width + EDGE_MARGIN * 2
      ? avoidRect.left - EDGE_MARGIN - width
      : viewport.width - width - EDGE_MARGIN;
  const centerLeft = clamp((viewport.width - width) / 2, EDGE_MARGIN, maxRight);
  const centerTop = clamp(
    (viewport.height - height) / 2,
    EDGE_MARGIN,
    viewport.height - height - EDGE_MARGIN,
  );

  if (!hasSize(rect)) {
    return { top: centerTop, left: centerLeft, placement: "center" };
  }

  const coversMost = rect.width >= viewport.width * 0.85 && rect.height >= viewport.height * 0.65;
  if (coversMost) {
    return { top: centerTop, left: centerLeft, placement: "center" };
  }

  const idealLeft = rect.left + rect.width / 2 - width / 2;
  const left = clamp(idealLeft, EDGE_MARGIN, maxRight);
  const belowTop = rect.bottom + SPOTLIGHT_PAD + POPOVER_GAP;
  const aboveTop = rect.top - SPOTLIGHT_PAD - POPOVER_GAP - height;

  if (belowTop + height + EDGE_MARGIN <= viewport.height) {
    return { top: belowTop, left, placement: "bottom" };
  }
  if (aboveTop >= EDGE_MARGIN) {
    return { top: aboveTop, left, placement: "top" };
  }
  return {
    top: clamp(belowTop, EDGE_MARGIN, viewport.height - height - EDGE_MARGIN),
    left,
    placement: "bottom",
  };
}

export type SpotlightTourProps = {
  steps: readonly SpotlightStep[];
  open: boolean;
  onClose: () => void;
  onStepChange?: (step: SpotlightStep, index: number) => void;
  initialStep?: number;
};

/**
 * Tutorial guiado estilo coachmark/spotlight: escurece a interface, recorta o foco no
 * elemento explicado (e opcionalmente no painel lateral) e exibe um balão flutuante.
 */
export function SpotlightTour({
  steps,
  open,
  onClose,
  onStepChange,
  initialStep = 0,
}: SpotlightTourProps) {
  const maskId = useId();
  const maxIdx = Math.max(0, steps.length - 1);
  const [stepIndex, setStepIndex] = useState(() => clamp(initialStep, 0, maxIdx));
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null);
  const [secondaryRect, setSecondaryRect] = useState<DOMRect | null>(null);
  const [muted, setMuted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const onStepChangeRef = useRef(onStepChange);
  onStepChangeRef.current = onStepChange;
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== "undefined" ? window.innerWidth : 1280,
    height: typeof window !== "undefined" ? window.innerHeight : 720,
  }));

  const current = steps[stepIndex] ?? steps[0];

  const stopAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.onplay = null;
    audio.onpause = null;
    audio.onended = null;
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      /* Ignora ambientes sem suporte completo a HTMLMediaElement (ex.: jsdom). */
    }
    audioRef.current = null;
    setPlaying(false);
  }, []);

  const playCurrent = useCallback((restart = false) => {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      if (restart || audio.ended) audio.currentTime = 0;
      const result = audio.play();
      if (result && typeof result.catch === "function") {
        void result
          .then(() => setAutoplayBlocked(false))
          .catch(() => {
            setPlaying(false);
            setAutoplayBlocked(true);
          });
      }
    } catch {
      setPlaying(false);
      setAutoplayBlocked(true);
    }
  }, []);

  const togglePlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      try {
        audio.pause();
      } catch {
        /* Ignora jsdom. */
      }
      return;
    }
    if (muted) setMuted(false);
    playCurrent(false);
  }, [muted, playCurrent, playing]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      const audio = audioRef.current;
      if (next && audio) {
        try {
          audio.pause();
        } catch {
          /* Ignora jsdom. */
        }
      } else if (!next && audio) {
        playCurrent(false);
      }
      return next;
    });
  }, [playCurrent]);

  const goTo = useCallback(
    (next: number) => {
      const clamped = clamp(next, 0, maxIdx);
      setStepIndex(clamped);
      saveTourState({ step: clamped, completed: false });
    },
    [maxIdx],
  );

  const finish = useCallback(() => {
    stopAudio();
    saveTourState({ step: maxIdx, completed: true });
    onClose();
  }, [maxIdx, onClose, stopAudio]);

  useEffect(() => {
    stopAudio();
    setAutoplayBlocked(false);
    if (!open || !current?.audioSrc || typeof Audio === "undefined") return;
    let audio: HTMLAudioElement;
    try {
      audio = new Audio(current.audioSrc);
    } catch {
      return;
    }
    audio.preload = "auto";
    audio.onplay = () => setPlaying(true);
    audio.onpause = () => setPlaying(false);
    audio.onended = () => setPlaying(false);
    audioRef.current = audio;
    if (!mutedRef.current) playCurrent(true);
    return () => {
      stopAudio();
    };
  }, [open, current?.audioSrc, playCurrent, stopAudio]);

  useEffect(() => {
    if (!open || !current) return;
    onStepChangeRef.current?.(current, stepIndex);
  }, [open, current, stepIndex]);

  useLayoutEffect(() => {
    if (!open || !current) return;
    const measure = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      const el = document.querySelector(current.target);
      setTargetRect(el ? el.getBoundingClientRect() : null);
      const sec = current.secondaryTarget ? document.querySelector(current.secondaryTarget) : null;
      setSecondaryRect(sec ? sec.getBoundingClientRect() : null);
    };
    measure();
    const raf = window.requestAnimationFrame(measure);
    const retry = window.setTimeout(measure, 120);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(retry);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, current]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inField =
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (event.key === "Escape") {
        event.preventDefault();
        finish();
      } else if (!inField && event.key === "ArrowRight" && stepIndex < maxIdx) {
        event.preventDefault();
        goTo(stepIndex + 1);
      } else if (!inField && event.key === "ArrowLeft" && stepIndex > 0) {
        event.preventDefault();
        goTo(stepIndex - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, stepIndex, maxIdx, goTo, finish]);

  if (!open || steps.length === 0 || !current) return null;

  const isLast = stepIndex >= maxIdx;
  const rectValid = hasSize(targetRect);
  const secondaryValid = hasSize(secondaryRect);
  const coversMost =
    rectValid &&
    targetRect.width >= viewport.width * 0.85 &&
    targetRect.height >= viewport.height * 0.65;
  const popover = computePopoverPosition(
    targetRect,
    viewport,
    DEFAULT_POPOVER,
    secondaryValid ? secondaryRect : null,
  );
  const padRect = (r: DOMRect, pad = SPOTLIGHT_PAD) => ({
    x: Math.max(0, r.left - pad),
    y: Math.max(0, r.top - pad),
    width: r.width + pad * 2,
    height: r.height + pad * 2,
  });
  const primaryBox = rectValid
    ? coversMost
      ? {
          x: targetRect.left + 10,
          y: targetRect.top + 10,
          width: Math.max(0, targetRect.width - 20),
          height: Math.max(0, targetRect.height - 20),
        }
      : padRect(targetRect)
    : null;
  const secondaryBox = secondaryValid ? padRect(secondaryRect, 4) : null;

  return (
    <div className="pointer-events-none fixed inset-0 z-50">
      <svg
        data-testid={primaryBox ? "spotlight-hole" : "spotlight-backdrop"}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 h-full w-full"
        width={viewport.width}
        height={viewport.height}
      >
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {primaryBox ? (
              <rect
                x={primaryBox.x}
                y={primaryBox.y}
                width={primaryBox.width}
                height={primaryBox.height}
                rx="10"
                fill="black"
              />
            ) : null}
            {secondaryBox ? (
              <rect
                x={secondaryBox.x}
                y={secondaryBox.y}
                width={secondaryBox.width}
                height={secondaryBox.height}
                rx="10"
                fill="black"
              />
            ) : null}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(0, 0, 0, 0.72)"
          mask={`url(#${maskId})`}
        />
      </svg>

      {primaryBox ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-[10px] ring-2 ring-primary transition-all duration-200"
          style={{
            top: primaryBox.y,
            left: primaryBox.x,
            width: primaryBox.width,
            height: primaryBox.height,
          }}
        />
      ) : null}

      {secondaryBox ? (
        <div
          data-testid="spotlight-secondary"
          aria-hidden="true"
          className="pointer-events-none fixed rounded-[10px] ring-2 ring-primary/80 transition-all duration-200"
          style={{
            top: secondaryBox.y,
            left: secondaryBox.x,
            width: secondaryBox.width,
            height: secondaryBox.height,
          }}
        />
      ) : null}

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Tour guiado do Agent Studio"
        className="pointer-events-auto fixed z-10 grid max-h-[min(32rem,calc(100vh-2rem))] w-[min(26rem,calc(100vw-2rem))] gap-3 overflow-y-auto rounded-xl border border-border bg-surface p-4 shadow-2xl"
        style={{ top: popover.top, left: popover.left }}
      >
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Badge variant="primary">
              Passo {stepIndex + 1} de {steps.length}
            </Badge>
            {current.area ? <Badge variant="neutral">{current.area}</Badge> : null}
          </div>
          <Button variant="ghost" size="sm" onClick={finish}>
            Pular tour
          </Button>
        </header>

        <progress
          value={stepIndex + 1}
          max={steps.length}
          aria-label="Progresso do tour"
          className="h-1.5 w-full overflow-hidden rounded bg-muted accent-primary"
        />

        {current.audioSrc ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background/60 px-2.5 py-1.5">
            <Button variant="secondary" size="sm" className="h-7 text-xs" onClick={togglePlayback}>
              {playing ? "Pausar" : "Ouvir"}
            </Button>
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={toggleMute}>
              {muted ? "Ativar voz" : "Silenciar"}
            </Button>
            <span className="ml-auto text-muted-foreground text-xs">
              {muted
                ? "Voz silenciada"
                : playing
                  ? "Narrando…"
                  : autoplayBlocked
                    ? "Clique em Ouvir"
                    : "Narração pronta"}
            </span>
          </div>
        ) : null}

        <div className="grid gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold text-base">{current.title}</h2>
            {current.shortcut ? (
              <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                {current.shortcut}
              </kbd>
            ) : null}
          </div>
          <p className="text-muted-foreground text-sm leading-relaxed">{current.description}</p>
          {current.items && current.items.length > 0 ? (
            <ul className="mt-1 grid gap-1.5 rounded-lg border border-border bg-background/60 p-2.5 text-xs leading-relaxed">
              {current.items.map((item) => {
                const sep = item.indexOf(":");
                return (
                  <li key={item} className="text-muted-foreground">
                    {sep > 0 ? (
                      <>
                        <strong className="font-semibold text-foreground">
                          {item.slice(0, sep + 1)}
                        </strong>
                        {item.slice(sep + 1)}
                      </>
                    ) : (
                      item
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <ol aria-label="Etapas do tour" className="flex items-center gap-1">
            {steps.map((step, idx) => (
              <li key={step.id}>
                <Button
                  variant={idx === stepIndex ? "secondary" : "ghost"}
                  size="sm"
                  aria-current={idx === stepIndex ? "step" : undefined}
                  onClick={() => goTo(idx)}
                  className="h-7 w-7 px-0 text-xs"
                >
                  {idx + 1}
                </Button>
              </li>
            ))}
          </ol>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={stepIndex === 0}
              onClick={() => goTo(stepIndex - 1)}
            >
              Anterior
            </Button>
            <Button size="sm" onClick={() => (isLast ? finish() : goTo(stepIndex + 1))}>
              {isLast ? "Concluir" : "Próximo"}
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}
