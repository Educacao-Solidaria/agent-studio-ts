import { type KeyboardEvent, useEffect, useReducer, useRef, useState } from "react";
import { Icon } from "../components/icons.tsx";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { cn } from "../lib/cn.ts";
import { formatNumber } from "../lib/format.ts";
import { ChatPanel, type ChatPanelProps } from "./chat-panel.tsx";
import {
  initialThreads,
  loadThreads,
  saveThreads,
  type Thread,
  type ThreadsState,
  threadsReducer,
} from "./threads.ts";

type Store = Pick<Storage, "getItem" | "setItem">;

function browserStorage(): Store | undefined {
  try {
    return globalThis.localStorage; // acesso pode lançar com storage bloqueado
  } catch {
    return undefined;
  }
}

const randomId = () => `thread-${crypto.randomUUID()}`;

export type ThreadOptions = {
  /** Onde salvar as conversas (padrão: `localStorage`; `null` desliga a persistência). */
  storage?: Store | null;
  /** Gerador de ids (determinístico em testes e stories). */
  createId?: () => string;
  /** Relógio injetável. */
  now?: () => number;
};

/** Estado das conversas com persistência local a cada mudança. */
export function useThreads({ storage, createId = randomId, now = Date.now }: ThreadOptions = {}) {
  const store = storage === null ? undefined : (storage ?? browserStorage());
  const [state, dispatch] = useReducer(
    threadsReducer,
    undefined,
    (): ThreadsState => loadThreads(store) ?? initialThreads(createId(), now()),
  );
  useEffect(() => {
    saveThreads(store, state);
  }, [store, state]);
  return {
    state,
    active: state.threads.find((t) => t.id === state.activeId) as Thread,
    create: () => dispatch({ type: "create", id: createId(), now: now() }),
    select: (id: string) => dispatch({ type: "select", id }),
    rename: (id: string, title: string) => dispatch({ type: "rename", id, title }),
    remove: (id: string) => dispatch({ type: "remove", id, fallbackId: createId(), now: now() }),
    setMessages: (id: string, messages: Thread["messages"]) =>
      dispatch({ type: "messages", id, messages, now: now() }),
  };
}

type Threads = ReturnType<typeof useThreads>;

function ThreadItem({
  thread,
  active,
  threads,
}: {
  thread: Thread;
  active: boolean;
  threads: Threads;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(thread.title);
  const done = useRef(false); // Enter/Esc já decidiram: o blur da desmontagem não salva de novo
  const count = thread.messages.length;
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    if (save) threads.rename(thread.id, draft);
    setEditing(false);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") finish(false);
  };
  return (
    <li className={cn("group flex items-center gap-1 rounded-md", active && "bg-muted")}>
      {editing ? (
        <Input
          // biome-ignore lint/a11y/noAutofocus: o campo nasce do clique em "Renomear"
          autoFocus
          aria-label="Novo nome da conversa"
          value={draft}
          maxLength={80}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          onBlur={() => finish(true)}
          className="h-8 flex-1 text-sm"
        />
      ) : (
        <button
          type="button"
          data-thread-id={thread.id}
          aria-current={active ? "page" : undefined}
          onClick={() => threads.select(thread.id)}
          className="grid min-w-0 flex-1 rounded-md px-2.5 py-1.5 text-left focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span className={cn("truncate text-sm", active && "font-semibold")}>{thread.title}</span>
          <span className="text-muted-foreground text-xs">
            {count ? `${formatNumber(count)} ${count === 1 ? "mensagem" : "mensagens"}` : "Vazia"}
          </span>
        </button>
      )}
      {!editing && (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="px-2"
            aria-label={`Renomear conversa ${thread.title}`}
            onClick={() => {
              setDraft(thread.title);
              done.current = false;
              setEditing(true);
            }}
          >
            <Icon name="rename" size={14} />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="px-2 hover:text-danger"
            aria-label={`Excluir conversa ${thread.title}`}
            onClick={() => threads.remove(thread.id)}
          >
            <Icon name="delete" size={14} />
          </Button>
        </>
      )}
    </li>
  );
}

/** Barra lateral de conversas: criar, renomear, excluir e alternar (setas ↑/↓, Home/End). */
export function ThreadSidebar({ threads, className }: { threads: Threads; className?: string }) {
  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    const items = [
      ...e.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-thread-id]"),
    ];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[
      e.key as "ArrowDown"
    ];
    if (next === undefined) return;
    e.preventDefault();
    items[Math.max(0, Math.min(items.length - 1, next))]?.focus();
  };
  return (
    <nav
      aria-label="Conversas"
      className={cn("flex min-h-0 flex-col gap-2 rounded-lg border bg-surface p-2", className)}
    >
      <Button variant="secondary" size="sm" onClick={threads.create}>
        <Icon name="add" size={14} />
        Nova conversa
      </Button>
      <ul className="grid min-h-0 gap-1 overflow-y-auto" onKeyDown={onKeyDown}>
        {threads.state.threads.map((t) => (
          <ThreadItem
            key={t.id}
            thread={t}
            active={t.id === threads.state.activeId}
            threads={threads}
          />
        ))}
      </ul>
    </nav>
  );
}

export type ThreadManagerProps = ThreadOptions & {
  chat?: Omit<ChatPanelProps, "initialMessages" | "onMessagesChange" | "className">;
  className?: string;
};

/**
 * Várias conversas simultâneas: cada uma tem o próprio ChatPanel, montado na 1ª visita e só
 * escondido ao trocar — um stream em andamento continua na conversa dele e nunca escreve na outra.
 * Excluir a conversa desmonta o painel, o que aborta o stream dela.
 */
export function ThreadManager({ chat, className, ...options }: ThreadManagerProps) {
  const threads = useThreads(options);
  const { activeId } = threads.state;
  const [visited, setVisited] = useState(() => new Set([activeId]));
  const setMessages = useRef(threads.setMessages);
  setMessages.current = threads.setMessages;
  if (!visited.has(activeId)) setVisited(new Set(visited).add(activeId));
  return (
    <div className={cn("grid min-h-0 grid-cols-[15rem_1fr] gap-3", className)}>
      <ThreadSidebar threads={threads} />
      <div className="min-h-0">
        {threads.state.threads
          .filter((t) => visited.has(t.id))
          .map((t) => (
            <div key={t.id} hidden={t.id !== activeId} className="h-full">
              <ChatPanel
                {...chat}
                initialMessages={t.messages}
                onMessagesChange={(m) => setMessages.current(t.id, [...m])}
              />
            </div>
          ))}
      </div>
    </div>
  );
}
