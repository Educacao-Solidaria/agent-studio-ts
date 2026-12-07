import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  buildDraftRecord,
  createDefaultDraftStorage,
  type DraftStorage,
  restoreDraftFlow,
} from "./draft-storage.ts";
import type { StudioFlowEdge, StudioFlowNode } from "./flow.ts";
import { sameGraph } from "./use-flow-history.ts";

export type AutoSaveStatus = "idle" | "saving" | "saved" | "recovered" | "error";

export interface UseFlowAutoSaveOptions {
  draftId?: string;
  storage?: DraftStorage;
  delayMs?: number;
  nodes: StudioFlowNode[];
  edges: StudioFlowEdge[];
  onRestore: (nodes: StudioFlowNode[], edges: StudioFlowEdge[]) => void;
}

/**
 * Salvamento automático contínuo e debounced de rascunhos no IndexedDB (com recuperação ao abrir
 * a aba e flush ao ocultar/fechar a página). Ignora arrastes em andamento e erros sem travar o canvas.
 */
export function useFlowAutoSave({
  draftId,
  storage,
  delayMs = 600,
  nodes,
  edges,
  onRestore,
}: UseFlowAutoSaveOptions) {
  const [status, setStatus] = useState<AutoSaveStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const storeRef = useRef<DraftStorage | null>(storage ?? null);
  const latest = useRef({ nodes, edges });
  const baseline = useRef({ nodes, edges });
  const dirtySinceMount = useRef(false);
  const ready = useRef(!draftId);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onRestoreRef = useRef(onRestore);

  useLayoutEffect(() => {
    if (storage) storeRef.current = storage;
    latest.current = { nodes, edges };
    onRestoreRef.current = onRestore;
  });

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const getStore = useCallback(() => (storeRef.current ??= createDefaultDraftStorage()), []);

  const report = useCallback((next: AutoSaveStatus, err: string | null = null) => {
    if (!mounted.current) return;
    setError(err);
    setStatus(next);
  }, []);

  const persist = useCallback(
    async (snap = latest.current) => {
      if (!draftId) return;
      clearTimer();
      if (mounted.current) setStatus("saving");
      try {
        await getStore().save(buildDraftRecord(draftId, snap.nodes, snap.edges));
        baseline.current = snap;
        report("saved");
      } catch (err) {
        report(
          "error",
          err instanceof Error ? err.message : "Falha ao salvar rascunho localmente.",
        );
      }
    },
    [clearTimer, draftId, getStore, report],
  );

  useEffect(() => {
    if (!draftId) {
      ready.current = true;
      return;
    }
    let cancelled = false;
    ready.current = false;
    dirtySinceMount.current = false;
    (async () => {
      try {
        const saved = await getStore().load(draftId);
        if (cancelled || !saved || dirtySinceMount.current) return;
        const restored = restoreDraftFlow(saved);
        baseline.current = restored;
        onRestoreRef.current(restored.nodes, restored.edges);
        report("recovered");
      } catch {
        /* Rascunho ilegível ou storage indisponível não bloqueia o canvas inicial. */
      } finally {
        if (!cancelled) {
          ready.current = true;
          if (dirtySinceMount.current) void persist(latest.current);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [draftId, getStore, persist, report]);

  const dragging = nodes.some((n) => n.dragging);
  useEffect(() => {
    if (!draftId || dragging) return;
    if (sameGraph(baseline.current, { nodes, edges })) return clearTimer();
    dirtySinceMount.current = true;
    if (!ready.current) return;
    clearTimer();
    timer.current = setTimeout(() => void persist(latest.current), delayMs);
    return clearTimer;
  }, [clearTimer, draftId, nodes, edges, dragging, delayMs, persist]);

  useEffect(() => {
    mounted.current = true;
    if (!draftId) {
      return () => {
        mounted.current = false;
      };
    }
    const flushIfDirty = () => {
      if (ready.current && !sameGraph(baseline.current, latest.current))
        void persist(latest.current);
    };
    const onVisibility = () => document.visibilityState === "hidden" && flushIfDirty();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flushIfDirty);
    return () => {
      mounted.current = false;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flushIfDirty);
      flushIfDirty();
    };
  }, [draftId, persist]);

  const clearDraft = useCallback(async () => {
    if (!draftId) return;
    clearTimer();
    try {
      await getStore().remove(draftId);
      baseline.current = latest.current;
      report("idle");
    } catch (err) {
      report("error", err instanceof Error ? err.message : "Falha ao remover rascunho.");
    }
  }, [clearTimer, draftId, getStore, report]);

  return { status, error, flush: () => persist(latest.current), clearDraft };
}
