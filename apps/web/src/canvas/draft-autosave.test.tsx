import { act, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { renderFlowInstance } from "../test/flow.tsx";
import type { StudioNode } from "./domain.ts";
import {
  buildDraftRecord,
  type DraftStorage,
  IndexedDBDraftStorage,
  MemoryDraftStorage,
  restoreDraftFlow,
  WebStorageDraftStorage,
} from "./draft-storage.ts";
import { toFlowNode } from "./flow.ts";
import { sampleEdges, sampleNodes } from "./sample-flow.ts";
import { StudioCanvas } from "./studio-canvas.tsx";

function mockIdbFactory(): IDBFactory {
  const rows = new Map<string, unknown>();
  const wrap = <T,>(fn: () => T) => {
    const r = {
      result: undefined as T,
      error: null,
      onsuccess: null as (() => void) | null,
      onerror: null,
    };
    queueMicrotask(() => {
      r.result = fn();
      r.onsuccess?.();
    });
    return r as unknown as IDBRequest<T>;
  };
  const store = {
    get: (k: string) => wrap(() => rows.get(k)),
    put: (v: { draftId: string }) =>
      wrap(() => {
        rows.set(v.draftId, v);
        return v.draftId;
      }),
    delete: (k: string) => wrap(() => void rows.delete(k)),
  };
  const db = {
    objectStoreNames: { contains: () => true },
    transaction: () => ({ objectStore: () => store }),
  };
  return {
    open: () => {
      const r = {
        result: db,
        onupgradeneeded: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
        onerror: null,
      };
      queueMicrotask(() => {
        r.onupgradeneeded?.();
        r.onsuccess?.();
      });
      return r as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;
}

const mount = (draftStorage: DraftStorage, draftId: string, autoSaveDelayMs = 20) => {
  const props = {
    initialNodes: sampleNodes,
    initialEdges: sampleEdges,
    draftId,
    draftStorage,
    autoSaveDelayMs,
  };
  return renderFlowInstance(<StudioCanvas {...props} />);
};

describe("canvas/draft-autosave", () => {
  beforeEach(() => localStorage.clear());

  it("IndexedDBDraftStorage e fallbacks persistem, validam subgrafos e ignoram dados corrompidos", async () => {
    const idb = new IndexedDBDraftStorage(mockIdbFactory());
    const sub: StudioNode = {
      id: "mod-1",
      type: "custom",
      position: { x: 40, y: 60 },
      state: "running",
      data: {
        label: "Módulo",
        subgraph: {
          id: "mod-1",
          name: "Módulo",
          nodes: [{ id: "p", type: "prompt", position: { x: 0, y: 0 } }],
        },
      },
    };
    await idb.save(buildDraftRecord("d1", [toFlowNode(sub)], []));
    const loaded = await idb.load("d1");
    if (!loaded) throw new Error("expected loaded draft");
    expect(loaded.pipeline.nodes[0]?.state).toBe("idle");
    expect(restoreDraftFlow(loaded).nodes[0]?.data.config).toMatchObject({ label: "Módulo" });
    await idb.remove("d1");
    expect(await idb.load("d1")).toBeNull();
    localStorage.setItem("agent-studio:draft:v1:corrupted", "{bad");
    expect(await new WebStorageDraftStorage(localStorage).load("corrupted")).toBeNull();
  });

  it("salva com debounce e pagehide, e recupera rascunho transparente ao reabrir o canvas", async () => {
    const idb = new IndexedDBDraftStorage(mockIdbFactory());
    const setModel = (inst: ReturnType<typeof mount>, model: string) =>
      act(() =>
        inst.flow.current.setNodes((ns) =>
          ns.map((n) =>
            n.id === "gateway" ? { ...n, data: { ...n.data, config: { model } } } : n,
          ),
        ),
      );

    const first = mount(idb, "studio-test", 20);
    setModel(first, "gpt-4o-mini");
    await waitFor(() => expect(screen.getByText("Rascunho salvo")).toBeDefined());
    first.unmount();

    const mid = mount(idb, "studio-test", 5000);
    await waitFor(() => expect(screen.getByText("Rascunho recuperado")).toBeDefined());
    setModel(mid, "claude-3-7");
    act(() => void window.dispatchEvent(new Event("pagehide")));
    await waitFor(() => expect(screen.getByText("Rascunho salvo")).toBeDefined());
    mid.unmount();

    const reopened = mount(idb, "studio-test", 20);
    await waitFor(() => expect(screen.getByText("Rascunho recuperado")).toBeDefined());
    expect(reopened.flow.current.getNode("gateway")?.data.config).toEqual({ model: "claude-3-7" });
  });

  it("trata falha de gravação sem quebrar o canvas e mantém estado funcional", async () => {
    const mem = new MemoryDraftStorage();
    const flaky: DraftStorage = {
      load: (id) => mem.load(id),
      save: async () => {
        throw new Error("QuotaExceededError");
      },
      remove: (id) => mem.remove(id),
    };
    const { flow } = mount(flaky, "err-test", 15);
    act(() => flow.current.setEdges([]));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("QuotaExceededError");
  });
});
