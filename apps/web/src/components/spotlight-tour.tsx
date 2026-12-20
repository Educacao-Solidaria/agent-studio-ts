import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { cn } from "../lib/cn.ts";
import { Icon } from "./icons.tsx";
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

export type PopoverPlacement = "bottom" | "top" | "right" | "left" | "center";

export type PopoverPosition = {
  top: number;
  left: number;
  placement: PopoverPlacement;
  /** Deslocamento em px ao longo da borda voltada ao alvo para a seta direcional. */
  arrowOffset?: number;
};

type RectLike = Pick<DOMRect, "top" | "left" | "right" | "bottom" | "width" | "height">;

type BoxRect = {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};

const EDGE_MARGIN = 16;
const SPOTLIGHT_PAD = 6;
const SECONDARY_PAD = 4;
const POPOVER_GAP = 14;
const DEFAULT_POPOVER = { width: 376, height: 320 };

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(Math.max(min, max), value));

const hasSize = (rect: RectLike | null): rect is RectLike =>
  rect !== null && rect.width > 0 && rect.height > 0;

const toBoxRect = (rect: RectLike | null): BoxRect | null =>
  hasSize(rect)
    ? {
        top: rect.top,
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      }
    : null;

const padBox = (rect: RectLike, pad: number): BoxRect => ({
  top: rect.top - pad,
  left: rect.left - pad,
  right: rect.right + pad,
  bottom: rect.bottom + pad,
  width: rect.width + pad * 2,
  height: rect.height + pad * 2,
});

const intersectBox = (a: BoxRect, b: BoxRect): BoxRect | null => {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.right, b.right);
  const bottom = Math.min(a.bottom, b.bottom);
  if (right <= left || bottom <= top) return null;
  return { top, left, right, bottom, width: right - left, height: bottom - top };
};

const sameBox = (a: BoxRect | null, b: BoxRect | null): boolean => {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
};

const overlapArea = (a: BoxRect, b: BoxRect | null): number => {
  if (!b) return 0;
  const x = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const y = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return x * y;
};

const makeCandidateBox = (top: number, left: number, width: number, height: number): BoxRect => ({
  top,
  left,
  right: left + width,
  bottom: top + height,
  width,
  height,
});

/**
 * Calcula a posição do balão flutuante avaliando os 4 lados (`bottom`, `top`, `right`, `left`),
 * medindo o tamanho real do balão, evitando sobrepor o alvo e `avoidRect`, e mantendo o balão
 * estritamente dentro das margens seguras da viewport.
 */
