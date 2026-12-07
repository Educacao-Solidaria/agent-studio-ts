import { screen, within } from "@testing-library/react";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { NodeStateMachine } from "../../../../../src/state/stateMachine.ts";
import { renderFlowInstance } from "../../test/flow.tsx";
import type { StudioNode } from "../domain.ts";
import { nodeTypes } from "../node-types.ts";
import { StudioCanvas } from "../studio-canvas.tsx";
import { GatewayNode, summarizeGatewayConfig } from "./gateway.tsx";

const inner = (component: unknown) => (component as { type?: unknown }).type;
const gw = (data: Record<string, unknown>, id = "gw"): StudioNode => ({
  id,
  type: "gateway",
  position: { x: 0, y: 0 },
  state: "idle",
  data,
});

describe("summarizeGatewayConfig", () => {
  it("aplica padrões seguros quando a configuração está vazia", () => {
    expect(summarizeGatewayConfig({})).toEqual({
      model: null,
      temperature: 0.7,
      maxTokens: null,
      stream: true,
      fallbackCount: 0,
      hasApiKey: false,
      apiKeyLabel: "Chave padrão",
      apiKeyTitle: undefined,
    });
  });

  it("resume modelo, temperatura, max_tokens, streaming, fallbacks e referência de chave", () => {
    expect(
      summarizeGatewayConfig({
        model: "  anthropic/claude-3.5-sonnet  ",
        temperature: 0.25,
        maxTokens: 2048.9,
        stream: false,
        fallbackModels: ["openai/gpt-4o-mini", " ", "meta-llama/llama-3.3-70b-instruct"],
        apiKeyRef: "cofre/openrouter",
      }),
    ).toEqual({
      model: "anthropic/claude-3.5-sonnet",
      temperature: 0.25,
      maxTokens: 2048,
      stream: false,
      fallbackCount: 2,
      hasApiKey: true,
      apiKeyLabel: "Chave: cofre/openrouter",
      apiKeyTitle: "cofre/openrouter",
    });
  });

  it("mascara segredos colados acidentalmente em apiKeyRef", () => {
    for (const apiKeyRef of [
      `sk-or-v1-${"abcd1234".repeat(4)}`,
      "sk-curta",
      "Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig",
    ]) {
      expect(summarizeGatewayConfig({ apiKeyRef })).toMatchObject({
        hasApiKey: true,
        apiKeyLabel: "Chave protegida",
        apiKeyTitle: undefined,
      });
    }
  });
});

describe("GatewayNode", () => {
  it("é registrado automaticamente em nodeTypes com memo", () => {
    expect(inner(nodeTypes.gateway)).toBe(GatewayNode);
  });

  it("exibe modelo, temperatura, max_tokens e chave protegida sem vazar segredo no DOM", () => {
    const secret = `sk-or-v1-${"deadbeef".repeat(4)}`;
    const { container } = renderFlowInstance(
      <StudioCanvas
        initialNodes={[
          gw({
            model: "openai/gpt-4o-mini",
            temperature: 0.3,
            maxTokens: 1500,
            fallbackModels: ["anthropic/claude-3.5-sonnet"],
            stream: true,
            apiKeyRef: secret,
          }),
        ]}
      />,
    );
    const card = within(screen.getByTestId("rf__node-gw"));
    for (const text of [
      "Gateway",
      "OpenRouter",
      "openai/gpt-4o-mini",
      "Temp. 0,3",
      "Max 1.500",
      "Stream",
      "+1 reserva",
      "Chave protegida",
    ]) {
      expect(card.getByText(text)).toBeDefined();
    }
    expect(container.innerHTML).not.toContain("deadbeef");
  });

  it("atualiza no canvas ao editar no painel lateral e reage à máquina de estados", async () => {
    const machine = new NodeStateMachine();
    const { user } = renderFlowInstance(
      <StudioCanvas initialNodes={[gw({})]} execution={machine} />,
    );
    const node = screen.getByTestId("rf__node-gw");
    const card = within(node);
    expect(card.getByText("Modelo não definido")).toBeDefined();
    expect(card.getByText("Chave padrão")).toBeDefined();

    act(() => node.focus());
    await user.keyboard("{Enter}");
    const drawer = within(screen.getByRole("complementary", { name: "Gateway" }));
    await user.type(drawer.getByLabelText("Modelo"), "deepseek/deepseek-r1");
    await user.clear(drawer.getByLabelText("Temperatura"));
    await user.type(drawer.getByLabelText("Temperatura"), "0.15");
    await user.type(drawer.getByLabelText("Máximo de tokens"), "4096");
    await user.type(drawer.getByLabelText("Chave de API (referência)"), "cofre/prod");
    await user.click(drawer.getByRole("button", { name: "Salvar" }));

    for (const text of ["deepseek/deepseek-r1", "Temp. 0,15", "Max 4.096", "Chave: cofre/prod"]) {
      expect(card.getByText(text)).toBeDefined();
    }
    act(() => void machine.transition("gw", "running"));
    expect(card.getByText("Executando")).toBeDefined();
    act(() => void machine.transition("gw", "error", "Limite excedido"));
    expect(card.getByText("Erro")).toBeDefined();
    expect(card.getByText("Limite excedido")).toBeDefined();
    expect(node.firstElementChild?.classList.contains("border-danger")).toBe(true);
  });
});
