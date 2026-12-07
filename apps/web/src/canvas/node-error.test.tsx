import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GraphExecutionEngine } from "../../../../src/graph/executionEngine.ts";
import { NodeStateMachine } from "../../../../src/state/stateMachine.ts";
import { renderFlowInstance } from "../test/flow.tsx";
import type { StudioNode } from "./domain.ts";
import { parseNodeError, redactErrorText } from "./node-error.tsx";
import { StudioCanvas } from "./studio-canvas.tsx";

describe("canvas/node-error", () => {
  it("sanitiza segredos (sk-*, Bearer, query/header) e gera orientação contextual", () => {
    const raw =
      "Falha 401 Authorization: Bearer secretToken1234567890 usando sk-or-v1-deadbeef1234567890abcdef e ?api_key=abc123\n    at callOpenRouter (gateway.ts:42:11)";
    const safe = redactErrorText(raw);
    expect(safe).not.toContain("secretToken1234567890");
    expect(safe).not.toContain("deadbeef");
    expect(safe).not.toContain("abc123");

    const parsed = parseNodeError("gateway", raw);
    expect(parsed.title).toBe("Falha de autenticação ou credencial");
    expect(parsed.stack).toContain("at callOpenRouter (gateway.ts:42:11)");
    expect(parsed.steps[0]).toContain("Cofre de Chaves");

    const ragTimeout = parseNodeError("rag", "Timeout de execucao excedido (5000ms)");
    expect(ragTimeout.title).toBe("Tempo limite de execução excedido");
  });

  it("exibe modal contextual com stack trace do GraphExecutionEngine, copia e limpa erro", async () => {
    const machine = new NodeStateMachine();
    const nodes: StudioNode[] = [
      {
        id: "gw",
        type: "gateway",
        position: { x: 0, y: 0 },
        state: "idle",
        data: { model: "gpt-4o" },
      },
    ];
    const { user, container } = renderFlowInstance(
      <StudioCanvas initialNodes={nodes} execution={machine} />,
    );

    const engine = new GraphExecutionEngine(nodes, [], machine);
    await expect(
      engine.execute(() => {
        throw new Error("Erro 429 rate limit com Bearer tokenSuperSecreto123456");
      }),
    ).rejects.toThrow();

    expect(container.innerHTML).not.toContain("tokenSuperSecreto123456");
    const btn = await screen.findByRole("button", { name: "Ver detalhes do erro em Gateway" });
    expect(btn.textContent).toContain("Ver stack e detalhes");

    await user.click(btn);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Limite de taxa ou cota atingido")).toBeDefined();
    expect(within(dialog).getByText(/at .*node-error\.test\.tsx/)).toBeDefined();
    expect(dialog.innerHTML).not.toContain("tokenSuperSecreto123456");

    await user.click(within(dialog).getByRole("button", { name: "Copiar detalhes" }));
    expect(within(dialog).getByRole("button", { name: "Copiado" })).toBeDefined();
    const copied = await navigator.clipboard.readText();
    expect(copied).not.toContain("tokenSuperSecreto123456");
    expect(copied).toContain("Stack trace:");

    await user.click(within(dialog).getByRole("button", { name: "Limpar erro" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(within(screen.getByTestId("rf__node-gw")).getByText("Ocioso")).toBeDefined();
  });
});
