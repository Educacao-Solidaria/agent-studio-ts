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
  type Store,
  saveThreads,
  type Thread,
  threadsReducer,
} from "./threads.ts";

export type ThreadOptions = {
  /** Onde salvar as conversas (padrão: `localStorage`; `null` desliga a persistência). */
  storage?: Store | null;
  /** Gerador de ids (determinístico em testes e stories). */
  createId?: () => string;
};

/** Estado das conversas com persistência local a cada mudança. */
export function useThreads({
  storage,
  createId = () => `thread-${crypto.randomUUID()}`,
}: ThreadOptions = {}) {
  const [state, dispatch] = useReducer(
    threadsReducer,
    undefined,
    () => loadThreads(storage) ?? initialThreads(createId()),
  );
  useEffect(() => void saveThreads(storage, state), [storage, state]);
  return {
    state,
    create: () => dispatch({ type: "create", id: createId() }),
    select: (id: string) => dispatch({ type: "select", id }),
    rename: (id: string, title: string) => dispatch({ type: "rename", id, title }),
    remove: (id: string) => dispatch({ type: "remove", id, fallbackId: createId() }),
    setMessages: (id: string, messages: Thread["messages"]) =>
      dispatch({ type: "messages", id, messages }),
  };
}

type Threads = ReturnType<typeof useThreads>;

function ThreadItem({ thread, threads }: { thread: Thread; threads: Threads }) {
  const [draft, setDraft] = useState<string | null>(null); // null = não está renomeando
  const open = useRef(false); // Enter/Esc já decidiram: o blur da desmontagem não salva de novo
  const active = thread.id === threads.state.activeId;
  const count = thread.messages.length;
  const finish = (save: boolean) => {
    if (save && open.current && draft !== null) threads.rename(thread.id, draft);
    open.current = false;
    setDraft(null);
  };
  const edit = () => {
    open.current = true;
    setDraft(thread.title);
  };
  const actions = [
    ["rename", "Renomear", edit],
    ["delete", "Excluir", () => threads.remove(thread.id)],
  ] as const;
  return (
    <li className={cn("flex items-center gap-1 rounded-md", active && "bg-muted")}>
      {draft !== null ? (
        <Input
          autoFocus
          aria-label="Novo nome da conversa"
          value={draft}
          maxLength={80}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && finish(e.key === "Enter")}
          onBlur={() => finish(true)}
          className="h-8 flex-1 text-sm"
        />
      ) : (
        <>
          <button
            type="button"
            data-thread-id={thread.id}
            aria-current={active ? "page" : undefined}
            onClick={() => threads.select(thread.id)}
            className="grid min-w-0 flex-1 rounded-md px-2.5 py-1.5 text-left focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span className={cn("truncate text-sm", active && "font-semibold")}>
              {thread.title}
            </span>
            <span className="text-muted-foreground text-xs">
              {count ? `${formatNumber(count)} mensage${count === 1 ? "m" : "ns"}` : "Vazia"}
            </span>
          </button>
          {actions.map(([icon, verb, onClick]) => (
            <Button
              key={icon}
              variant="ghost"
              size="sm"
              className={cn("px-2", icon === "delete" && "hover:text-danger")}
              aria-label={`${verb} conversa ${thread.title}`}
              onClick={onClick}
            >
              <Icon name={icon} size={14} />
            </Button>
          ))}
        </>
      )}
    </li>
  );
}

/** Setas ↑/↓, Home e End movem o foco entre as conversas. */
function moveFocus(e: KeyboardEvent<HTMLUListElement>) {
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>("button[data-thread-id]")];
  const at = items.indexOf(document.activeElement as HTMLElement);
  const last = items.length - 1;
  const keys: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: last };
  if (at < 0 || !(e.key in keys)) return;
  e.preventDefault();
  items[Math.max(0, Math.min(last, keys[e.key] ?? 0))]?.focus();
}

export type ThreadManagerProps = ThreadOptions & {
  chat?: Omit<ChatPanelProps, "initialMessages" | "onMessagesChange" | "className">;
  className?: string;
};

/**
 * Várias conversas simultâneas: barra lateral para criar, renomear, excluir e alternar; cada
 * conversa tem o próprio ChatPanel, montado na 1ª visita e só escondido ao trocar — um stream em
 * andamento continua na conversa dele e nunca escreve na outra. Excluir desmonta o painel, o que
 * aborta o stream dela.
 */
export function ThreadManager({ chat, className, ...options }: ThreadManagerProps) {
  const threads = useThreads(options);
  const { activeId } = threads.state;
  const [visited, setVisited] = useState(() => new Set([activeId]));
  if (!visited.has(activeId)) setVisited(new Set(visited).add(activeId));
  return (
    <div className={cn("grid min-h-0 grid-cols-[15rem_1fr] gap-3", className)}>
      <nav
        aria-label="Conversas"
        className="flex min-h-0 flex-col gap-2 rounded-lg border bg-surface p-2"
      >
        <Button variant="secondary" size="sm" onClick={threads.create}>
          <Icon name="add" size={14} />
          Nova conversa
        </Button>
        <ul className="grid min-h-0 gap-1 overflow-y-auto" onKeyDown={moveFocus}>
          {threads.state.threads.map((t) => (
            <ThreadItem key={t.id} thread={t} threads={threads} />
          ))}
        </ul>
      </nav>
      <div className="min-h-0">
        {threads.state.threads
          .filter((t) => visited.has(t.id))
          .map((t) => (
            <div key={t.id} hidden={t.id !== activeId} className="h-full">
              <ChatPanel
                {...chat}
                initialMessages={t.messages}
                onMessagesChange={(m) => threads.setMessages(t.id, [...m])}
              />
            </div>
          ))}
      </div>
    </div>
  );
}