export function computePopoverPosition(
  rect: RectLike | null,
  viewport: { width: number; height: number },
  popoverSize: { width: number; height: number } = DEFAULT_POPOVER,
  avoidRect: RectLike | null = null,
): PopoverPosition {
  const width = Math.min(popoverSize.width, Math.max(240, viewport.width - EDGE_MARGIN * 2));
  const height = Math.min(popoverSize.height, Math.max(160, viewport.height - EDGE_MARGIN * 2));
  const safeTop = EDGE_MARGIN;
  const safeBottom = viewport.height - EDGE_MARGIN;
  const safeLeft = EDGE_MARGIN;
  const avoidOnRight = hasSize(avoidRect) && avoidRect.left >= width + EDGE_MARGIN * 2;
  const safeRight = avoidOnRight ? avoidRect.left - EDGE_MARGIN : viewport.width - EDGE_MARGIN;
  const maxLeft = Math.max(safeLeft, safeRight - width);
  const maxTop = Math.max(safeTop, safeBottom - height);

  const centerLeft = clamp((safeLeft + safeRight - width) / 2, safeLeft, maxLeft);
  const centerTop = clamp((viewport.height - height) / 2, safeTop, maxTop);

  if (!hasSize(rect)) {
    return { top: centerTop, left: centerLeft, placement: "center" };
  }

  const coversMost = rect.width >= viewport.width * 0.85 && rect.height >= viewport.height * 0.65;
  if (coversMost) {
    return { top: centerTop, left: centerLeft, placement: "center" };
  }

  const targetBox = padBox(rect, SPOTLIGHT_PAD);
  const avoidBox = hasSize(avoidRect) ? padBox(avoidRect, SECONDARY_PAD) : null;
  const targetCx = rect.left + rect.width / 2;
  const targetCy = rect.top + rect.height / 2;
  const minHorizAlign = Math.min(24, targetBox.width * 0.5);
  const minVertAlign = Math.min(24, targetBox.height * 0.5);

  type Candidate = {
    placement: Exclude<PopoverPlacement, "center">;
    top: number;
    left: number;
    fits: boolean;
    aligned: boolean;
    targetOverlap: number;
    avoidOverlap: number;
    arrowOffset?: number;
    distance: number;
  };

  const evaluate = (
    placement: Exclude<PopoverPlacement, "center">,
    rawTop: number,
    rawLeft: number,
    fits: boolean,
  ): Candidate => {
    const top = clamp(rawTop, safeTop, maxTop);
    const left = clamp(rawLeft, safeLeft, maxLeft);
    const box = makeCandidateBox(top, left, width, height);
    const targetOverlap = overlapArea(box, targetBox);
    const avoidOverlap = overlapArea(box, avoidBox);

    const horizOverlap = Math.min(box.right, targetBox.right) - Math.max(box.left, targetBox.left);
    const vertOverlap = Math.min(box.bottom, targetBox.bottom) - Math.max(box.top, targetBox.top);
    const aligned =
      placement === "bottom" || placement === "top"
        ? horizOverlap >= minHorizAlign
        : vertOverlap >= minVertAlign;

    const edgeGap =
      placement === "bottom"
        ? Math.abs(box.top - targetBox.bottom)
        : placement === "top"
          ? Math.abs(targetBox.top - box.bottom)
          : placement === "right"
            ? Math.abs(box.left - targetBox.right)
            : Math.abs(targetBox.left - box.right);

    const canShowArrow = targetOverlap === 0 && aligned && edgeGap <= 110;
    const arrowOffset = canShowArrow
      ? placement === "bottom" || placement === "top"
        ? clamp(targetCx - left, 22, width - 22)
        : clamp(targetCy - top, 22, height - 22)
      : undefined;

    const dx = left + width / 2 - targetCx;
    const dy = top + height / 2 - targetCy;

    return {
      placement,
      top,
      left,
      fits,
      aligned,
      targetOverlap,
      avoidOverlap,
      arrowOffset,
      distance: Math.hypot(dx, dy),
    };
  };

  const bottomTop = targetBox.bottom + POPOVER_GAP;
  const topTop = targetBox.top - POPOVER_GAP - height;
  const rightLeft = targetBox.right + POPOVER_GAP;
  const leftLeft = Math.min(targetBox.left - POPOVER_GAP - width, maxLeft);
  const idealHorizLeft = clamp(targetCx - width / 2, safeLeft, maxLeft);
  const idealVertTop = clamp(targetCy - height / 2, safeTop, maxTop);

  const candidates: Candidate[] = [
    evaluate(
      "bottom",
      bottomTop,
      idealHorizLeft,
      bottomTop + height <= safeBottom && idealHorizLeft + width <= safeRight,
    ),
    evaluate(
      "top",
      topTop,
      idealHorizLeft,
      topTop >= safeTop && idealHorizLeft + width <= safeRight,
    ),
    evaluate(
      "right",
      idealVertTop,
      rightLeft,
      rightLeft + width <= safeRight && idealVertTop + height <= safeBottom,
    ),
    evaluate(
      "left",
      idealVertTop,
      leftLeft,
      leftLeft >= safeLeft && leftLeft + width <= safeRight && idealVertTop + height <= safeBottom,
    ),
  ];

  // Prioridade: lado sem sobreposição, dentro da viewport e alinhado ao alvo.
  const clean = candidates.find(
    (c) => c.fits && c.aligned && c.targetOverlap === 0 && c.avoidOverlap === 0,
  );
  if (clean) {
    return {
      top: clean.top,
      left: clean.left,
      placement: clean.placement,
      arrowOffset: clean.arrowOffset,
    };
  }

  // Fallback estrito: minimiza sobreposição (priorizando não cobrir o painel lateral) e clampa.
  const score = (c: Candidate) =>
    c.avoidOverlap * 4 + c.targetOverlap * 2 + (c.fits ? 0 : 1_000_000) + c.distance * 0.01;
  const best = candidates.reduce((acc, cur) => (score(cur) < score(acc) ? cur : acc));

  return {
    top: best.top,
    left: best.left,
    placement: best.placement,
    arrowOffset: best.arrowOffset,
  };
}

