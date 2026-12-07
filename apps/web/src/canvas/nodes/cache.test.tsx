import { screen, within } from "@testing-library/react";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { NodeStateMachine } from "../../../../../src/state/stateMachine.ts";
import { renderFlowInstance } from "../../test/flow.tsx";
import type { StudioNode } from "../domain.ts";
import { nodeTypes } from "../node-types.ts";
import { StudioCanvas } from "../studio-canvas.tsx";
import { CacheNode, summarizeCacheConfig } from "./cache.tsx";

const inner = (component: unknown) => (component as { type?: unknown }).type;
const cacheNode = (data: Record<string, unknown>, id = "cache"): StudioNode => ({
  id,
  type: "cache",
  position: { x: 0, y: 0 },
  state: "idle",
  data,
});

describe("summarizeCacheConfig", () => {
  it("aplica padrões do contrato quando a configuração está vazia", () => {
    expect(summarizeCacheConfig({})).toEqual({
      similarityThreshold: 0.85,
      maxEntries: 10_000,
      ttlSeconds: 3600,
      evictPolicy: "lru",
      bypass: false,
      hits: 0,
      misses: 0,
      hitRate: null,
      lastOutcome: null,
      similarityScore: null,
    });
  });

  it("calcula taxa de hit/miss, lê cacheMetrics e prioriza bypass quando ativo", () => {
    expect(
      summarizeCacheConfig({
        similarityThreshold: 0.92,
        maxEntries: 500,
        ttlSeconds: 900,
        evictPolicy: "lfu",
        hits: 9,
        misses: 1,
        cacheMetrics: { hit: true, similarityScore: 0.95 },
      }),
    ).toMatchObject({
      similarityThreshold: 0.92,
      maxEntries: 500,
      ttlSeconds: 900,
      evictPolicy: "lfu",
      bypass: false,
      hits: 9,
      misses: 1,
      hitRate: 90,
      lastOutcome: "hit",
      similarityScore: 0.95,
    });

    expect(
      summarizeCacheConfig({
        bypass: true,
        stats: { hits: 4, misses: 2 },
        cacheMetrics: { hit: true },
      }),
    ).toMatchObject({
      bypass: true,
      hits: 4,
      misses: 2,
      hitRate: 67,
      lastOutcome: "bypass",
    });
  });

  it("ignora números inválidos ou fora dos limites", () => {
    expect(
      summarizeCacheConfig({
        similarityThreshold: 1.5,
        ttlSeconds: -10,
        hits: Number.NaN,
        misses: -3,
        cacheMetrics: { similarityScore: -0.2 },
      }),
    ).toMatchObject({
      similarityThreshold: 0.85,
      ttlSeconds: 3600,
      hits: 0,
      misses: 0,
      similarityScore: null,
    });
  });
});

describe("CacheNode", () => {
  it("é registrado automaticamente em nodeTypes com memo", () => {
    expect(inner(nodeTypes.cache)).toBe(CacheNode);
  });

  it("exibe threshold, política, TTL, contagem hit/miss e barra proporcional", () => {
    renderFlowInstance(
      <StudioCanvas
        initialNodes={[
          cacheNode({
            similarityThreshold: 0.9,
            evictPolicy: "lfu",
            ttlSeconds: 1800,
            hits: 8,
            misses: 2,
            cacheMetrics: { hit: true },
          }),
        ]}
      />,
    );
    const card = within(screen.getByTestId("rf__node-cache"));
    for (const text of [
      "Cache semântico",
      "Limiar 0,90 · LFU · TTL 30 min",
      "Hit",
      "Hit 8 · Miss 2",
      "80%",
    ]) {
      expect(card.getByText(text)).toBeDefined();
    }
    const bar = card.getByRole("img", { name: "Taxa de acerto do cache: 80%" });
    expect((bar.firstElementChild as HTMLElement | null)?.style.width).toBe("80%");
  });

  it("atualiza threshold e bypass pelo painel lateral e reage à máquina de estados", async () => {
    const machine = new NodeStateMachine();
    const { user } = renderFlowInstance(
      <StudioCanvas initialNodes={[cacheNode({})]} execution={machine} />,
    );
    const node = screen.getByTestId("rf__node-cache");
    const card = within(node);
    expect(card.getByText("Limiar 0,85 · LRU · TTL 1 h")).toBeDefined();
    expect(card.getByText("Hit 0 · Miss 0")).toBeDefined();

    act(() => node.focus());
    await user.keyboard("{Enter}");
    const drawer = within(screen.getByRole("complementary", { name: "Cache semântico" }));
    await user.clear(drawer.getByLabelText("Limiar de similaridade"));
    await user.type(drawer.getByLabelText("Limiar de similaridade"), "0.95");
    await user.click(drawer.getByLabelText("Ignorar cache (bypass)"));
    await user.click(drawer.getByRole("button", { name: "Salvar" }));

    expect(card.getByText("Limiar 0,95 · LRU · TTL 1 h")).toBeDefined();
    expect(card.getByText("Bypass")).toBeDefined();
    expect(card.getByText("Cache ignorado (bypass ativo)")).toBeDefined();

    act(() => void machine.transition("cache", "running"));
    expect(card.getByText("Executando")).toBeDefined();
    act(() => void machine.transition("cache", "error", "Cache fora do ar"));
    expect(card.getByText("Erro")).toBeDefined();
    expect(card.getByText("Cache fora do ar")).toBeDefined();
    expect(node.firstElementChild?.classList.contains("border-danger")).toBe(true);
  });
});
