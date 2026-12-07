import { useSyncExternalStore } from "react";
import {
  ApiKeyVault,
  type EncryptedVaultRecord,
  isValidKeyRef,
  MemoryVaultStorage,
  type VaultCheckRecord,
  VaultError,
  type VaultStorage,
} from "../../../../src/credentials/vault.ts";
import { redactor } from "../lib/redact.ts";

const PREFIX = "agent-studio:vault:v1:";
const CHECK_KEY = `${PREFIX}__check__`;
const STORE = "records";
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isEntry = (v: unknown): v is EncryptedVaultRecord =>
  isObj(v) &&
  v.v === 1 &&
  typeof v.ref === "string" &&
  typeof v.iv === "string" &&
  typeof v.ciphertext === "string";
const isCheck = (v: unknown): v is VaultCheckRecord =>
  isObj(v) && v.v === 1 && typeof v.salt === "string" && typeof v.verifier === "string";

/** Persistência segura em `localStorage`/`sessionStorage` contendo apenas registros cifrados. */
export class WebStorageVault implements VaultStorage {
  constructor(
    private readonly store: Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">,
  ) {}
  loadCheck(): VaultCheckRecord | null {
    try {
      const p = JSON.parse(this.store.getItem(CHECK_KEY) ?? "null") as unknown;
      return isCheck(p) ? p : null;
    } catch {
      return null;
    }
  }
  saveCheck(check: VaultCheckRecord) {
    this.store.setItem(CHECK_KEY, JSON.stringify(check));
  }
  loadAll(): EncryptedVaultRecord[] {
    const out: EncryptedVaultRecord[] = [];
    for (let i = 0; i < this.store.length; i++) {
      const k = this.store.key(i);
      if (!k?.startsWith(`${PREFIX}entry:`)) continue;
      try {
        const p = JSON.parse(this.store.getItem(k) ?? "") as unknown;
        if (isEntry(p)) out.push(p);
      } catch {
        /* Ignora entrada corrompida sem comprometer o cofre. */
      }
    }
    return out;
  }
  save(rec: EncryptedVaultRecord) {
    this.store.setItem(`${PREFIX}entry:${rec.ref}`, JSON.stringify(rec));
  }
  remove(ref: string) {
    this.store.removeItem(`${PREFIX}entry:${ref}`);
  }
  clear() {
    for (let i = this.store.length - 1; i >= 0; i--) {
      const k = this.store.key(i);
      if (k?.startsWith(PREFIX)) this.store.removeItem(k);
    }
  }
}

const idbReq = <T>(r: IDBRequest<T>) =>
  new Promise<T>((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error ?? new Error("IndexedDB error"));
  });

/** Persistência em IndexedDB isolada por origem para registros AES-GCM do cofre. */
export class IndexedDBVaultStorage implements VaultStorage {
  private db?: Promise<IDBDatabase>;
  constructor(private readonly factory: IDBFactory = globalThis.indexedDB) {}
  private async tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => Promise<T>): Promise<T> {
    if (!this.db) {
      const r = this.factory.open("agent-studio-vault", 1);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains(STORE))
          r.result.createObjectStore(STORE, { keyPath: "id" });
      };
      this.db = idbReq(r);
    }
    return fn((await this.db).transaction(STORE, mode).objectStore(STORE));
  }
  async loadCheck() {
    const row = await this.tx("readonly", (s) =>
      idbReq<{ data: unknown } | undefined>(s.get("__check__")),
    );
    return isCheck(row?.data) ? row.data : null;
  }
  async saveCheck(check: VaultCheckRecord) {
    await this.tx("readwrite", (s) => idbReq(s.put({ id: "__check__", data: check })));
  }
  async loadAll() {
    const rows = await this.tx("readonly", (s) =>
      idbReq<Array<{ id: string; data: unknown }>>(s.getAll()),
    );
    return rows
      .filter((r) => r.id.startsWith("entry:") && isEntry(r.data))
      .map((r) => r.data as EncryptedVaultRecord);
  }
  async save(rec: EncryptedVaultRecord) {
    await this.tx("readwrite", (s) => idbReq(s.put({ id: `entry:${rec.ref}`, data: rec })));
  }
  async remove(ref: string) {
    await this.tx("readwrite", (s) => idbReq(s.delete(`entry:${ref}`)));
  }
  async clear() {
    await this.tx("readwrite", (s) => idbReq(s.clear()));
  }
}

/** Cria o cofre escolhendo IndexedDB, `localStorage` ou memória segura conforme disponibilidade. */
export async function createBrowserVault(
  options: { iterations?: number; storage?: VaultStorage } = {},
): Promise<ApiKeyVault> {
  let storage = options.storage;
  if (!storage && typeof globalThis.indexedDB !== "undefined") {
    try {
      const idb = new IndexedDBVaultStorage(globalThis.indexedDB);
      await idb.loadCheck();
      storage = idb;
    } catch {
      storage = undefined;
    }
  }
  if (!storage)
    storage =
      typeof globalThis.localStorage !== "undefined"
        ? new WebStorageVault(globalThis.localStorage)
        : new MemoryVaultStorage();
  const vault = new ApiKeyVault(storage, { iterations: options.iterations });
  await vault.init();
  return vault;
}

/** Resolve `GatewayNodeConfig.apiKeyRef` sem aceitar chaves brutas coladas na config. */
export async function resolveGatewayApiKey(
  vault: ApiKeyVault,
  apiKeyRef?: string,
): Promise<string | undefined> {
  const ref = apiKeyRef?.trim();
  if (!ref) return undefined;
  const { redact, count } = redactor();
  if (!isValidKeyRef(ref) || redact(ref) !== ref || count() > 0) {
    throw new VaultError(
      "invalid_input",
      "Referência inválida: armazene o segredo no cofre e informe apenas a referência.",
    );
  }
  return vault.getKey(ref);
}

/** Assina reativamente o estado público (`unlocked` + metadados mascarados) do cofre no React. */
export function useVaultSnapshot(vault: ApiKeyVault) {
  return useSyncExternalStore(vault.subscribe, vault.snapshot, vault.snapshot);
}
