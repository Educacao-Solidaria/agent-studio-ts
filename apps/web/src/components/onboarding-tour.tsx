import { type KeyboardEvent, useState } from "react";
import { cn } from "../lib/cn.ts";
import { Badge } from "./ui/badge.tsx";
import { Button } from "./ui/button.tsx";

export type TourStep = {
  id: string;
  title: string;
  description: string;
  shortcut?: string;
  area?: string;
};

export const DEFAULT_TOUR_STEPS: TourStep[] = [
  {
    id: "canvas",
    area: "Editor Visual",
    title: "Canvas de Fluxos",
    description:
      "Conecte nós de Gateway, Cache Semântico, RAG Híbrido e Avaliação com validação em tempo real.",
    shortcut: "Ctrl+K",
  },
  {
    id: "chat",
    area: "Execução",
    title: "Chat & Streaming SSE",
    description:
      "Envie prompts, acompanhe TTFT e TPS ao vivo e inspecione chamadas de ferramentas MCP.",
    shortcut: "Enter",
  },
  {
    id: "telemetry",
    area: "Observabilidade",
    title: "Traces, Qualidade & SLA",
    description:
      "Analise waterfall de latência, radar de fidelidade, alertas de SLA e dashboard executivo.",
    shortcut: "Alt+T",
  },
  {
    id: "credentials",
    area: "Operação",
    title: "Variáveis & Runtime",
    description:
      "Gerencie variáveis .env com redação de segredos e configurações injetadas via /env.js.",
    shortcut: "Esc",
  },
];

export const TOUR_STORAGE_KEY = "agent-studio:onboarding-tour:v1";

/** Carrega progresso salvo do tour em `localStorage`, tratando JSON inválido com segurança. */
export function loadTourState(): { step: number; completed: boolean } {
  try {
    const raw = globalThis.localStorage?.getItem(TOUR_STORAGE_KEY);
    if (!raw) return { step: 0, completed: false };
    const parsed = JSON.parse(raw) as { step?: unknown; completed?: unknown };
    return {
      step: typeof parsed.step === "number" && parsed.step >= 0 ? Math.floor(parsed.step) : 0,
      completed: Boolean(parsed.completed),
    };
  } catch {
    return { step: 0, completed: false };
  }
}

/** Persiste progresso do tour em `localStorage`. */
export function saveTourState(state: { step: number; completed: boolean }): void {
  try {
    globalThis.localStorage?.setItem(TOUR_STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* Ignora falha de cota ou modo privado. */
  }
}

/** Tour interativo guiado para novos desenvolvedores com persistência e navegação por teclado. */
export function OnboardingTour({
  steps = DEFAULT_TOUR_STEPS,
  defaultOpen,
  onComplete,
  className,
}: {
  steps?: TourStep[];
  defaultOpen?: boolean;
  onComplete?: () => void;
  className?: string;
}) {
  const initial = loadTourState();
  const maxIdx = Math.max(0, steps.length - 1);
  const [stepIndex, setStepIndex] = useState(Math.min(maxIdx, initial.step));
  const [open, setOpen] = useState(defaultOpen ?? !initial.completed);

  if (steps.length === 0) return null;

  const current = steps[stepIndex] ?? steps[0];
  if (!current) return null;

  const goTo = (next: number) => {
    const clamped = Math.max(0, Math.min(maxIdx, next));
    setStepIndex(clamped);
    saveTourState({ step: clamped, completed: false });
  };

  const finish = () => {
    setOpen(false);
    saveTourState({ step: maxIdx, completed: true });
    onComplete?.();
  };

  const restart = () => {
    setStepIndex(0);
    setOpen(true);
    saveTourState({ step: 0, completed: false });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") finish();
    else if (e.key === "ArrowRight" && stepIndex < maxIdx) goTo(stepIndex + 1);
    else if (e.key === "ArrowLeft" && stepIndex > 0) goTo(stepIndex - 1);
  };

  if (!open) {
    return (
      <div
        className={cn(
          "flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-4 py-2",
          className,
        )}
      >
        <span className="text-muted-foreground text-xs">Tour inicial concluído</span>
        <Button variant="secondary" size="sm" onClick={restart}>
          Reiniciar tour
        </Button>
      </div>
    );
  }

  const isLast = stepIndex >= maxIdx;

  return (
    <section
      aria-label="Tour guiado do Agent Studio"
      onKeyDown={onKeyDown}
      className={cn("grid gap-3 rounded-lg border border-border bg-surface p-4", className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant="primary">
            Passo {stepIndex + 1} de {steps.length}
          </Badge>
          {current.area && <Badge variant="neutral">{current.area}</Badge>}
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

      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-base">{current.title}</h3>
          {current.shortcut && (
            <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
              {current.shortcut}
            </kbd>
          )}
        </div>
        <p className="text-muted-foreground text-sm">{current.description}</p>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <ol aria-label="Etapas do tour" className="flex items-center gap-1">
          {steps.map((s, idx) => (
            <li key={s.id}>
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
    </section>
  );
}
