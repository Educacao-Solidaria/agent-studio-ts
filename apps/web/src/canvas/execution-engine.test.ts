import { describe, expect, it } from "vitest";
import { buildExecutionPlan, GraphExecutionEngine } from "../../../../src/graph/executionEngine.ts";
import { randomDag, seeded } from "../test/graph-gen.ts";
import type { StudioEdge, StudioNode } from "./domain.ts";

describe("GraphExecutionEngine e buildExecutionPlan (PR 30)", () => {
  it("100 DAGs aleatórios: todo predecessor termina antes do dependente", async () => {
    for (let seed = 1; seed <= 100; seed++) {
      const random = seeded(seed);
      const { nodes: raw, edges: rawEdges } = randomDag(
        random,
        1 + Math.floor(random() * 20),
        0.25,
      );
      const nodes: StudioNode[] = raw.map((n) => ({
        ...n,
        position: { x: 0, y: 0 },
        state: "idle",
        data: {},
      }));
      const edges: StudioEdge[] = rawEdges.map(({ id, source, target }) => ({
        id,
        source,
        target,
      }));

      const plan = buildExecutionPlan(nodes, edges);
      const waveOf = new Map<string, number>();
      for (const [i, w] of plan.waves.entries()) for (const id of w) waveOf.set(id, i);
      for (const e of edges) {
        expect(waveOf.get(e.source) ?? -1, `semente ${seed}`).toBeLessThan(
          waveOf.get(e.target) ?? -1,
        );
      }
      const res = await new GraphExecutionEngine(nodes, edges).execute(
        ({ dependencies, upstreamOutputs }) => {
          for (const dep of dependencies) expect(Object.hasOwn(upstreamOutputs, dep)).toBe(true);
          return true;
        },
      );
      expect(res.completedNodeIds).toHaveLength(nodes.length);
    }
  });

  it("cadeia de 10.000 nós resolve em O(V+E) sem estourar a pilha", () => {
    const nodes: StudioNode[] = Array.from({ length: 10_000 }, (_, i) => ({
      id: `n${i}`,
      type: "custom",
      position: { x: 0, y: 0 },
      state: "idle",
      data: {},
    }));
    const edges: StudioEdge[] = Array.from({ length: 9_999 }, (_, i) => ({
      id: `e${i}`,
      source: `n${i}`,
      target: `n${i + 1}`,
    }));
    const plan = buildExecutionPlan(nodes, edges);
    expect(plan.waves).toHaveLength(10_000);
    expect([plan.order[0], plan.order.at(-1)]).toEqual(["n0", "n9999"]);
  });
});
