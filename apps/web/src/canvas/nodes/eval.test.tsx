import { screen, within } from "@testing-library/react";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { NodeStateMachine } from "../../../../../src/state/stateMachine.ts";
import { renderFlowInstance } from "../../test/flow.tsx";
import type { StudioNode } from "../domain.ts";
import { nodeTypes } from "../node-types.ts";
import { StudioCanvas } from "../studio-canvas.tsx";
import { EvalNode, summarizeEvalConfig } from "./eval.tsx";

const inner = (component: unknown) => (component as { type?: unknown }).type;
const evalNode = (data: Record<string, unknown>, id = "eval"): StudioNode => ({
  id,
  type: "eval",
  position: { x: 0, y: 0 },
  state: "idle",
  data,
});

describe("summarizeEvalConfig", () => {
  it("aplica padrões do contrato quando a configuração está vazia", () => {
    expect(summarizeEvalConfig({})).toMatchObject({
      metrics: [],
      minPassScore: 0.8,
      alertOnFailure: true,
      overallScore: null,
      scoreRows: [],
      outcome: null,
    });
  });

  it("lê scores de fidelidade e relevância pós-geração, calcula média e aprovação", () => {
    const summary = summarizeEvalConfig({
      metrics: ["faithfulness", "relevance", "latency", "faithfulness"],
      minPassScore: 0.85,
      scores: { faithfulness: 0.94, relevance: 0.88, latencyMs: 145, costUsd: 0.004 },
    });
    expect(summary).toMatchObject({
      metrics: ["faithfulness", "relevance", "latency"],
      remainingMetrics: ["latency"],
      outcome: "pass",
      latencyMs: 145,
      costUsd: 0.004,
      scoreRows: [
        { key: "faithfulness", label: "Fidelidade", score: 0.94, passed: true },
        { key: "relevance", label: "Relevância", score: 0.88, passed: true },
      ],
    });
    expect(summary.overallScore).toBeCloseTo(0.91);
  });

  it("marca reprovação e ignora métricas ou valores inválidos", () => {
    expect(
      summarizeEvalConfig({
        metrics: ["faithfulness", "relevance"],
        minPassScore: 0.85,
        alertOnFailure: false,
        evalMetrics: { faithfulness: 0.62, relevance: 0.71 },
      }),
    ).toMatchObject({
      alertOnFailure: false,
      outcome: "fail",
      scoreRows: [
        { key: "faithfulness", label: "Fidelidade", score: 0.62, passed: false },
        { key: "relevance", label: "Relevância", score: 0.71, passed: false },
      ],
    });
    expect(
      summarizeEvalConfig({
        metrics: ["unknown" as never],
        minPassScore: 1.5,
        faithfulness: Number.NaN,
        relevance: -0.2,
        overallScore: 0.9,
        evalMetrics: { latencyMs: -5 },
      }),
    ).toMatchObject({
      metrics: [],
      minPassScore: 0.8,
      overallScore: 0.9,
      outcome: "pass",
      latencyMs: null,
      scoreRows: [{ key: "overall", label: "Score geral", score: 0.9, passed: true }],
    });
  });
});

describe("EvalNode", () => {
  it("é registrado automaticamente em nodeTypes com memo", () => {
    expect(inner(nodeTypes.eval)).toBe(EvalNode);
  });

  it("exibe scores de fidelidade, relevância, barras proporcionais e aprovação/reprovação", () => {
    renderFlowInstance(
      <StudioCanvas
        initialNodes={[
          evalNode({
            metrics: ["faithfulness", "relevance", "latency"],
            minPassScore: 0.8,
            scores: { faithfulness: 0.94, relevance: 0.88, latencyMs: 145 },
          }),
          evalNode(
            {
              metrics: ["faithfulness", "relevance"],
              minPassScore: 0.85,
              evalMetrics: { faithfulness: 0.62, relevance: 0.71 },
            },
            "eval-fail",
          ),
        ]}
      />,
    );
    const passCard = within(screen.getByTestId("rf__node-eval"));
    for (const text of [
      "Avaliação",
      "Nota mín. 0,80 · Alerta ativo",
      "Aprovado",
      "0,94",
      "0,88",
      "Latência",
      "145 ms",
    ]) {
      expect(passCard.getByText(text)).toBeDefined();
    }
    const bar = passCard.getByRole("img", { name: "Fidelidade: 94%" });
    expect((bar.firstElementChild as HTMLElement | null)?.style.width).toBe("94%");

    const failCard = within(screen.getByTestId("rf__node-eval-fail"));
    expect(failCard.getByText("Reprovado")).toBeDefined();
    expect(failCard.getByText("0,62")).toBeDefined();
  });

  it("atualiza métricas e nota mínima pelo painel lateral e reage à máquina de estados", async () => {
    const machine = new NodeStateMachine();
    const { user } = renderFlowInstance(
      <StudioCanvas initialNodes={[evalNode({})]} execution={machine} />,
    );
    const node = screen.getByTestId("rf__node-eval");
    const card = within(node);
    expect(card.getByText("Métricas não definidas")).toBeDefined();

    act(() => node.focus());
    await user.keyboard("{Enter}");
    const drawer = within(screen.getByRole("complementary", { name: "Avaliação" }));
    await user.click(drawer.getByLabelText("Fidelidade"));
    await user.click(drawer.getByLabelText("Relevância"));
    await user.clear(drawer.getByLabelText("Nota mínima"));
    await user.type(drawer.getByLabelText("Nota mínima"), "0.9");
    await user.click(drawer.getByRole("button", { name: "Salvar" }));

    expect(card.getByText("Nota mín. 0,90 · Alerta ativo")).toBeDefined();
    expect(card.getByText("Aguardando scores pós-geração")).toBeDefined();

    act(() => void machine.transition("eval", "running"));
    expect(card.getByText("Executando")).toBeDefined();
    act(() => void machine.transition("eval", "error", "Avaliador indisponível"));
    expect(card.getByText("Erro")).toBeDefined();
    expect(card.getByText("Avaliador indisponível")).toBeDefined();
    expect(node.firstElementChild?.classList.contains("border-danger")).toBe(true);
  });
});