export type SpotlightTourProps = {
  steps: readonly SpotlightStep[];
  open: boolean;
  onClose: () => void;
  onStepChange?: (step: SpotlightStep, index: number) => void;
  initialStep?: number;
  /** Índice controlado externamente (sincronização bidirecional com cliques nos cards do canvas). */
  stepIndex?: number;
  /** Chamado quando o usuário navega pelo balão (Próximo, Anterior, pontos ou setas). */
  onStepIndexChange?: (index: number) => void;
};

/**
 * Tutorial guiado estilo coachmark/spotlight: escurece a interface, recorta o foco em 60fps
 * no elemento explicado (e opcionalmente no painel lateral) e exibe um balão flutuante com
 * posicionamento inteligente nos 4 lados e cabeçalho/rodapé fixos.
 */
export function SpotlightTour({
  steps,
  open,
  onClose,
  onStepChange,
  initialStep = 0,
  stepIndex: controlledStepIndex,
  onStepIndexChange,
}: SpotlightTourProps) {
  const maskId = useId();
  const maxIdx = Math.max(0, steps.length - 1);
  const [internalIndex, setInternalIndex] = useState(() => clamp(initialStep, 0, maxIdx));
  const activeIndex =
    controlledStepIndex !== undefined ? clamp(controlledStepIndex, 0, maxIdx) : internalIndex;

  const [targetRect, setTargetRect] = useState<BoxRect | null>(null);
  const [secondaryRect, setSecondaryRect] = useState<BoxRect | null>(null);
  const [clipRect, setClipRect] = useState<BoxRect | null>(null);
  const [popoverSize, setPopoverSize] = useState(DEFAULT_POPOVER);
  const [muted, setMuted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const onStepChangeRef = useRef(onStepChange);
  onStepChangeRef.current = onStepChange;
  const onStepIndexChangeRef = useRef(onStepIndexChange);
  onStepIndexChangeRef.current = onStepIndexChange;

  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== "undefined" ? window.innerWidth : 1280,
    height: typeof window !== "undefined" ? window.innerHeight : 720,
  }));

  const measuredRef = useRef<{
    vw: number;
    vh: number;
    target: BoxRect | null;
    secondary: BoxRect | null;
    clip: BoxRect | null;
    popW: number;
    popH: number;
  }>({
    vw: viewport.width,
    vh: viewport.height,
    target: null,
    secondary: null,
    clip: null,
    popW: DEFAULT_POPOVER.width,
    popH: DEFAULT_POPOVER.height,
  });

  const current = steps[activeIndex] ?? steps[0];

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
      saveTourState({ step: clamped, completed: false });
      if (controlledStepIndex === undefined) {
        setInternalIndex(clamped);
      }
      onStepIndexChangeRef.current?.(clamped);
    },
    [controlledStepIndex, maxIdx],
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
    onStepChangeRef.current?.(current, activeIndex);
  }, [open, current, activeIndex]);

  useLayoutEffect(() => {
    if (!open || !current) return;

    let rafId = 0;
    let active = true;

    const measure = () => {
      if (!active) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const el = document.querySelector(current.target);
      const rawTarget = toBoxRect(el ? el.getBoundingClientRect() : null);

      let nextClip: BoxRect | null = null;
      let nextTarget = rawTarget;
      if (el?.classList.contains("react-flow__node")) {
        const flowEl = el.closest(".react-flow");
        nextClip = toBoxRect(flowEl ? flowEl.getBoundingClientRect() : null);
        if (nextTarget && nextClip) {
          nextTarget = intersectBox(nextTarget, nextClip);
        }
      }

      const sec = current.secondaryTarget ? document.querySelector(current.secondaryTarget) : null;
      const nextSecondary = toBoxRect(sec ? sec.getBoundingClientRect() : null);

      const popEl = popoverRef.current;
      const popRect = popEl ? popEl.getBoundingClientRect() : null;
      const nextPopW = popRect && popRect.width > 0 ? popRect.width : measuredRef.current.popW;
      const nextPopH = popRect && popRect.height > 0 ? popRect.height : measuredRef.current.popH;

      const prev = measuredRef.current;
      if (prev.vw !== vw || prev.vh !== vh) {
        prev.vw = vw;
        prev.vh = vh;
        setViewport({ width: vw, height: vh });
      }
      if (!sameBox(prev.target, nextTarget)) {
        prev.target = nextTarget;
        setTargetRect(nextTarget);
      }
      if (!sameBox(prev.secondary, nextSecondary)) {
        prev.secondary = nextSecondary;
        setSecondaryRect(nextSecondary);
      }
      if (!sameBox(prev.clip, nextClip)) {
        prev.clip = nextClip;
        setClipRect(nextClip);
      }
      if (Math.abs(prev.popW - nextPopW) >= 0.5 || Math.abs(prev.popH - nextPopH) >= 0.5) {
        prev.popW = nextPopW;
        prev.popH = nextPopH;
        setPopoverSize({ width: nextPopW, height: nextPopH });
      }
    };

    const tick = () => {
      measure();
      if (active) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    measure();
    rafId = window.requestAnimationFrame(tick);
    window.addEventListener("resize", measure);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && popoverRef.current) {
      observer = new ResizeObserver(measure);
      observer.observe(popoverRef.current);
    }

    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", measure);
      observer?.disconnect();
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
      } else if (!inField && event.key === "ArrowRight" && activeIndex < maxIdx) {
        event.preventDefault();
        goTo(activeIndex + 1);
      } else if (!inField && event.key === "ArrowLeft" && activeIndex > 0) {
        event.preventDefault();
        goTo(activeIndex - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, activeIndex, maxIdx, goTo, finish]);

  if (!open || steps.length === 0 || !current) return null;

  const isLast = activeIndex >= maxIdx;
  const rectValid = hasSize(targetRect);
  const secondaryValid = hasSize(secondaryRect);
  const coversMost =
    rectValid &&
    targetRect.width >= viewport.width * 0.85 &&
    targetRect.height >= viewport.height * 0.65;

  const popover = computePopoverPosition(
    targetRect,
    viewport,
    popoverSize,
    secondaryValid ? secondaryRect : null,
  );

  const toCutout = (r: BoxRect, pad: number, clampBounds?: BoxRect | null) => {
    let left = Math.max(0, r.left - pad);
    let top = Math.max(0, r.top - pad);
    let right = Math.min(viewport.width, r.right + pad);
    let bottom = Math.min(viewport.height, r.bottom + pad);
    if (clampBounds) {
      left = Math.max(left, clampBounds.left);
      top = Math.max(top, clampBounds.top);
      right = Math.min(right, clampBounds.right);
      bottom = Math.min(bottom, clampBounds.bottom);
    }
    const width = Math.max(0, right - left);
    const height = Math.max(0, bottom - top);
    if (width <= 0 || height <= 0) return null;
    return { x: left, y: top, width, height };
  };

  const primaryBox = rectValid
    ? coversMost
      ? {
          x: targetRect.left + 10,
          y: targetRect.top + 10,
          width: Math.max(0, targetRect.width - 20),
          height: Math.max(0, targetRect.height - 20),
        }
      : toCutout(targetRect, SPOTLIGHT_PAD, clipRect)
    : null;
  const secondaryBox = secondaryValid ? toCutout(secondaryRect, SECONDARY_PAD) : null;

  const arrowStyle =
    popover.arrowOffset !== undefined
      ? popover.placement === "bottom" || popover.placement === "top"
        ? { left: popover.arrowOffset - 5 }
        : { top: popover.arrowOffset - 5 }
      : undefined;

  const arrowClass =
    popover.placement === "bottom"
      ? "-top-[6px] border-t border-l"
      : popover.placement === "top"
        ? "-bottom-[6px] border-r border-b"
        : popover.placement === "right"
          ? "-left-[6px] border-b border-l"
          : popover.placement === "left"
            ? "-right-[6px] border-t border-r"
            : "";

  const progressPct = ((activeIndex + 1) / steps.length) * 100;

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
          fill="rgba(0, 0, 0, 0.58)"
          mask={`url(#${maskId})`}
        />
      </svg>

      {primaryBox ? (
        <div
          data-testid="spotlight-primary-ring"
          aria-hidden="true"
          className="pointer-events-none fixed rounded-[10px] ring-2 ring-primary shadow-[0_0_0_4px_color-mix(in_oklab,var(--color-primary)_22%,transparent)]"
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
          className="pointer-events-none fixed rounded-[10px] ring-1 ring-primary/70 shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-primary)_12%,transparent)]"
          style={{
            top: secondaryBox.y,
            left: secondaryBox.x,
            width: secondaryBox.width,
            height: secondaryBox.height,
          }}
        />
      ) : null}

      <div
        ref={popoverRef}
        role="dialog"
        aria-modal="false"
        aria-label="Tour guiado do Agent Studio"
        data-placement={popover.placement}
        className="pointer-events-auto fixed z-10 w-[min(23.5rem,calc(100vw-2rem))]"
        style={{ top: popover.top, left: popover.left }}
      >
        {popover.placement !== "center" && arrowStyle ? (
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute z-10 size-2.5 rotate-45 border-border bg-surface",
              arrowClass,
            )}
            style={arrowStyle}
          />
        ) : null}

        <div className="flex max-h-[min(32rem,calc(100dvh-2rem))] flex-col overflow-hidden rounded-xl border border-border bg-surface text-surface-foreground shadow-2xl">
          <header className="shrink-0 border-b border-border/70 px-4 pt-3 pb-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <Badge variant="primary" className="shrink-0">
                  Passo {activeIndex + 1} de {steps.length}
                </Badge>
                {current.area ? (
                  <Badge variant="neutral" className="truncate">
                    {current.area}
                  </Badge>
                ) : null}
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={finish}
                className="h-7 shrink-0 px-2 text-muted-foreground text-xs hover:text-foreground"
              >
                Pular tour
              </Button>
            </div>
            <progress
              value={activeIndex + 1}
              max={steps.length}
              aria-label="Progresso do tour"
              className="sr-only"
            />
            <div
              aria-hidden="true"
              className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {current.audioSrc ? (
              <div className="mb-3 flex items-center gap-1.5 rounded-lg border border-border/80 bg-background/70 px-2.5 py-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-7 gap-1.5 px-2.5 text-xs"
                  onClick={togglePlayback}
                >
                  <Icon name={playing ? "pause" : "run"} size={12} />
                  {playing ? "Pausar" : "Ouvir"}
                </Button>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={toggleMute}>
                  {muted ? "Ativar voz" : "Silenciar"}
                </Button>
                <span className="ml-auto flex items-center gap-1.5 text-muted-foreground text-[11px]">
                  {playing ? (
                    <span
                      aria-hidden="true"
                      className="size-1.5 animate-pulse rounded-full bg-primary"
                    />
                  ) : null}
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
                <h2 className="font-semibold text-[15px] leading-snug tracking-tight text-foreground">
                  {current.title}
                </h2>
                {current.shortcut ? (
                  <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                    {current.shortcut}
                  </kbd>
                ) : null}
              </div>
              <p className="text-muted-foreground text-[13px] leading-relaxed">
                {current.description}
              </p>
              {current.items && current.items.length > 0 ? (
                <ul className="mt-1.5 grid gap-1.5 rounded-lg border border-border/80 bg-background/60 p-2.5 text-xs leading-relaxed">
                  {current.items.map((item) => {
                    const sep = item.indexOf(":");
                    return (
                      <li key={item} className="flex items-start gap-2 text-muted-foreground">
                        <span
                          aria-hidden="true"
                          className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary/75"
                        />
                        <span>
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
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          </div>

          <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-surface px-4 py-2.5">
            <ol aria-label="Etapas do tour" className="flex items-center gap-0.5">
              {steps.map((step, idx) => {
                const isActive = idx === activeIndex;
                const isVisited = idx < activeIndex;
                return (
                  <li key={step.id}>
                    <button
                      type="button"
                      aria-label={`Ir para passo ${idx + 1}: ${step.title}`}
                      aria-current={isActive ? "step" : undefined}
                      onClick={() => goTo(idx)}
                      className="group flex h-6 items-center justify-center rounded-full px-1 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span
                        className={cn(
                          "h-1.5 rounded-full transition-all duration-200",
                          isActive
                            ? "w-4 bg-primary"
                            : isVisited
                              ? "w-1.5 bg-primary/45 group-hover:bg-primary/80"
                              : "w-1.5 bg-muted-foreground/30 group-hover:bg-muted-foreground/60",
                        )}
                      />
                    </button>
                  </li>
                );
              })}
            </ol>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                disabled={activeIndex === 0}
                onClick={() => goTo(activeIndex - 1)}
                className="h-8 px-2.5 text-xs"
              >
                Anterior
              </Button>
              <Button
                size="sm"
                onClick={() => (isLast ? finish() : goTo(activeIndex + 1))}
                className="h-8 px-3 text-xs"
              >
                {isLast ? "Concluir" : "Próximo"}
              </Button>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}
