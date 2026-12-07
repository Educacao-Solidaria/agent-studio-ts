import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { ApiKeyVault, type VaultError } from "../../../../src/credentials/vault.ts";
import {
  createBrowserVault,
  IndexedDBVaultStorage,
  resolveGatewayApiKey,
  useVaultSnapshot,
  WebStorageVault,
} from "./browser-vault.ts";

const SECRET = "sk-or-v1-browser9876543210abcd";
const PASS = "senha-cofre-browser-2026";

function mockIdbFactory(): IDBFactory {
  const rows = new Map<string, unknown>();
  const wrap = <T>(val: () => T) => {
    const r = {
      result: undefined as T,
      error: null,
      onsuccess: null as (() => void) | null,
      onerror: null,
    };
    queueMicrotask(() => {
      r.result = val();
      r.onsuccess?.();
    });
    return r as unknown as IDBRequest<T>;
  };
  const store = {
    get: (k: string) => wrap(() => rows.get(k)),
    getAll: () => wrap(() => [...rows.values()]),
    put: (v: { id: string }) =>
      wrap(() => {
        rows.set(v.id, v);
        return v.id;
      }),
    delete: (k: string) => wrap(() => void rows.delete(k)),
    clear: () => wrap(() => rows.clear()),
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

describe("browser-vault (IndexedDB + WebStorage + Web Crypto + resolveGatewayApiKey)", () => {
  beforeEach(() => localStorage.clear());

  it("persiste apenas registro cifrado no localStorage e nunca vaza a chave bruta", async () => {
    const vault = new ApiKeyVault(new WebStorageVault(localStorage), { iterations: 100_000 });
    await vault.unlock(PASS);
    await vault.setKey("cofre/openrouter", SECRET, { provider: "openrouter" });
    const stored = Object.entries(localStorage);
    expect(stored.length).toBe(2);
    expect(JSON.stringify(stored).includes(SECRET)).toBe(false);
    expect(JSON.stringify(stored)).toContain("sk-o••••abcd");

    const reopened = await createBrowserVault({
      storage: new WebStorageVault(localStorage),
      iterations: 100_000,
    });
    expect(reopened.isUnlocked).toBe(false);
    expect(reopened.listKeys().map((k) => k.ref)).toEqual(["cofre/openrouter"]);
    await reopened.unlock(PASS);
    expect(await reopened.getKey("cofre/openrouter")).toBe(SECRET);
    await reopened.clear();
    expect(localStorage.length).toBe(0);
  });

  it("IndexedDBVaultStorage persiste verifier e entradas cifradas por origem", async () => {
    const idb = new IndexedDBVaultStorage(mockIdbFactory());
    const vault = await createBrowserVault({ storage: idb, iterations: 100_000 });
    await vault.unlock(PASS);
    await vault.setKey("cofre/rag", SECRET);
    const reloaded = await createBrowserVault({ storage: idb, iterations: 100_000 });
    expect(reloaded.listKeys().length).toBe(1);
    await reloaded.unlock(PASS);
    expect(await reloaded.getKey("cofre/rag")).toBe(SECRET);
    await reloaded.deleteKey("cofre/rag");
    await reloaded.clear();
    expect(await idb.loadAll()).toEqual([]);
  });

  it("resolveGatewayApiKey e useVaultSnapshot protegem contra vazamento", async () => {
    const vault = await createBrowserVault({ iterations: 100_000 });
    const { result } = renderHook(() => useVaultSnapshot(vault));
    await vault.unlock(PASS);
    await vault.setKey("cofre/openrouter", SECRET);
    await waitFor(() => expect(result.current.unlocked).toBe(true));
    expect(JSON.stringify(result.current).includes(SECRET)).toBe(false);
    expect(await resolveGatewayApiKey(vault, "  ")).toBeUndefined();
    expect(await resolveGatewayApiKey(vault, "cofre/openrouter")).toBe(SECRET);
    await expect(resolveGatewayApiKey(vault, SECRET)).rejects.toMatchObject({
      code: "invalid_input",
    } satisfies Partial<VaultError>);
    vault.lock();
    await waitFor(() => expect(result.current.unlocked).toBe(false));
  });
});
