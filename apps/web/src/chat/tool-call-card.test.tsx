import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "../../../../src/types/domain.ts";
import { renderWithProviders } from "../test/render.tsx";
import {
  formatToolPayload,
  indexToolResults,
  sanitizeToolText,
  ToolCallCard,
  ToolCallCards,
} from "./tool-call-card.tsx";

describe("ToolCallCard", () => {
  it("inicia recolhido e expande sob demanda exibindo parâmetros formatados e retorno", async () => {
    const { user } = renderWithProviders(
      <ToolCallCard
        id="tc-1"
        name="rag_search"
        status="success"
        durationMs={142}
        arguments='{"query":"fies","top_k":5}'
        result={{ total_found: 1, hits: ["doc-1"] }}
      />,
    );

    const toggle = screen.getByRole("button", { name: /rag_search/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("Concluída")).toBeDefined();
    expect(screen.getByText("142 ms")).toBeDefined();
    expect(screen.queryByText("Parâmetros enviados")).toBeNull();

    await user.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(/"query": "fies"/)).toBeDefined();
    expect(screen.getByText(/"doc-1"/)).toBeDefined();

    await user.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Parâmetros enviados")).toBeNull();
  });

  it("suporta modo controlado, JSON parcial em streaming e estado em execução", async () => {
    const onExpandedChange = vi.fn();
    const { user } = renderWithProviders(
      <ToolCallCard
        name="dispatch_llm"
        status="running"
        arguments='{"model":"gpt-4o'
        expanded={true}
        onExpandedChange={onExpandedChange}
      />,
    );

    expect(screen.getByText("Executando")).toBeDefined();
    expect(screen.getByText('{"model":"gpt-4o')).toBeDefined();
    expect(screen.getByText(/Aguardando retorno da ferramenta/)).toBeDefined();
    await user.click(screen.getByRole("button", { name: /dispatch_llm/ }));
    expect(onExpandedChange).toHaveBeenCalledWith(false);
  });

  it("redige chaves de API e tokens em parâmetros, resultados e erros com contraste AA", () => {
    renderWithProviders(
      <ToolCallCard
        name="dispatch_llm"
        status="error"
        defaultExpanded
        arguments={{
          model: "gpt-4o-mini",
          api_key: "sk-or-v1-secret12345678901234567890",
          token: "tok-raw-value",
          prompt_tokens: 12,
        }}
        error="Falha https://gw.test/v1?api_key=abc123 Bearer secretToken1234567890abcd"
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert.className).toContain("border-danger");
    expect(alert.className).toContain("bg-surface");
    expect(alert.className).toContain("text-danger");
    expect(alert.textContent).not.toContain("abc123");
    expect(alert.textContent).not.toContain("secretToken1234567890abcd");
    expect(within(alert).getByText(/\[chave removida\]/)).toBeDefined();

    const argsPre = screen.getByText(/"model": "gpt-4o-mini"/);
    expect(argsPre.textContent).not.toContain("sk-or-v1-secret12345678901234567890");
    expect(argsPre.textContent).not.toContain("tok-raw-value");
    expect(argsPre.textContent).toContain('"prompt_tokens": 12');
  });

  it("acopla retornos role=tool e detecta erros em JSON no ToolCallCards", () => {
    const messages: ChatMessage[] = [
      {
        id: "a1",
        role: "assistant",
        content: "",
        timestamp: 1,
        toolCalls: [
          { id: "c1", type: "function", function: { name: "ok_tool", arguments: "{}" } },
          { id: "c2", type: "function", function: { name: "fail_tool", arguments: "{}" } },
        ],
      },
      { id: "t1", role: "tool", toolCallId: "c1", content: '{"ok":true}', timestamp: 2 },
      {
        id: "t2",
        role: "tool",
        toolCallId: "c2",
        content: '{"error":{"message":"timeout"}}',
        timestamp: 3,
      },
    ];
    const results = indexToolResults(messages);
    renderWithProviders(
      <ToolCallCards toolCalls={messages[0]?.toolCalls ?? []} results={results} />,
    );

    expect(screen.getByText("Concluída")).toBeDefined();
    expect(screen.getByText("Erro")).toBeDefined();
    expect(formatToolPayload("")).toBe("");
    expect(sanitizeToolText("Authorization: Bearer supersecret12345678")).toBe(
      "Authorization: [chave removida]",
    );
  });
});
