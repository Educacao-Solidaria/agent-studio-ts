import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "../../../../src/types/domain.ts";
import { renderWithProviders } from "../test/render.tsx";
import { ChatPanel } from "./chat-panel.tsx";
import {
  FEEDBACK_STORAGE_KEY,
  FeedbackWidget,
  loadFeedback,
  saveFeedback,
} from "./feedback-widget.tsx";

describe("feedback storage", () => {
  beforeEach(() => localStorage.clear());

  it("salva, carrega e ignora JSON corrompido", () => {
    saveFeedback({ m1: { messageId: "m1", rating: "up", updatedAt: 10 } });
    expect(loadFeedback().m1?.rating).toBe("up");
    localStorage.setItem(FEEDBACK_STORAGE_KEY, "{broken");
    expect(loadFeedback()).toEqual({});
  });
});

describe("FeedbackWidget", () => {
  it("alterna avaliação positiva e limpa ao clicar novamente", async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(<FeedbackWidget messageId="m1" onChange={onChange} />);
    const up = screen.getByRole("button", { name: /avaliação positiva/i });
    expect(up.getAttribute("aria-pressed")).toBe("false");

    await user.click(up);
    expect(up.getAttribute("aria-pressed")).toBe("true");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ messageId: "m1", rating: "up" }),
    );
    expect(screen.getByText(/Obrigado pelo feedback/)).toBeDefined();

    await user.click(up);
    expect(up.getAttribute("aria-pressed")).toBe("false");
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("abre motivo opcional na avaliação negativa e envia ou fecha com Escape", async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(<FeedbackWidget messageId="m2" onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: /avaliação negativa/i }));

    const input = screen.getByLabelText("Motivo da avaliação negativa");
    await user.type(input, "Faltou exemplo");
    await user.click(screen.getByRole("button", { name: "Enviar" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ messageId: "m2", rating: "down", reason: "Faltou exemplo" }),
    );
    expect(screen.getByText(/Faltou exemplo/)).toBeDefined();

    await user.click(screen.getByRole("button", { name: /avaliação negativa/i }));
    await user.click(screen.getByRole("button", { name: /avaliação negativa/i }));
    screen.getByLabelText("Motivo da avaliação negativa").focus();
    await user.keyboard("{Escape}");
    expect(screen.queryByLabelText("Motivo da avaliação negativa")).toBeNull();
  });
});

describe("ChatPanel com FeedbackWidget", () => {
  beforeEach(() => localStorage.clear());

  it("permite avaliar resposta do agente e persiste por messageId", async () => {
    const msgs: ChatMessage[] = [
      { id: "u1", role: "user", content: "Oi", timestamp: 1 },
      { id: "a1", role: "assistant", content: "Olá! Como posso ajudar?", timestamp: 2 },
    ];
    const { user } = renderWithProviders(<ChatPanel initialMessages={msgs} />);
    const reply = screen.getByRole("article", { name: "Resposta do agente" });
    await user.click(within(reply).getByRole("button", { name: /avaliação positiva/i }));
    expect(loadFeedback().a1?.rating).toBe("up");
  });
});
