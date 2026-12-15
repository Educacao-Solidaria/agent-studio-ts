import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../../../../src/types/domain.ts";
import {
  DEFAULT_TITLE,
  initialThreads,
  loadThreads,
  newThread,
  threadsReducer as r,
  STORAGE_KEY,
  saveThreads,
} from "./threads.ts";

type Role = ChatMessage["role"];
const msg = (id: string, role: Role, content: string) => ({ id, role, content, timestamp: 1 });

const memory = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: data.set.bind(data) };
};

describe("threadsReducer", () => {
  it("cria no topo e ativa; seleciona só id existente; renomeia com título limpo", () => {
    const s = r(initialThreads("a"), { type: "create", id: "b" });
    expect(s.threads.map((t) => t.id)).toEqual(["b", "a"]);
    expect(s.activeId).toBe("b");
    expect(r(s, { type: "select", id: "a" }).activeId).toBe("a");
    expect(r(s, { type: "select", id: "zzz" })).toBe(s);
    const renamed = r(s, { type: "rename", id: "a", title: "  Teste\n do  FIES " });
    expect(renamed.threads[1]?.title).toBe("Teste do FIES");
    const blank = r(renamed, { type: "rename", id: "a", title: "  " });
    expect(blank.threads[1]?.title).toBe(DEFAULT_TITLE);
  });

  it("excluir a ativa ativa a vizinha; excluir a última abre uma nova vazia", () => {
    let s = r(initialThreads("a"), { type: "create", id: "b" });
    s = r(r(s, { type: "create", id: "c" }), { type: "select", id: "b" }); // [c, b, a], ativa b
    s = r(s, { type: "remove", id: "b", fallbackId: "x" });
    expect(s.activeId).toBe("a");
    expect(s.threads.map((t) => t.id)).toEqual(["c", "a"]);
    s = r(s, { type: "remove", id: "c", fallbackId: "x" });
    expect(s.activeId).toBe("a");
    expect(r(s, { type: "remove", id: "zzz", fallbackId: "x" })).toBe(s);
    expect(r(s, { type: "remove", id: "a", fallbackId: "x" })).toEqual(initialThreads("x"));
  });

  it("mensagens vão só para a conversa delas e dão título pela 1ª pergunta", () => {
    let s = r(initialThreads("a"), { type: "create", id: "b" });
    const history = [msg("1", "user", "Como funciona o ProUni?"), msg("2", "assistant", "Assim.")];
    s = r(s, { type: "messages", id: "a", messages: history });
    const [b, a] = s.threads;
    expect(a).toEqual({ id: "a", title: "Como funciona o ProUni?", messages: history });
    expect(b?.messages).toEqual([]);
    // Mesmo histórico (mesmas referências) não altera nada; título renomeado não é sobrescrito.
    expect(r(s, { type: "messages", id: "a", messages: [...history] })).toEqual(s);
    s = r(s, { type: "rename", id: "b", title: "Meu teste" });
    s = r(s, { type: "messages", id: "b", messages: history });
    expect(s.threads[0]?.title).toBe("Meu teste");
  });
});

describe("persistência", () => {
  it("descarta dado corrompido, mensagens inválidas e ids repetidos; salva e recarrega", () => {
    expect(loadThreads(memory({ [STORAGE_KEY]: "{oops" }))).toBeNull();
    expect(loadThreads(memory({ [STORAGE_KEY]: '{"threads":[]}' }))).toBeNull();
    expect(loadThreads(null)).toBeNull();
    const oi = msg("1", "user", "oi");
    const bad = [{ id: "a", title: 42, messages: [oi, { id: 1 }, null] }, null, { id: "" }];
    const raw = { activeId: "?", threads: [...bad, { id: "a", title: "dup", messages: [] }] };
    const store = memory({ [STORAGE_KEY]: JSON.stringify(raw) });
    expect(loadThreads(store)).toEqual({
      activeId: "a",
      threads: [{ ...newThread("a"), messages: [oi] }],
    });
    const clean = r(initialThreads("a"), { type: "messages", id: "a", messages: [oi] });
    expect(saveThreads(store, clean)).toBe(true);
    expect(loadThreads(store)).toEqual(clean);
  });

  it("cota estourada não lança; sem storage nada salva; padrão é o localStorage", () => {
    const full = memory();
    full.setItem = () => JSON.parse("cota estourada");
    expect(saveThreads(full, initialThreads("a"))).toBe(false);
    expect(saveThreads(null, initialThreads("a"))).toBe(false);
    expect(saveThreads(undefined, initialThreads("a"))).toBe(true);
    expect(loadThreads()).toEqual(initialThreads("a"));
    localStorage.clear();
  });
});
