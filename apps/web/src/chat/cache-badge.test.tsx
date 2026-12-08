import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../../../../src/types/domain.ts";
import {
  CacheBadge,
  CacheSavingsSummary,
  cacheOutcome,
  cacheSummary,
  missBaseline,
} from "./cache-badge.tsx";

let seq = 0;
const answer = (cached: boolean | undefined, durationMs?: number): ChatMessage => ({
  id: `a${++seq}`,
  role: "assistant",
  content: "ok",
  timestamp: 0,
  metadata: { model: "m", cached, durationMs },
});
const user: ChatMessage = { id: "u", role: "user", content: "oi", timestamp: 0 };

describe("missBaseline", () => {
  it("é a mediana das misses medidas, ignorando hits, usuário e durações inválidas", () => {
    const msgs = [
      user,
      answer(false, 3000),
      answer(false, 1000),
      answer(false, 90_000),
      answer(true, 50),
      answer(false, Number.NaN),
      answer(false, -5),
      answer(false),
    ];
    expect(missBaseline(msgs)).toBe(3000);
    expect(missBaseline([answer(false, 1000), answer(false, 2000)])).toBe(1500);
  });

  it("sem nenhuma miss medida não há referência", () => {
    expect(missBaseline([user, answer(true, 40), answer(false)])).toBeUndefined();
  });
});

describe("cacheOutcome", () => {
  it("é null para mensagens que não são respostas terminadas", () => {
    expect(cacheOutcome(user)).toBeNull();
    expect(cacheOutcome(answer(undefined, 10))).toBeNull();
  });

  it("hit mede a economia contra a referência, sem nunca ficar negativa", () => {
    expect(cacheOutcome(answer(true, 40), 2040)).toEqual({
      status: "hit",
      durationMs: 40,
      savedMs: 2000,
    });
    expect(cacheOutcome(answer(true, 900), 500)).toMatchObject({ savedMs: 0 });
    expect(cacheOutcome(answer(true, 40))).toMatchObject({ savedMs: undefined });
    expect(cacheOutcome(answer(true), 500)).toMatchObject({ savedMs: undefined });
  });

  it("miss guarda só a duração", () => {
    expect(cacheOutcome(answer(false, 1200), 999)).toEqual({ status: "miss", durationMs: 1200 });
  });
});

describe("cacheSummary", () => {
  it("conta hits sobre respostas terminadas e soma a economia conhecida", () => {
    const msgs = [
      user,
      answer(false, 2000),
      answer(true, 100),
      answer(true, 400),
      answer(undefined),
    ];
    expect(cacheSummary(msgs)).toEqual({ hits: 2, total: 3, savedMs: 3500 });
    expect(cacheSummary([answer(true, 10)])).toEqual({ hits: 1, total: 1, savedMs: undefined });
  });
});

describe("CacheBadge", () => {
  it("hit destaca o selo e mostra o tempo economizado, com frase completa para leitor de tela", () => {
    const { container } = render(
      <CacheBadge outcome={{ status: "hit", durationMs: 40, savedMs: 2100 }} />,
    );
    expect(container.querySelector("[data-cache='hit']")).not.toBeNull();
    expect(screen.getByText("Cache").className).toContain("bg-success");
    expect(screen.getByText(/resposta instantânea do cache semântico/)).toBeDefined();
    expect(screen.getByText("2,1 s economizados")).toBeDefined();
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("hit sem referência mostra a duração do cache", () => {
    render(<CacheBadge outcome={{ status: "hit", durationMs: 40 }} />);
    expect(screen.getByText("em 40 ms")).toBeDefined();
  });

  it("miss usa selo neutro com a duração da geração", () => {
    const { container } = render(<CacheBadge outcome={{ status: "miss", durationMs: 1800 }} />);
    expect(screen.getByText("Sem cache").className).toContain("bg-muted");
    expect(screen.getByText("gerada em 1,8 s")).toBeDefined();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("não renderiza nada sem resultado", () => {
    const { container } = render(<CacheBadge outcome={null} />);
    expect(container.firstChild).toBeNull();
  });
});

describe("CacheSavingsSummary", () => {
  it("resume hits e economia da conversa", () => {
    const { container, rerender } = render(
      <CacheSavingsSummary summary={{ hits: 2, total: 5, savedMs: 3400 }} />,
    );
    expect(container.textContent).toBe("Cache: 2 de 5 respostas · 3,4 s economizados");
    rerender(<CacheSavingsSummary summary={{ hits: 0, total: 1 }} />);
    expect(container.textContent).toBe("Cache: 0 de 1 resposta");
    rerender(<CacheSavingsSummary summary={{ hits: 0, total: 0 }} />);
    expect(container.firstChild).toBeNull();
  });
});
