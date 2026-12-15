import { act, renderHook, screen, within } from "@testing-library/react";
import { http } from "msw";
import { describe, expect, it } from "vitest";
import type { SSEEvent } from "../../../../src/types/sse.ts";
import { server } from "../mocks/node.ts";
import { setMediaQuery } from "../test/browser-mocks.ts";
import { renderWithProviders } from "../test/render.tsx";
import { ChatPanel } from "./chat-panel.tsx";
import { RawEventLog, useRawEvents } from "./raw-events.tsx";

const URL = "http://gateway.test/v1/chat/completions";
const chunk = (text: string, id?: string): SSEEvent => ({
  event: "chunk",
  id,
  data: { id: "c1", model: "m", delta_content: text, is_last: false },
});
const done: SSEEvent = {
  event: "done",
  id: "9",
  data: { finish_reason: "stop", total_tokens: 3, duration_ms: 40 },
};

describe("useRawEvents", () => {
  it("numera na ordem de chegada, mede o tempo desde o 1º, descarta os antigos acima do limite e limpa", () => {
    let t = 1_000;
    const { result } = renderHook(() => useRawEvents(2, () => t));
    act(() => result.current.record(chunk("a")));
    t = 1_012.4;
    act(() => result.current.record(chunk("b")));
    t = 1_050;
    act(() => result.current.record(done));
    expect(result.current.events.map((e) => [e.seq, e.atMs, e.event.event])).toEqual([
      [2, 12, "chunk"],
      [3, 50, "done"],
    ]);
    act(() => result.current.clear());
    expect(result.current.events).toEqual([]);
    t = 5_000;
    act(() => result.current.record(done));
    expect(result.current.events[0]).toMatchObject({ seq: 1, atMs: 0 });
  });
});

describe("RawEventLog", () => {
  it("mostra estado vazio e, com eventos, tipo, id, tempo e o JSON com chaves mascaradas", () => {
    const { rerender } = renderWithProviders(<RawEventLog events={[]} />);
    expect(screen.getByText(/Nenhum evento recebido ainda/)).toBeDefined();
    const leaked = chunk("chave sk-or-v1-0123456789abcdefghijkl", "7");
    rerender(
      <RawEventLog
        events={[
          { seq: 1, atMs: 0, event: leaked },
          { seq: 2, atMs: 40, event: done },
        ]}
      />,
    );
    const [first, second] = within(
      screen.getByRole("list", { name: "Eventos brutos do stream" }),
    ).getAllByRole("listitem");
    expect(first?.textContent).toContain("#1chunkid: 7+0 ms");
    expect(first?.textContent).toContain('"delta_content": "chave [chave removida]"');
    expect(first?.textContent).not.toContain("sk-or-v1");
    expect(second?.textContent).toContain('"finish_reason": "stop"');
  });
});

describe("ChatPanel em modo JSON bruto", () => {
  it("alterna pelo teclado entre a conversa e os eventos SSE do stream, e Limpar zera os dois", async () => {
    setMediaQuery("(prefers-reduced-motion: reduce)", true);
    const sse = [
      'id: 1\nevent: chunk\ndata: {"id":"c1","model":"m","delta_content":"Olá!","is_last":false}\n\n',
      'id: 2\nevent: done\ndata: {"finish_reason":"stop","total_tokens":3,"duration_ms":40}\n\n',
    ].join("");
    const headers = { "Content-Type": "text/event-stream" };
    server.use(http.post(URL, () => new Response(sse, { headers })));
    const { user } = renderWithProviders(<ChatPanel endpoint={URL} />);
    await user.type(screen.getByLabelText("Mensagem para o agente"), "Oi{Enter}");
    await screen.findByText("Olá!");

    const toggle = screen.getByRole("button", { name: /JSON bruto/ });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    toggle.focus();
    await user.keyboard(" ");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    const items = within(
      screen.getByRole("list", { name: "Eventos brutos do stream" }),
    ).getAllByRole("listitem");
    expect(items.map((li) => li.textContent?.match(/^#\d+(chunk|done)/)?.[1])).toEqual([
      "chunk",
      "done",
    ]);
    expect(screen.queryByText("Olá!")).toBeNull();

    await user.keyboard("{Enter}");
    expect(screen.getByText("Olá!")).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Limpar" }));
    await user.click(toggle);
    expect(screen.getByText(/Nenhum evento recebido ainda/)).toBeDefined();
  });
});
