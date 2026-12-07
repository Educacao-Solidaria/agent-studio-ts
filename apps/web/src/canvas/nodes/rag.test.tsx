import { screen, within } from "@testing-library/react";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { NodeStateMachine } from "../../../../../src/state/stateMachine.ts";
import { renderFlowInstance } from "../../test/flow.tsx";
import type { StudioNode } from "../domain.ts";
import { nodeTypes } from "../node-types.ts";
import { StudioCanvas } from "../studio-canvas.tsx";
import { RagNode, summarizeRagConfig } from "./rag.tsx";

const inner = (component: unknown) => (component as { type?: unknown }).type;
const ragNode = (data: Record<string, unknown>, id = "rag"): StudioNode => ({
  id,
  type: "rag",
  position: { x: 0, y: 0 },
  state: "idle",
  data,
});

describe("summarizeRagConfig", () => {
  it("aplica padrões do contrato quando a configuração está vazia", () => {
    expect(summarizeRagConfig({})).toEqual({
      hasCollection: false,
      collectionLabel: "Coleção não definida",
      collectionTitle: "",
      extraCollections: 0,
      searchMode: "hybrid",
      modeLabel: "Híbrida",
      topK: 5,
      minScore: 0.7,
      rrfK: 60,
      rerank: true,
      rerankTopN: null,
    });
  });

  it("deduplica coleções, normaliza RRF k e respeita rerankTopN apenas com rerank ativo", () => {
    expect(
      summarizeRagConfig({
        collectionName: " kb-fies ",
        collections: ["kb-fies", "faq", "  ", "guia"],
        searchMode: "hybrid",
        topK: 12,
        minScore: 0.75,
        rrfK: 45,
        rerank: true,
        rerankTopN: 4,
      }),
    ).toEqual({
      hasCollection: true,
      collectionLabel: "kb-fies",
      collectionTitle: "kb-fies, faq, guia",
      extraCollections: 2,
      searchMode: "hybrid",
      modeLabel: "Híbrida",
      topK: 12,
      minScore: 0.75,
      rrfK: 45,
      rerank: true,
      rerankTopN: 4,
    });

    expect(
      summarizeRagConfig({
        collectionName: "",
        collections: ["somente-extra"],
        searchMode: "dense",
        topK: 999,
        minScore: -1,
        rrfK: 0,
        rerank: false,
        rerankTopN: 3,
      }),
    ).toMatchObject({
      hasCollection: true,
      collectionLabel: "somente-extra",
      extraCollections: 0,
      searchMode: "dense",
      modeLabel: "Densa",
      topK: 5,
      minScore: 0.7,
      rrfK: 60,
      rerank: false,
      rerankTopN: null,
    });
  });
});

describe("RagNode", () => {
  it("é registrado automaticamente em nodeTypes com memo", () => {
    expect(inner(nodeTypes.rag)).toBe(RagNode);
  });

  it("exibe coleções, modo híbrido, top-k, constante RRF e rerank", () => {
    renderFlowInstance(
      <StudioCanvas
        initialNodes={[
          ragNode({
            collectionName: "legislacao-fies",
            collections: ["edital-prouni", "faq"],
            searchMode: "hybrid",
            topK: 8,
            minScore: 0.72,
            rrfK: 60,
            rerank: true,
            rerankTopN: 4,
          }),
        ]}
      />,
    );
    const card = within(screen.getByTestId("rf__node-rag"));
    for (const text of [
      "RAG híbrido",
      "legislacao-fies",
      "Híbrida",
      "Top-k 8 · RRF k=60 · Score 0,72",
      "Rerank Top-4 · +2 coleções",
    ]) {
      expect(card.getByText(text)).toBeDefined();
    }
  });

  it("atualiza coleção, top-k e RRF k pelo painel lateral e reage à máquina de estados", async () => {
    const machine = new NodeStateMachine();
    const { user } = renderFlowInstance(
      <StudioCanvas initialNodes={[ragNode({})]} execution={machine} />,
    );
    const node = screen.getByTestId("rf__node-rag");
    const card = within(node);
    expect(card.getByText("Coleção não definida")).toBeDefined();
    expect(card.getByText("Top-k 5 · RRF k=60 · Score 0,70")).toBeDefined();

    act(() => node.focus());
    await user.keyboard("{Enter}");
    const drawer = within(screen.getByRole("complementary", { name: "RAG híbrido" }));
    await user.type(drawer.getByLabelText("Coleção"), "base-conhecimento");
    await user.type(
      drawer.getByLabelText("Coleções adicionais (separadas por vírgula)"),
      "manual-bolsas",
    );
    await user.clear(drawer.getByLabelText("Top-k"));
    await user.type(drawer.getByLabelText("Top-k"), "10");
    await user.clear(drawer.getByLabelText("Constante RRF (k)"));
    await user.type(drawer.getByLabelText("Constante RRF (k)"), "30");
    await user.click(drawer.getByRole("button", { name: "Salvar" }));

    expect(card.getByText("base-conhecimento")).toBeDefined();
    expect(card.getByText("Top-k 10 · RRF k=30 · Score 0,70")).toBeDefined();
    expect(card.getByText("Rerank ativo · +1 coleção")).toBeDefined();

    act(() => void machine.transition("rag", "running"));
    expect(card.getByText("Executando")).toBeDefined();
    act(() => void machine.transition("rag", "error", "Índice offline"));
    expect(card.getByText("Erro")).toBeDefined();
    expect(card.getByText("Índice offline")).toBeDefined();
    expect(node.firstElementChild?.classList.contains("border-danger")).toBe(true);
  });
});
