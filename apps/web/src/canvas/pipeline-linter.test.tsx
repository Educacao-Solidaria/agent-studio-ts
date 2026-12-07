import { screen, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { renderFlowInstance } from "../test/flow.tsx";
import type { StudioNode } from "./domain.ts";
import { toFlowEdge, toFlowNode } from "./flow.ts";
import { loadCanvasDialogs } from "./lazy-dialogs.tsx";
import { lintCanvasPipeline } from "./pipeline-linter.ts";
import { sampleEdges, sampleNodes } from "./sample-flow.ts";
import { StudioCanvas } from "./studio-canvas.tsx";

describe("canvas/pipeline-linter", () => {
  beforeAll(() => loadCanvasDialogs());

  it("não acusa portas desconectadas no fluxo completo e detecta erros reais", () => {
    const sample = lintCanvasPipeline(sampleNodes.map(toFlowNode), sampleEdges.map(toFlowEdge));
    expect(sample.hasPortOrWiringIssues).toBe(false);
    expect(sample.errorCount).toBe(0);

    const nodes: StudioNode[] = [
      { id: "r", type: "rag", position: { x: 0, y: 0 }, state: "idle", data: {} },
      {
        id: "g",
        type: "gateway",
        position: { x: 200, y: 0 },
        state: "idle",
        data: { model: "gpt-4o", temperature: 5 },
      },
    ];
    const badEdge = {
      id: "e1",
      source: "r",
      sourceHandle: "context",
      target: "g",
      targetHandle: "prompt",
    };
    const res = lintCanvasPipeline(nodes.map(toFlowNode), [toFlowEdge(badEdge)]);
    const codes = new Set(res.diagnostics.map((d) => d.code));
    expect(codes.has("INCOMPATIBLE_PORTS")).toBe(true);
    expect(codes.has("INVALID_CONFIG")).toBe(true);
    expect(codes.has("DISCONNECTED_INPUT")).toBe(true);
    expect(codes.has("DISCONNECTED_OUTPUT")).toBe(true);
  });

  it("StudioCanvas alerta em tempo real ao inserir nó desconectado e navega para o nó", async () => {
    const { user, flow } = renderFlowInstance(
      <StudioCanvas initialNodes={sampleNodes} initialEdges={sampleEdges} />,
    );
    expect(screen.queryByRole("button", { name: /Alertas do fluxo/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Adicionar nó" }));
    const dialog = await screen.findByRole("dialog", { name: "Adicionar nó" });
    await user.type(within(dialog).getByRole("combobox", { name: "Buscar tipo de nó" }), "cache");
    await user.keyboard("{Enter}");

    const alertBtn = await screen.findByRole("button", { name: /Alertas do fluxo/ });
    await user.click(alertBtn);
    const list = screen.getByRole("list", { name: "Diagnósticos do fluxo" });
    expect(list.hidden).toBe(false);
    expect(within(list).getByText(/Nó 'cache-2': entrada 'Consulta' desconectada/)).toBeDefined();

    await user.click(within(list).getByRole("button", { name: /entrada 'Consulta' desconectada/ }));
    expect(list.hidden).toBe(true);
    expect(flow.current.getNode("cache-2")?.selected).toBe(true);
    const drawerList = screen.getByRole("list", { name: "Avisos do nó" });
    expect(within(drawerList).getByText(/saída 'Resposta' desconectada/)).toBeDefined();
  });
});
