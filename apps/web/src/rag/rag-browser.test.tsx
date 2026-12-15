import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../test/render.tsx";
import { groupByDocument, RagBrowser, type RagSearchResult } from "./rag-browser.tsx";

const RESULTS: RagSearchResult[] = [
  {
    rank: 1,
    rrf_score: 0.912,
    dense_score: 0.88,
    sparse_score: 0.74,
    chunk: {
      id: "chk-1",
      document_id: "doc-prouni",
      content: "O ProUni oferece bolsas integrais e parciais.",
      token_count: 11,
      metadata: {
        title: "Guia ProUni",
        source_uri: "https://user:pass@edu.br/prouni.md?api_key=sk-123",
        tenant_id: "enem",
      },
    },
  },
  {
    rank: 2,
    rrf_score: 0.805,
    dense_score: 0.79,
    sparse_score: null,
    chunk: {
      id: "chk-2",
      document_id: "doc-prouni",
      content: "Inscrições ocorrem duas vezes ao ano.",
      token_count: 9,
      metadata: {
        title: "Guia ProUni",
        source_uri: "https://edu.br/prouni.md",
        tenant_id: "enem",
        token: "sk-or-v1-0123456789abcdefghijkl",
      },
    },
  },
  {
    rank: 3,
    rrf_score: 0.65,
    dense_score: null,
    sparse_score: 0.65,
    chunk: {
      id: "chk-3",
      document_id: "doc-fies",
      content: "O FIES financia cursos presenciais.",
      token_count: 8,
      metadata: { title: "Manual FIES", source_uri: "upload:fies.md", tenant_id: "graduacao" },
    },
  },
];

describe("groupByDocument", () => {
  it("agrupa por document_id, sanitiza URIs e filtra por consulta e tenant", () => {
    const all = groupByDocument(RESULTS);
    expect(all.map((g) => [g.documentId, g.items.length])).toEqual([
      ["doc-prouni", 2],
      ["doc-fies", 1],
    ]);
    expect(all[0]?.sourceUri).toBe("https://edu.br/prouni.md?api_key=[chave removida]");
    expect(groupByDocument(RESULTS, "financia").map((g) => g.documentId)).toEqual(["doc-fies"]);
    expect(groupByDocument(RESULTS, "", "graduacao").map((g) => g.documentId)).toEqual([
      "doc-fies",
    ]);
  });
});

describe("RagBrowser", () => {
  it("exibe documentos e chunks, troca seleção e mascara segredos nos metadados", async () => {
    const { user } = renderWithProviders(<RagBrowser results={RESULTS} />);
    const docs = screen.getByRole("list", { name: "Documentos indexados" });
    expect(within(docs).getByText("Guia ProUni")).toBeDefined();
    expect(within(docs).getByText("Manual FIES")).toBeDefined();

    const detail = screen.getByLabelText("Detalhes do chunk");
    expect(detail.textContent).toContain("RRF 0.912 · Denso 0.880 · Esparso 0.740");

    await user.click(
      within(screen.getByRole("list", { name: "Chunks do documento" })).getByRole("button", {
        name: /chk-2/,
      }),
    );
    expect(detail.textContent).toContain("[chave removida]");
    expect(detail.textContent).not.toContain("sk-or-v1");

    await user.click(within(docs).getByRole("button", { name: /Manual FIES/ }));
    expect(detail.textContent).toContain("O FIES financia cursos presenciais.");
  });

  it("filtra por texto e por tenant e mostra estado vazio", async () => {
    const { user } = renderWithProviders(<RagBrowser results={RESULTS} />);
    await user.selectOptions(screen.getByLabelText("Filtrar por tenant"), "graduacao");
    expect(
      within(screen.getByRole("list", { name: "Documentos indexados" })).queryByText("Guia ProUni"),
    ).toBeNull();
    await user.selectOptions(screen.getByLabelText("Filtrar por tenant"), "");

    await user.type(screen.getByLabelText("Filtrar documentos e chunks"), "inexistente");
    expect(screen.getByText(/Nenhum documento ou chunk corresponde ao filtro/)).toBeDefined();
  });
});
