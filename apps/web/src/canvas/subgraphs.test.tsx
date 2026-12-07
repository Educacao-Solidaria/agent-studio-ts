import { screen, within } from "@testing-library/react";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { SubgraphError } from "../../../../src/graph/subgraphs.ts";
import { renderFlowInstance } from "../test/flow.tsx";
import { toFlowEdge, toFlowNode } from "./flow.ts";
import { sampleEdges, sampleNodes } from "./sample-flow.ts";
import { StudioCanvas } from "./studio-canvas.tsx";
import {
  expandCanvasSubgraph,
  getSubgraphDefinition,
  groupCanvasSelection,
  portsForNode,
  refuseSubgraphConnection,
} from "./subgraphs.ts";

describe("canvas/subgraphs", () => {
  it("agrupa seleção com portas tipadas, valida conexões e expande", () => {
    const sel = new Set(["cache", "gateway"]);
    const fn = sampleNodes.map((n) => ({ ...toFlowNode(n), selected: sel.has(n.id) }));
    const g = groupCanvasSelection(fn, sampleEdges.map(toFlowEdge), { id: "pipe", name: "CG" });
    expect(getSubgraphDefinition(g.moduleNode)?.inputs[0]?.type).toBe("text");
    expect(portsForNode(g.moduleNode).outputs[0]?.id).toBe("completion");
    const peers = [...fn.filter((n) => !sel.has(n.id)), g.moduleNode];
    const check = (s: string, sh: string, t: string, th: string, edges = g.edges.slice(0, 0)) =>
      refuseSubgraphConnection(
        { source: s, sourceHandle: sh, target: t, targetHandle: th },
        peers,
        edges,
      );
    expect(check("prompt", "prompt", "pipe", "query")).toBeNull();
    expect(check("rag", "context", "pipe", "query")).toEqual({
      reason: "incompatible",
      from: "documents",
      to: "text",
    });
    expect(check("prompt", "prompt", "pipe", "query", g.edges)?.reason).toBe("duplicate");
    expect(check("pipe", "completion", "prompt", "prompt")?.reason).toBe("missing");

    const exp = expandCanvasSubgraph(g.nodes, g.edges, "pipe");
    expect([exp.nodes.length, exp.edges.length]).toEqual([sampleNodes.length, sampleEdges.length]);
    expect(() =>
      groupCanvasSelection(
        fn.map((n) => ({ ...n, selected: false })),
        [],
        { name: "X" },
      ),
    ).toThrow(SubgraphError);
  });

  it("StudioCanvas agrupa nós selecionados, desfaz com Ctrl+Z e expande pelo painel", async () => {
    const { user, flow } = renderFlowInstance(
      <StudioCanvas initialNodes={sampleNodes} initialEdges={sampleEdges} />,
    );
    const select = (ids: string[]) =>
      act(() =>
        flow.current.setNodes((ns) => ns.map((n) => ({ ...n, selected: ids.includes(n.id) }))),
      );

    select(["prompt", "gateway"]);
    await user.click(screen.getByRole("button", { name: "Agrupar" }));
    expect(screen.getByRole("alert").textContent).toMatch(/ciclo/);

    select(["rag", "gateway"]);
    await user.click(screen.getByRole("button", { name: "Agrupar" }));
    const mod = screen.getByTestId("rf__node-subgraph");
    expect(within(mod).getByText("Subgrafo 1")).toBeDefined();
    expect(within(mod).getByText("Módulo · 2 nós")).toBeDefined();
    expect(flow.current.getNodes()).toHaveLength(4);

    await user.click(screen.getByRole("button", { name: "Expandir subgrafo" }));
    expect([flow.current.getNodes().length, flow.current.getEdges().length]).toEqual([5, 5]);

    await user.keyboard("{Control>}z{/Control}");
    expect(screen.getByTestId("rf__node-subgraph")).toBeDefined();
  });
});
