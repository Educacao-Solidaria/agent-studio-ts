import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../../../../src/types/domain.ts";
import {
  DEFAULT_TITLE,
  initialThreads,
  loadThreads,
  STORAGE_KEY,
  saveThreads,
  threadsReducer,
} from "./threads.ts";

const msg = (id: string, role: ChatMessage["role"], content: string): ChatMessage => ({
  id,
  role,
  content,
  timestamp: 1,
});

const memory = (initial: Record<string, string> = {}) => {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  };
};

describe("threadsReducer", () => {
  it("cria no topo e ativa; seleciona só id existente", () => {
    let s = initialThreads("a", 1);
    s = threadsReducer(s, { type: "create", id: "b", now: 2 });
    expect(s.threads.map((t) => t.id)).toEqual(["b", "a"]);
    expect(s.activeId).toBe("b");
    expect(threadsReducer(s, { type: "select", id: "a" }).activeId).toBe("a");
    expect(threadsReducer(s, { type: "select", id: "zzz" })).toBe(s);
  });

  it("renomeia com título limpo numa linha; vazio volta ao padrão", () => {
    const s = initialThreads("a", 1);
    const renamed = threadsReducer(s, { type: "rename", id: "a", title: "  Teste\n do  FIES " });
    expect(renamed.threads[0]?.title).toBe("Teste do FIES");
    expect(
      threadsReducer(renamed, { type: "rename", id: "a", title: "  " }).threads[0]?.title,
    ).toBe(DEFAULT_TITLE);
  });

  it("excluir a ativa ativa a vizinha; excluir a última abre uma nova vazia", () => {
    let s = initialThreads("a", 1);
    s = threadsReducer(s, { type: "create", id: "b", now: 2 });
    s = threadsReducer(s, { type: "create", id: "c", now: 3 }); // [c, b, a], ativa c
    s = threadsReducer(s, { type: "select", id: "b" });
    s = threadsReducer(s, { type: "remove", id: "b", fallbackId: "x", now: 4 });
    expect(s).toMatchObject({ activeId: "a" });
    expect(s.threads.map((t) => t.id)).toEqual(["c", "a"]);
    s = threadsReducer(s, { type: "remove", id: "c", fallbackId: "x", now: 4 });
    expect(s.activeId).toBe("a");
    s = threadsReducer(s, { type: "remove", id: "a", fallbackId: "x", now: 5 });
    expect(s).toEqual(initialThreads("x", 5));
  });

  it("mensagens vão só para a conversa delas e dão título pela 1ª pergunta", () => {
    let s = threadsReducer(initialThreads("a", 1), { type: "create", id: "b", now: 1 });
    const history = [msg("1", "user", "Como funciona o ProUni?"), msg("2", "assistant", "Assim.")];
    s = threadsReducer(s, { type: "messages", id: "a", messages: history, now: 9 });
    const [b, a] = s.threads;
    expect(a).toMatchObject({ title: "Como funciona o ProUni?", updatedAt: 9 });
    expect(a?.messages).toEqual(history);
    expect(b?.messages).toEqual([]);
    // Mesmo histórico (mesmas referências) não altera nada; título renomeado não é sobrescrito.
    expect(
      threadsReducer(s, { type: "messages", id: "a", messages: [...history], now: 10 }),
    ).toEqual(s);
    s = threadsReducer(s, { type: "rename", id: "b", title: "Meu teste" });
    s = threadsReducer(s, { type: "messages", id: "b", messages: history, now: 11 });
    expect(s.threads[0]?.title).toBe("Meu teste");
  });
});

describe("persistência", () => {
  it("salva e recarrega o mesmo estado", () => {
    const store = memory();
    const s = threadsReducer(initialThreads("a", 1), {
      type: "messages",
      id: "a",
      messages: [msg("1", "user", "oi")],
      now: 2,
    });
    expect(saveThreads(store, s)).toBe(true);
    expect(loadThreads(store)).toEqual(s);
  });

  it("descarta dado corrompido, mensagens inválidas e ids repetidos; activeId inválido vai à 1ª", () => {
    expect(loadThreads(memory({ [STORAGE_KEY]: "{oops" }))).toBeNull();
    expect(loadThreads(memory({ [STORAGE_KEY]: '{"threads":[]}' }))).toBeNull();
    expect(loadThreads(undefined)).toBeNull();
    const raw = {
      activeId: "nope",
      threads: [
        { id: "a", title: 42, messages: [msg("1", "user", "oi"), { id: 1 }, null] },
        { id: "a", title: "dup", messages: [] },
        { id: "", messages: [] },
      ],
    };
    const loaded = loadThreads(memory({ [STORAGE_KEY]: JSON.stringify(raw) }));
    expect(loaded?.activeId).toBe("a");
    expect(loaded?.threads).toHaveLength(1);
    expect(loaded?.threads[0]).toMatchObject({ title: DEFAULT_TITLE, createdAt: 0 });
    expect(loaded?.threads[0]?.messages).toHaveLength(1);
  });

  it("cota estourada não lança", () => {
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("cheio", "QuotaExceededError");
      },
    };
    expect(saveThreads(full, initialThreads("a", 1))).toBe(false);
    expect(saveThreads(undefined, initialThreads("a", 1))).toBe(false);
  });
});
