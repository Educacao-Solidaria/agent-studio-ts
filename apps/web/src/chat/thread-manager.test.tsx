import { screen, waitFor, within } from "@testing-library/react";
import { http } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../mocks/node.ts";
import { setMediaQuery } from "../test/browser-mocks.ts";
import { renderWithProviders } from "../test/render.tsx";
import { ThreadManager } from "./thread-manager.tsx";
import { STORAGE_KEY } from "./threads.ts";

const URL = "http://gateway.test/v1/chat/completions";

function setup(saved?: string) {
  const data = new Map(saved ? [[STORAGE_KEY, saved]] : []);
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: data.set.bind(data) };
  const stored = () => JSON.parse(data.get(STORAGE_KEY) ?? "{}");
  let n = 0;
  const view = renderWithProviders(
    <ThreadManager storage={storage} createId={() => `t${++n}`} chat={{ endpoint: URL }} />,
  );
  const items = () =>
    within(screen.getByRole("navigation", { name: "Conversas" })).getAllByRole("listitem");
  return { ...view, stored, items };
}

describe("ThreadManager", () => {
  it("cria, alterna, renomeia (Enter salva, Esc cancela) e exclui conversas, persistindo", async () => {
    const { user, stored, items } = setup();
    expect(items()).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Nova conversa" }));
    expect(items()).toHaveLength(2);
    expect(screen.getAllByRole("button", { current: "page" })).toHaveLength(1);

    await user.click(
      screen.getAllByRole("button", { name: /Renomear conversa/ })[0] as HTMLElement,
    );
    const field = screen.getByLabelText("Novo nome da conversa");
    await user.clear(field);
    await user.type(field, "Teste FIES{Enter}");
    expect(screen.getByText("Teste FIES")).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Renomear conversa Teste FIES" }));
    await user.type(screen.getByLabelText("Novo nome da conversa"), " xyz{Escape}");
    expect(screen.getByText("Teste FIES")).toBeDefined();
    expect(stored().threads[0].title).toBe("Teste FIES");

    await user.click(screen.getByRole("button", { name: "Excluir conversa Teste FIES" }));
    expect(items()).toHaveLength(1);
    expect(stored().threads).toHaveLength(1);
  });

  it("navega entre conversas com as setas, Home e End", async () => {
    const { user } = setup();
    for (const _ of [1, 2]) await user.click(screen.getByRole("button", { name: "Nova conversa" }));
    const buttons = screen.getAllByRole("button", { name: /Vazia/ });
    buttons[0]?.focus();
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(buttons[1]);
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(buttons[2]);
    await user.keyboard("{ArrowDown}{Home}");
    expect(document.activeElement).toBe(buttons[0]);
  });

  it("restaura o salvo e isola o stream em andamento na conversa dele", async () => {
    setMediaQuery("(prefers-reduced-motion: reduce)", true);
    const old = [{ id: "m1", role: "user", content: "Pergunta antiga", timestamp: 1 }];
    const threads = [
      { id: "a", title: "A", messages: [] },
      { id: "b", title: "B", messages: old },
    ];
    const { readable, writable } = new TransformStream<Uint8Array>();
    const stream = writable.getWriter();
    const sse = { headers: { "Content-Type": "text/event-stream" } };
    server.use(http.post(URL, () => new Response(readable, sse)));
    const { user, stored } = setup(JSON.stringify({ activeId: "a", threads }));
    await user.type(screen.getByLabelText("Mensagem para o agente"), "Oi{Enter}");
    await screen.findByRole("button", { name: "Parar" });

    await user.click(screen.getByRole("button", { name: /^B/ }));
    expect(screen.getByText("Pergunta antiga")).toBeDefined();
    void stream.write(
      new TextEncoder().encode(
        'id: 1\nevent: chunk\ndata: {"id":"c","model":"m","delta_content":"Resposta de A","is_last":false}\n\n',
      ),
    );
    void stream.close();
    await waitFor(() => expect(stored().threads[0].messages[1]?.content).toBe("Resposta de A"));
    expect(stored().threads[1].messages).toHaveLength(1);
    const reply = screen.getByText("Resposta de A");
    expect(reply.closest("[hidden]")).not.toBeNull(); // painel de A escondido
    await user.click(screen.getByRole("button", { name: /^A/ }));
    expect(reply.closest("[hidden]")).toBeNull();
  });
});
