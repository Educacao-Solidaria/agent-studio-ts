import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../test/render.tsx";
import { evaluateQualityAlerts, QualityAlerts } from "./quality-alerts.tsx";

describe("evaluateQualityAlerts", () => {
  it("retorna vazio dentro da meta e classifica severidades warning/critical", () => {
    expect(
      evaluateQualityAlerts({
        accuracy: 0.9,
        faithfulness: 0.88,
        relevance: 0.91,
        ttftMs: 420,
        errorRate: 0.005,
      }),
    ).toEqual([]);

    const alerts = evaluateQualityAlerts({
      accuracy: 0.65, // < 0.85 * 0.85 -> critical
      relevance: 0.8, // warning
      ttftMs: 950, // warning
      errorRate: 0.03, // > 0.01 * 2 -> critical
    });
    expect(alerts.map((a) => [a.id, a.severity])).toEqual([
      ["quality-accuracy", "critical"],
      ["quality-relevance", "warning"],
      ["sla-ttft", "warning"],
      ["sla-error-rate", "critical"],
    ]);
  });
});

describe("QualityAlerts", () => {
  it("renderiza alertas acessíveis, permite reconhecer e reexibir", async () => {
    const onDismiss = vi.fn();
    const { user } = renderWithProviders(
      <QualityAlerts snapshot={{ accuracy: 0.7, ttftMs: 900 }} onDismiss={onDismiss} />,
    );
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    expect(screen.getByText("2 ativos")).toBeDefined();

    await user.click(screen.getByRole("button", { name: /Reconhecer alerta: Acurácia/ }));
    expect(onDismiss).toHaveBeenCalledWith("quality-accuracy");
    expect(screen.getAllByRole("alert")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: /Reconhecer alerta: TTFT/ }));
    expect(screen.getByText("Dentro da meta")).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Reexibir reconhecidos" }));
    expect(screen.getAllByRole("alert")).toHaveLength(2);
  });

  it("exibe estado saudável quando não há violações", () => {
    renderWithProviders(<QualityAlerts snapshot={{ accuracy: 0.92, ttftMs: 250 }} />);
    expect(screen.getByText(/Todas as métricas de acurácia/)).toBeDefined();
  });
});
