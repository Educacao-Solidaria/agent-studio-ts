import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../test/render.tsx";
import {
  type GroundingSpan,
  groundednessSummary,
  HallucinationViewer,
  sliceSegments,
} from "./hallucination-viewer.tsx";

const TEXT = "O ProUni oferece bolsas de 100% e paga auxílio mensal de R$ 2.000.";
const SPANS: GroundingSpan[] = [
  { id: "sp-1", start: 0, end: 31, supported: true, sourceId: "doc-prouni", confidence: 0.95 },
  {
    id: "sp-2",
    start: 34,
    end: 65,
    supported: false,
    reason: "Valor de auxílio não consta no edital (chave sk-or-v1-0123456789abcdefghijkl).",
    confidence: 0.12,
  },
];

describe("sliceSegments & groundednessSummary", () => {
  it("divide segmentos contíguos, resolve sobreposições e calcula embasamento", () => {
    const segs = sliceSegments("abcdef", [
      { id: "a", start: 1, end: 4, supported: true },
      { id: "b", start: 2, end: 5, supported: false },
    ]);
    expect(segs.map((s) => [s.text, s.span?.id ?? "plain"])).toEqual([
      ["a", "plain"],
      ["bcd", "a"],
      ["e", "b"],
      ["f", "plain"],
    ]);

    const sum = groundednessSummary(TEXT, SPANS);
    expect(sum.unsupportedCount).toBe(1);
    expect(sum.ratio).toBeCloseTo((TEXT.length - 31) / TEXT.length, 4);
  });
});

describe("HallucinationViewer", () => {
  it("destaca trechos sem evidência, mostra motivo mascarado e alterna filtro", async () => {
    const { user } = renderWithProviders(<HallucinationViewer text={TEXT} spans={SPANS} />);
    expect(screen.getByText("1 sem evidência")).toBeDefined();

    const detail = screen.getByLabelText("Detalhes do trecho");
    expect(detail.textContent).toContain("Sem evidência");
    expect(detail.textContent).toContain("[chave removida]");
    expect(detail.textContent).not.toContain("sk-or-v1");

    const filterBtn = screen.getByRole("button", { name: "Apenas sem evidência" });
    await user.click(filterBtn);
    expect(filterBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: /O ProUni oferece bolsas/ })).toBeNull();
    expect(screen.getByRole("button", { name: /paga auxílio mensal/ })).toBeDefined();
  });

  it("exibe estado vazio quando texto está em branco", () => {
    renderWithProviders(<HallucinationViewer text="   " spans={[]} />);
    expect(screen.getByText(/Nenhum texto para análise/)).toBeDefined();
  });
});
