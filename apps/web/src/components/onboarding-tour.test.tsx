import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../test/render.tsx";
import {
  loadTourState,
  OnboardingTour,
  saveTourState,
  TOUR_STORAGE_KEY,
} from "./onboarding-tour.tsx";

describe("tour storage", () => {
  beforeEach(() => localStorage.clear());

  it("salva, carrega e ignora JSON inválido", () => {
    saveTourState({ step: 2, completed: true });
    expect(loadTourState()).toEqual({ step: 2, completed: true });
    localStorage.setItem(TOUR_STORAGE_KEY, "{broken");
    expect(loadTourState()).toEqual({ step: 0, completed: false });
  });
});

describe("OnboardingTour", () => {
  beforeEach(() => localStorage.clear());

  it("avança, volta, conclui e permite reiniciar o tour", async () => {
    const onComplete = vi.fn();
    const { user } = renderWithProviders(<OnboardingTour onComplete={onComplete} />);
    expect(screen.getByText("Passo 1 de 4")).toBeDefined();
    expect(screen.getByText("Canvas de Fluxos")).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Próximo" }));
    expect(screen.getByText("Passo 2 de 4")).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Anterior" }));
    expect(screen.getByText("Passo 1 de 4")).toBeDefined();

    await user.click(screen.getByRole("button", { name: "4" }));
    expect(screen.getByText("Variáveis & Runtime")).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Concluir" }));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(loadTourState().completed).toBe(true);
    expect(screen.getByText("Tour inicial concluído")).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Reiniciar tour" }));
    expect(screen.getByText("Passo 1 de 4")).toBeDefined();
  });

  it("fecha o tour ao pressionar Escape", async () => {
    const { user } = renderWithProviders(<OnboardingTour defaultOpen />);
    screen.getByRole("button", { name: "Próximo" }).focus();
    await user.keyboard("{Escape}");
    expect(screen.getByText("Tour inicial concluído")).toBeDefined();
  });
});
