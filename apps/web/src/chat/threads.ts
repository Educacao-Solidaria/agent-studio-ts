import type { ChatMessage } from "../../../../src/types/domain.ts";

/** Uma conversa de teste: histórico próprio, título editável. */
export type Thread = { id: string; title: string; messages: ChatMessage[] };
export type ThreadsState = { threads: Thread[]; activeId: string };
export type ThreadsAction =
  | { type: "create" | "select"; id: string }
  | { type: "rename"; id: string; title: string }
  | { type: "remove"; id: string; fallbackId: string }
  | { type: "messages"; id: string; messages: readonly ChatMessage[] };
export type Store = Pick<Storage, "getItem" | "setItem">;

export const STORAGE_KEY = "agent-studio:threads:v1";
export const DEFAULT_TITLE = "Nova conversa";

export const newThread = (id: string): Thread => ({ id, title: DEFAULT_TITLE, messages: [] });
export const initialThreads = (id: string): ThreadsState => ({
  threads: [newThread(id)],
  activeId: id,
});

/** Título limpo numa linha (até 80 caracteres); vazio volta ao padrão. */
export const cleanTitle = (raw: string) =>
  raw.replace(/\s+/g, " ").trim().slice(0, 80) || DEFAULT_TITLE;

const sameMessages = (a: readonly ChatMessage[], b: readonly ChatMessage[]) =>
  a.length === b.length && a.every((m, i) => m === b[i]);

export function threadsReducer(state: ThreadsState, action: ThreadsAction): ThreadsState {
  const { threads, activeId } = state;
  const map = (f: (t: Thread) => Thread) => ({
    activeId,
    threads: threads.map((t) => (t.id === action.id ? f(t) : t)),
  });
  switch (action.type) {
    case "create":
      return { threads: [newThread(action.id), ...threads], activeId: action.id };
    case "select":
      return threads.some((t) => t.id === action.id) ? { threads, activeId: action.id } : state;
    case "rename":
      return map((t) => ({ ...t, title: cleanTitle(action.title) }));
    case "remove": {
      const index = threads.findIndex((t) => t.id === action.id);
      const rest = threads.filter((t) => t.id !== action.id);
      if (index < 0) return state;
      // Nunca fica sem conversa: apagar a última abre uma nova vazia.
      if (!rest.length) return initialThreads(action.fallbackId);
      if (activeId !== action.id) return { threads: rest, activeId };
      return { threads: rest, activeId: (rest[index] ?? rest[index - 1])?.id ?? "" };
    }
    case "messages":
      return map((t) => {
        if (sameMessages(t.messages, action.messages)) return t;
        const first = action.messages.find((m) => m.role === "user")?.content;
        const title = t.title === DEFAULT_TITLE && first ? cleanTitle(first) : t.title;
        return { ...t, title, messages: [...action.messages] };
      });
  }
}

const ROLES = new Set(["system", "user", "assistant", "tool"]);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isMessage = (m: unknown): m is ChatMessage =>
  isRecord(m) &&
  typeof m.id === "string" &&
  typeof m.content === "string" &&
  typeof m.timestamp === "number" &&
  ROLES.has(m.role as string);

/** `undefined` = `localStorage` (cujo acesso pode lançar com storage bloqueado); `null` = nenhum. */
const resolve = (store: Store | null | undefined) => (store === undefined ? localStorage : store);

/** Lê o que foi salvo; dado corrompido, ilegível ou vazio vira `null` (o app começa do zero). */
export function loadThreads(store?: Store | null): ThreadsState | null {
  try {
    const raw: unknown = JSON.parse(resolve(store)?.getItem(STORAGE_KEY) ?? "null");
    if (!isRecord(raw) || !Array.isArray(raw.threads)) return null;
    const threads: Thread[] = [];
    for (const t of raw.threads) {
      if (!isRecord(t) || typeof t.id !== "string" || !t.id || !Array.isArray(t.messages)) continue;
      if (threads.some((x) => x.id === t.id)) continue;
      const title = cleanTitle(typeof t.title === "string" ? t.title : "");
      threads.push({ id: t.id, title, messages: t.messages.filter(isMessage) });
    }
    if (!threads[0]) return null;
    const active = threads.find((t) => t.id === raw.activeId) ?? threads[0];
    return { threads, activeId: active.id };
  } catch {
    return null;
  }
}

/** Salva localmente; cota estourada ou storage bloqueado não derrubam o chat. */
export function saveThreads(store: Store | null | undefined, state: ThreadsState): boolean {
  try {
    resolve(store)?.setItem(STORAGE_KEY, JSON.stringify(state));
    return store !== null;
  } catch {
    return false;
  }
}
