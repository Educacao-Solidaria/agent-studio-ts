import {
  deserializePipeline,
  type PipelineExport,
  serializePipeline,
} from "../../../../src/serialization/graphSerializer.ts";
import type { NodeType, StudioEdge, StudioNode } from "./domain.ts";
import { type StudioFlowEdge, type StudioFlowNode, toFlowEdge, toFlowNode } from "./flow.ts";

const DB_NAME = "agent-studio-drafts";
const STORE = "drafts";
const LS_PREFIX = "agent-studio:draft:v1:";

export interface FlowDraftRecord {
  draftId: string;
  updatedAt: string;
  pipeline: PipelineExport;
}

export interface DraftStorage {
  load(draftId: string): Promise<FlowDraftRecord | null>;
  save(record: FlowDraftRecord): Promise<void>;
  remove(draftId: string): Promise<void>;
}

function parseDraftRecord(raw: unknown): FlowDraftRecord | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.draftId !== "string" || typeof r.updatedAt !== "string") return null;
  try {
    return {
      draftId: r.draftId,
      updatedAt: r.updatedAt,
      pipeline: deserializePipeline(JSON.stringify(r.pipeline)),
    };
  } catch {
    return null;
  }
}

const idbReq = <T>(r: IDBRequest<T>) =>
  new Promise<T>((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error ?? new Error("IndexedDB error"));
  });

/** Persistência em IndexedDB para rascunhos contínuos de fluxo por identificador. */
export class IndexedDBDraftStorage implements DraftStorage {
  private db?: Promise<IDBDatabase>;
  constructor(private readonly factory: IDBFactory = globalThis.indexedDB) {}
  private async tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => Promise<T>): Promise<T> {
    if (!this.db) {
      const req = this.factory.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE))
          req.result.createObjectStore(STORE, { keyPath: "draftId" });
      };
      this.db = idbReq(req).catch((err) => {
        this.db = undefined;
        throw err;
      });
    }
    try {
      return await fn((await this.db).transaction(STORE, mode).objectStore(STORE));
    } catch (err) {
      this.db = undefined;
      throw err;
    }
  }
  load = async (id: string) =>
    parseDraftRecord(await this.tx("readonly", (s) => idbReq<unknown>(s.get(id))));
  save = async (rec: FlowDraftRecord) =>
    void (await this.tx("readwrite", (s) => idbReq(s.put(rec))));
  remove = async (id: string) => void (await this.tx("readwrite", (s) => idbReq(s.delete(id))));
}

/** Fallback em `localStorage`/`sessionStorage` quando IndexedDB está indisponível. */
export class WebStorageDraftStorage implements DraftStorage {
  constructor(private readonly store: Pick<Storage, "getItem" | "setItem" | "removeItem">) {}
  load = async (id: string) => {
    try {
      const raw = this.store.getItem(`${LS_PREFIX}${id}`);
      return raw ? parseDraftRecord(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  };
  save = async (rec: FlowDraftRecord) =>
    this.store.setItem(`${LS_PREFIX}${rec.draftId}`, JSON.stringify(rec));
  remove = async (id: string) => this.store.removeItem(`${LS_PREFIX}${id}`);
}

/** Fallback em memória quando nenhum armazenamento do navegador está disponível. */
export class MemoryDraftStorage implements DraftStorage {
  private readonly rows = new Map<string, FlowDraftRecord>();
  load = async (id: string) => parseDraftRecord(this.rows.get(id) ?? null);
  save = async (rec: FlowDraftRecord) => void this.rows.set(rec.draftId, structuredClone(rec));
  remove = async (id: string) => void this.rows.delete(id);
}

/** Seleciona IndexedDB, `localStorage` ou memória segura conforme disponibilidade no runtime. */
export function createDefaultDraftStorage(): DraftStorage {
  if (typeof globalThis.indexedDB !== "undefined") return new IndexedDBDraftStorage();
  if (typeof globalThis.localStorage !== "undefined")
    return new WebStorageDraftStorage(globalThis.localStorage);
  return new MemoryDraftStorage();
}

/** Serializa nós e arestas do React Flow para um `FlowDraftRecord` validado. */
export function buildDraftRecord(
  draftId: string,
  nodes: readonly StudioFlowNode[],
  edges: readonly StudioFlowEdge[],
): FlowDraftRecord {
  const studioNodes: StudioNode[] = nodes.map((n) => ({
    ...{ id: n.id, type: (n.type ?? "custom") as NodeType, position: { ...n.position } },
    ...{ state: n.data.state, data: n.data.config },
  }));
  const studioEdges: StudioEdge[] = edges.map((e) => ({
    ...{ id: e.id, source: e.source, target: e.target },
    ...(e.sourceHandle && { sourceHandle: e.sourceHandle }),
    ...(e.targetHandle && { targetHandle: e.targetHandle }),
    ...(e.data?.active && { animated: true }),
  }));
  const json = serializePipeline({
    ...{ id: draftId, name: `Rascunho (${draftId})` },
    ...{ nodes: studioNodes, edges: studioEdges },
  });
  const pipeline = deserializePipeline(json);
  return { draftId, updatedAt: pipeline.updatedAt, pipeline };
}

/** Converte um registro salvo de volta para nós e arestas do React Flow. */
export const restoreDraftFlow = (record: FlowDraftRecord) => ({
  nodes: record.pipeline.nodes.map((n) => toFlowNode(n as StudioNode)),
  edges: record.pipeline.edges.map((e) => toFlowEdge(e as StudioEdge)),
});
