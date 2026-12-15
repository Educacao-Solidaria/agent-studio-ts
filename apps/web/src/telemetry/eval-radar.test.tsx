import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../test/render.tsx";
import {
  clampScore,
  EvalRadar,
  type EvalRadarAxis,
  overallScore,
  radarPoint,
  radarPolygonPoints,
} from "./eval-radar.tsx";

const AXES: EvalRadarAxis[] = [
  { key: "faithfulness", label: "Fidelidade", score: 0.92, baseline: 0.84 },
  { key: "relevance", label: "Relevância", score: 0.88, baseline: 0.85 },
  { key: "precision", label: "Precisão", score: 0.81, baseline: 0.78 },
  { key: "recall", label: "Cobertura", score: 0.9, baseline: 0.82 },
  { key: "groundedness", label: "Embasamento", score: 0.94, baseline: 0.88 },
];

describe("eval-radar geometry", () => {
  it("normaliza scores, calcula média e gera vértices polares", () => {
    expect(clampScore(1.5)).toBe(1);
    expect(clampScore(-0.2)).toBe(0);
    expect(clampScore(Number.NaN)).toBe(0);
    expect(overallScore(AXES)).toBeCloseTo(0.89, 5);
    expect(radarPoint(0, 4, 1, 100, 100, 50)).toEqual({ x: 100, y: 50 });
    expect(radarPolygonPoints([1, 1, 1], 100, 100, 50).split(" ")).toHaveLength(3);
  });
});

describe("EvalRadar", () => {
  it("renderiza radar SVG com meta, baseline e permite destacar métrica", async () => {
    const { user } = renderWithProviders(<EvalRadar axes={AXES} target={0.85} />);
    expect(screen.getByRole("img", { name: /Radar de Avaliação: média 89%/ })).toBeDefined();
    expect(screen.getByText("Meta: 85%")).toBeDefined();

    const list = screen.getByRole("list", { name: "Resumo das métricas de avaliação" });
    const btn = within(list).getByRole("button", { name: /Fidelidade/ });
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    await user.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
  });

  it("exibe aviso quando há menos de 3 métricas", () => {
    renderWithProviders(<EvalRadar axes={AXES.slice(0, 2)} />);
    expect(screen.getByText(/ao menos 3 métricas/)).toBeDefined();
  });
});
