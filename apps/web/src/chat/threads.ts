import type { ChatMessage } from "../../../../src/types/domain.ts";

/** Uma conversa de teste: histórico próprio, título editável. */
export type Thread = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
};

export type ThreadsState = { threads: Thread[]; activeId: string };

export type ThreadsAction =
  | { type: "create"; id: string; now: number }
  | { type: "select"; id: string }
  | { type: "rename"; id: string; title: string }
  | { type: "remove"; id: string; fallbackId: string; now: number }
  | { type: "messages"; id: string; messages: readonly ChatMessage[]; now: number };

export const STORAGE_KEY = "agent-studio:threads:v1";
export const DEFAULT_TITLE = "Nova conversa";
const MAX_TITLE = 80;

export const newThread = (id: string, now: number): Thread => ({
  id,
  title: DEFAULT_TITLE,
  createdAt: now,
  updatedAt: now,
  messages: [],
});

export const initialThreads = (id: string, now: number): ThreadsState => ({
  threads: [newThread(id, now)],
  activeId: id,
});

/** Título limpo numa linha; vazio volta ao padrão. */
export function cleanTitle(raw: string) {
  const title = raw.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE);
  return title || DEFAULT_TITLE;
}

const sameMessages = (a: readonly ChatMessage[], b: readonly ChatMessage[]) =>
  a.length === b.length && a.every((m, i) => m === b[i]);

export function threadsReducer(state: ThreadsState, action: ThreadsAction): ThreadsState {
  switch (action.type) {
    case "create":
      return { threads: [newThread(action.id, action.now), ...state.threads], activeId: action.id };
    case "select":
      return state.threads.some((t) => t.id === action.id)
        ? { ...state, activeId: action.id }
        : state;
    case "rename":
      return {
        ...state,
        threads: state.threads.map((t) =>
          t.id === action.id ? { ...t, title: cleanTitle(action.title) } : t,
        ),
      };
    case "remove": {
      const index = state.threads.findIndex((t) => t.id === action.id);
      if (index < 0) return state;
      const threads = state.threads.filter((t) => t.id !== action.id);
      // Nunca fica sem conversa: apagar a última abre uma nova vazia.
      if (!threads.length) return initialThreads(action.fallbackId, action.now);
      if (state.activeId !== action.id) return { ...state, threads };
      const next = threads[Math.min(index, threads.length - 1)] as Thread;
      return { threads, activeId: next.id };
    }
    case "messages":
      return {
        ...state,
        threads: state.threads.map((t) => {
          if (t.id !== action.id || sameMessages(t.messages, action.messages)) return t;
          const firstUser = action.messages.find((m) => m.role === "user")?.content;
          const title = t.title === DEFAULT_TITLE && firstUser ? cleanTitle(firstUser) : t.title;
          return { ...t, title, messages: [...action.messages], updatedAt: action.now };
        }),
      };
  }
}

const ROLES = new Set(["system", "user", "assistant", "tool"]);

function isMessage(raw: unknown): raw is ChatMessage {
  if (typeof raw !== "object" || raw === null) return false;
  const m = raw as Record<string, unknown>;
  return (
    typeof m.id === "string" &&
    typeof m.content === "string" &&
    typeof m.timestamp === "number" &&
    ROLES.has(m.role as string)
  );
}

function parseThread(raw: unknown): Thread | null {
  if (typeof raw !== "object" || raw === null) return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.id !== "string" || !t.id || !Array.isArray(t.messages)) return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return {
    id: t.id,
    title: cleanTitle(typeof t.title === "string" ? t.title : ""),
    createdAt: num(t.createdAt),
    updatedAt: num(t.updatedAt),
    messages: t.messages.filter(isMessage),
  };
}

type Store = Pick<Storage, "getItem" | "setItem">;

/** Lê o que foi salvo; dado corrompido, ilegível ou vazio vira `null` (o app começa do zero). */
export function loadThreads(store: Store | undefined): ThreadsState | null {
  try {
    const raw = JSON.parse(store?.getItem(STORAGE_KEY) ?? "null") as Record<string, unknown>;
    if (!raw || !Array.isArray(raw.threads)) return null;
    const seen = new Set<string>();
    const threads = raw.threads.flatMap((r) => {
      const t = parseThread(r);
      if (!t || seen.has(t.id)) return [];
      seen.add(t.id);
      return [t];
    });
    const first = threads[0];
    if (!first) return null;
    const activeId = threads.some((t) => t.id === raw.activeId)
      ? (raw.activeId as string)
      : first.id;
    return { threads, activeId };
  } catch {
    return null;
  }
}

/** Salva localmente; cota estourada ou storage bloqueado não derrubam o chat. */
export function saveThreads(store: Store | undefined, state: ThreadsState): boolean {
  try {
    store?.setItem(STORAGE_KEY, JSON.stringify(state));
    return Boolean(store);
  } catch {
    return false;
  }
}
