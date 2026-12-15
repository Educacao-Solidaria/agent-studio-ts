import { type FormEvent, useState } from "react";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { cn } from "../lib/cn.ts";

export type FeedbackRating = "up" | "down";

export type FeedbackEntry = {
  messageId: string;
  rating: FeedbackRating;
  reason?: string;
  updatedAt: number;
};

export const FEEDBACK_STORAGE_KEY = "agent-studio:feedback:v1";

/** Carrega avaliações salvas no `localStorage`, ignorando JSON inválido. */
export function loadFeedback(): Record<string, FeedbackEntry> {
  try {
    const raw = globalThis.localStorage?.getItem(FEEDBACK_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, FeedbackEntry>)
      : {};
  } catch {
    return {};
  }
}

/** Persiste o mapa de avaliações no `localStorage` quando disponível. */
export function saveFeedback(map: Record<string, FeedbackEntry>): void {
  try {
    globalThis.localStorage?.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* Ignora falha de cota ou modo privado sem quebrar a conversa. */
  }
}

function ThumbIcon({ down = false }: { down?: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={down ? "rotate-180" : undefined}
    >
      <path d="M7 10v12" />
      <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
    </svg>
  );
}

/** Avaliação rápida (positivo/negativo) com motivo opcional para respostas do agente. */
export function FeedbackWidget({
  messageId,
  value,
  defaultValue,
  onChange,
  className,
}: {
  messageId: string;
  value?: FeedbackEntry;
  defaultValue?: FeedbackEntry;
  onChange?: (entry: FeedbackEntry | null) => void;
  className?: string;
}) {
  const [internal, setInternal] = useState<FeedbackEntry | undefined>(defaultValue);
  const current = value !== undefined ? value : internal;
  const [noteOpen, setNoteOpen] = useState(false);
  const [reason, setReason] = useState(current?.reason ?? "");
  const [saved, setSaved] = useState(false);

  const commit = (next: FeedbackEntry | null) => {
    if (value === undefined) setInternal(next ?? undefined);
    onChange?.(next);
  };

  const pick = (rating: FeedbackRating) => {
    if (current?.rating === rating) {
      setNoteOpen(false);
      setSaved(false);
      return commit(null);
    }
    const entry: FeedbackEntry = { messageId, rating, updatedAt: Date.now() };
    commit(entry);
    setNoteOpen(rating === "down");
    setSaved(rating === "up");
  };

  const submitReason = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    commit({
      messageId,
      rating: "down",
      reason: trimmed || undefined,
      updatedAt: Date.now(),
    });
    setNoteOpen(false);
    setSaved(true);
  };

  return (
    <div className={cn("grid gap-1.5 pt-1", className)}>
      <fieldset
        aria-label="Avaliar resposta"
        className="flex flex-wrap items-center gap-1 border-0 p-0"
      >
        <Button
          variant={current?.rating === "up" ? "secondary" : "ghost"}
          size="sm"
          aria-pressed={current?.rating === "up"}
          aria-label="Útil (avaliação positiva)"
          onClick={() => pick("up")}
          className={cn("h-7 px-2 text-xs", current?.rating === "up" && "text-success")}
        >
          <ThumbIcon />
          Útil
        </Button>
        <Button
          variant={current?.rating === "down" ? "secondary" : "ghost"}
          size="sm"
          aria-pressed={current?.rating === "down"}
          aria-label="Não útil (avaliação negativa)"
          onClick={() => pick("down")}
          className={cn("h-7 px-2 text-xs", current?.rating === "down" && "text-danger")}
        >
          <ThumbIcon down />
          Não útil
        </Button>
        {saved && (
          <span className="ml-1 text-muted-foreground text-xs">
            Obrigado pelo feedback{current?.reason ? `: "${current.reason}"` : "."}
          </span>
        )}
      </fieldset>

      {noteOpen && (
        <form onSubmit={submitReason} className="flex flex-wrap items-center gap-1.5">
          <Input
            aria-label="Motivo da avaliação negativa"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setNoteOpen(false);
            }}
            placeholder="O que pode melhorar? (opcional)"
            className="h-8 max-w-xs text-xs"
          />
          <Button type="submit" size="sm" className="h-8">
            Enviar
          </Button>
        </form>
      )}
    </div>
  );
}
