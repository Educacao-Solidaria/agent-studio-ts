import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../test/render.tsx";
import { computeLineDiff, diffStats, ResponseDiffViewer } from "./response-diff.tsx";

const LEFT = {
  label: "Sem Cache/RAG",
  text: "O ProUni oferece bolsas.\nConsulte o site oficial.",
  latencyMs: 620,
  tokens: 48,
  score: 0.65,
};

const RIGHT = {
  label: "Com Cache/RAG",
  text: "O ProUni oferece bolsas.\nExige média >= 450 no Enem.\nChave sk-or-v1-0123456789abcdefghijkl",
  latencyMs: 140,
  tokens: 64,
  score: 0.91,
};

describe("computeLineDiff & diffStats", () => {
  it("calcula diff LCS determinístico e estatísticas", () => {
    const diff = computeLineDiff("a\nb\nc", "a\nx\nc\nd");
    expect(diff.map((d) => d.kind)).toEqual(["same", "del", "add", "same", "add"]);
    expect(diffStats(diff)).toEqual({ added: 2, removed: 1, unchanged: 2 });
  });
});

describe("ResponseDiffViewer", () => {
  it("exibe comparação lado a lado com deltas, mascara segredos e alterna para unificado", async () => {
    const { user } = renderWithProviders(<ResponseDiffViewer left={LEFT} right={RIGHT} />);
    expect(screen.getByText("-480 ms")).toBeDefined();
    expect(screen.getByText("+16 tok")).toBeDefined();
    expect(screen.getByText("score +26%")).toBeDefined();

    const rightPane = screen.getByRole("article", { name: "Com Cache/RAG" });
    expect(rightPane.textContent).toContain("[chave removida]");
    expect(rightPane.textContent).not.toContain("sk-or-v1");

    const unifiedBtn = screen.getByRole("button", { name: "Unificado" });
    await user.click(unifiedBtn);
    expect(unifiedBtn.getAttribute("aria-pressed")).toBe("true");
    expect(
      within(screen.getByRole("list", { name: "Diff unificado" })).getAllByRole("listitem"),
    ).toHaveLength(4);
  });

  it("exibe estado vazio quando ambos os textos estão vazios", () => {
    renderWithProviders(
      <ResponseDiffViewer left={{ label: "A", text: "" }} right={{ label: "B", text: "" }} />,
    );
    expect(screen.getByText(/Nenhuma resposta para comparar/)).toBeDefined();
  });
});
