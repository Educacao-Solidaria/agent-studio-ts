import { expect, test } from "@playwright/test";
import { openCatalog, settle, showStory } from "./catalog.ts";

test("fluxo completo de observabilidade e telemetria no navegador", async ({ page }) => {
  await openCatalog(page, "light");

  await showStory(page, "telemetry/trace-waterfall.stories.tsx › WithError", "light");
  await page.getByRole("button", { name: /openrouter\.stream/ }).click();
  await expect(page.getByLabel("Detalhes do span")).toContainText("+140 ms · 170 ms");

  await showStory(page, "telemetry/eval-radar.stories.tsx › Default", "light");
  const axisBtn = page.getByRole("button", { name: /Fidelidade/ });
  await axisBtn.click();
  await expect(axisBtn).toHaveAttribute("aria-pressed", "true");

  await showStory(page, "telemetry/hallucination-viewer.stories.tsx › Default", "light");
  const filterBtn = page.getByRole("button", { name: "Apenas sem evidência" });
  await filterBtn.click();
  await expect(filterBtn).toHaveAttribute("aria-pressed", "true");

  await showStory(page, "telemetry/request-history.stories.tsx › Default", "light");
  await page.getByRole("button", { name: "Próxima" }).click();
  await expect(page.getByText("Página 2 de 2")).toBeVisible();
  await page.getByLabel("Filtrar por status").selectOption("error");
  await expect(page.getByText("1 registros")).toBeVisible();

  await showStory(page, "telemetry/response-diff.stories.tsx › Default", "light");
  const unifiedBtn = page.getByRole("button", { name: "Unificado" });
  await unifiedBtn.click();
  await expect(unifiedBtn).toHaveAttribute("aria-pressed", "true");

  await showStory(page, "telemetry/quality-alerts.stories.tsx › WithAlerts", "light");
  await page.getByRole("button", { name: /Reconhecer alerta: Acurácia/ }).click();
  await expect(page.getByRole("button", { name: "Reexibir reconhecidos" })).toBeVisible();

  await showStory(page, "telemetry/executive-dashboard.stories.tsx › Degraded", "light");
  await expect(page.getByText("Atenção SLA")).toBeVisible();
  await expect(page.getByText("Degradado")).toBeVisible();

  await page.goto("/e2e/stream.html");
  await settle(page);
  await page.getByLabel("Mensagem para o agente").fill("Teste telemetria");
  await page.getByRole("button", { name: "Enviar" }).click();
  await expect(page.getByRole("status", { name: "Métricas do stream" })).toContainText("tok/s");
});
