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
  const data: Record<string, string> = saved ? { [STORAGE_KEY]: saved } : {};
  const storage = {
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  };
  let n = 0;
  const view = renderWithProviders(
    <ThreadManager
      storage={storage}
      createId={() => `t${++n}`}
      now={() => 1_000}
      chat={{ endpoint: URL }}
    />,
  );
  const items = () =>
    within(screen.getByRole("navigation", { name: "Conversas" })).getAllByRole("listitem");
  return { ...view, data, items };
}

describe("ThreadManager", () => {
  it("cria, alterna, renomeia (Enter salva, Esc cancela) e exclui conversas, persistindo", async () => {
    const { user, data, items } = setup();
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
    expect(JSON.parse(data[STORAGE_KEY] ?? "{}").threads[0].title).toBe("Teste FIES");

    await user.click(screen.getByRole("button", { name: "Excluir conversa Teste FIES" }));
    expect(items()).toHaveLength(1);
    expect(JSON.parse(data[STORAGE_KEY] ?? "{}").threads).toHaveLength(1);
  });

  it("navega entre conversas com as setas, Home e End", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Nova conversa" }));
    await user.click(screen.getByRole("button", { name: "Nova conversa" }));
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
    const saved = {
      activeId: "a",
      threads: [
        { id: "a", title: "A", createdAt: 1, updatedAt: 1, messages: [] },
        {
          id: "b",
          title: "B",
          createdAt: 1,
          updatedAt: 1,
          messages: [{ id: "m1", role: "user", content: "Pergunta antiga", timestamp: 1 }],
        },
      ],
    };
    let push: (s: string) => void = () => {};
    let close = () => {};
    server.use(
      http.post(URL, () => {
        const body = new ReadableStream<Uint8Array>({
          start(c) {
            push = (s) => c.enqueue(new TextEncoder().encode(s));
            close = () => c.close();
          },
        });
        return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
      }),
    );
    const { user, data } = setup(JSON.stringify(saved));
    await user.type(screen.getByLabelText("Mensagem para o agente"), "Oi{Enter}");
    await screen.findByRole("button", { name: "Parar" });

    await user.click(screen.getByRole("button", { name: /^B/ }));
    expect(screen.getByText("Pergunta antiga")).toBeDefined();
    push(
      'id: 1\nevent: chunk\ndata: {"id":"c","model":"m","delta_content":"Resposta de A","is_last":false}\n\n',
    );
    close();
    await waitFor(() =>
      expect(JSON.parse(data[STORAGE_KEY] ?? "{}").threads[0].messages).toHaveLength(2),
    );
    const stored = JSON.parse(data[STORAGE_KEY] ?? "{}");
    expect(stored.threads[0].messages[1].content).toBe("Resposta de A");
    expect(stored.threads[1].messages).toHaveLength(1);
    expect(screen.queryByText("Resposta de A")).toBeNull(); // painel de A escondido

    await user.click(screen.getByRole("button", { name: /^Oi/ }));
    expect(screen.getByText("Resposta de A")).toBeDefined();
  });
});
