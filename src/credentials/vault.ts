export const DEFAULT_PBKDF2_ITERATIONS = 310_000;
export const MIN_PBKDF2_ITERATIONS = 100_000;
const CHECK_TEXT = 'agent-studio-vault-v1';
const CHECK_AAD = '__vault__';
const REF_RE = /^[a-zA-Z0-9._:/-]{1,128}$/;
const SECRET_RE = /^(?:sk-|bearer\s+)|\bsk-[\w-]{20,}/i;

export type VaultErrorCode = 'locked' | 'wrong_passphrase' | 'not_found' | 'corrupted' | 'invalid_input' | 'unsupported';
export class VaultError extends Error {
  public readonly code: VaultErrorCode;
  constructor(code: VaultErrorCode, message: string) {
    super(message);
    this.name = 'VaultError';
    this.code = code;
  }
}

export interface VaultEntryMeta { ref: string; provider: string; label: string; maskedPreview: string; createdAt: number; updatedAt: number; }
export interface EncryptedVaultRecord extends VaultEntryMeta { v: 1; iv: string; ciphertext: string; }
export interface VaultCheckRecord { v: 1; salt: string; iterations: number; iv: string; verifier: string; }
export interface VaultSnapshot { unlocked: boolean; entries: readonly VaultEntryMeta[]; }
export interface VaultStorage {
  loadCheck(): Promise<VaultCheckRecord | null> | VaultCheckRecord | null;
  saveCheck(check: VaultCheckRecord): Promise<void> | void;
  loadAll(): Promise<EncryptedVaultRecord[]> | EncryptedVaultRecord[];
  save(record: EncryptedVaultRecord): Promise<void> | void;
  remove(ref: string): Promise<void> | void;
  clear(): Promise<void> | void;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
const toBuf = (u8: Uint8Array): ArrayBuffer => { const c = new Uint8Array(u8.byteLength); c.set(u8); return c.buffer; };
const toB64 = (buf: ArrayBuffer | Uint8Array): string => btoa(String.fromCharCode(...(buf instanceof Uint8Array ? buf : new Uint8Array(buf))));
const fromB64 = (b64: string): ArrayBuffer => {
  try { return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer; }
  catch { throw new VaultError('corrupted', 'Dados criptografados inválidos.'); }
};

export const maskSecret = (secret: string): string => {
  const t = secret.trim();
  return t.length >= 12 ? `${t.slice(0, 4)}••••${t.slice(-4)}` : '[chave protegida]';
};
export const isValidKeyRef = (ref: string): boolean => REF_RE.test(ref) && !SECRET_RE.test(ref);

export class MemoryVaultStorage implements VaultStorage {
  private check: VaultCheckRecord | null = null;
  private readonly records = new Map<string, EncryptedVaultRecord>();
  loadCheck = () => this.check;
  saveCheck = (c: VaultCheckRecord) => void (this.check = c);
  loadAll = () => [...this.records.values()];
  save = (r: EncryptedVaultRecord) => void this.records.set(r.ref, r);
  remove = (ref: string) => void this.records.delete(ref);
  clear = () => { this.check = null; this.records.clear(); };
}

const toMeta = (r: EncryptedVaultRecord): VaultEntryMeta => ({
  ref: r.ref, provider: r.provider, label: r.label, maskedPreview: r.maskedPreview, createdAt: r.createdAt, updatedAt: r.updatedAt,
});

/** Gerenciador local de chaves de API com Web Crypto AES-GCM 256 + PBKDF2-SHA256. */
export class ApiKeyVault {
  private readonly storage: VaultStorage;
  private readonly cryptoApi: Crypto;
  private readonly now: () => number;
  private readonly iterations: number;
  private readonly listeners = new Set<() => void>();
  private key?: CryptoKey;
  private entries = new Map<string, VaultEntryMeta>();
  private current: VaultSnapshot = { unlocked: false, entries: [] };

  constructor(storage: VaultStorage = new MemoryVaultStorage(), opts: { crypto?: Crypto; now?: () => number; iterations?: number } = {}) {
    const cryptoApi = opts.crypto ?? globalThis.crypto;
    if (!cryptoApi?.subtle || !cryptoApi?.getRandomValues) throw new VaultError('unsupported', 'Web Crypto API indisponível neste ambiente.');
    const iters = opts.iterations ?? DEFAULT_PBKDF2_ITERATIONS;
    if (!Number.isSafeInteger(iters) || iters < MIN_PBKDF2_ITERATIONS) throw new VaultError('invalid_input', `Iterações PBKDF2 abaixo do mínimo (${MIN_PBKDF2_ITERATIONS}).`);
    this.storage = storage; this.cryptoApi = cryptoApi; this.now = opts.now ?? Date.now; this.iterations = iters;
  }

  public get isUnlocked(): boolean { return Boolean(this.key); }
  public snapshot = (): VaultSnapshot => this.current;
  public subscribe = (fn: () => void): (() => void) => (this.listeners.add(fn), () => this.listeners.delete(fn));
  public listKeys = (): readonly VaultEntryMeta[] => this.current.entries;
  public hasKey = (ref: string): boolean => this.entries.has(ref);
  public toJSON = () => ({ unlocked: this.isUnlocked, count: this.entries.size });

  public async init(): Promise<void> { await this.reloadMeta(); this.emit(); }

  public async unlock(passphrase: string): Promise<void> {
    if (!passphrase || passphrase.length < 8) throw new VaultError('invalid_input', 'A senha mestra deve ter ao menos 8 caracteres.');
    const check = await this.storage.loadCheck();
    if (!check) {
      const created = await this.createMasterKey(passphrase);
      await this.storage.saveCheck(created.check);
      this.key = created.key;
    } else {
      const key = await this.deriveKey(passphrase, fromB64(check.salt), check.iterations);
      const plain = await this.decryptText(key, check.iv, check.verifier, CHECK_AAD, 'wrong_passphrase');
      if (plain !== CHECK_TEXT) throw new VaultError('wrong_passphrase', 'Senha mestra incorreta.');
      this.key = key;
    }
    await this.reloadMeta();
    this.emit();
  }

  public lock(): void { this.key = undefined; this.emit(); }

  public async setKey(ref: string, secret: string, meta: { provider?: string; label?: string } = {}): Promise<VaultEntryMeta> {
    const key = this.requireKey();
    if (!isValidKeyRef(ref)) throw new VaultError('invalid_input', 'Referência inválida (não cole a chave bruta aqui).');
    if (!secret.trim()) throw new VaultError('invalid_input', 'A chave secreta não pode ser vazia.');
    const prev = this.entries.get(ref);
    const ts = this.now();
    const { iv, ciphertext } = await this.encryptText(key, secret, `v1:${ref}`);
    const record: EncryptedVaultRecord = {
      v: 1, ref, provider: meta.provider?.trim() || prev?.provider || 'openrouter', label: meta.label?.trim() || prev?.label || ref,
      maskedPreview: maskSecret(secret), createdAt: prev?.createdAt ?? ts, updatedAt: ts, iv, ciphertext,
    };
    await this.storage.save(record);
    const safe = toMeta(record);
    this.entries.set(ref, safe);
    this.emit();
    return safe;
  }

  public async getKey(ref: string): Promise<string> {
    const key = this.requireKey();
    const rec = (await this.storage.loadAll()).find((r) => r.ref === ref);
    if (!rec) throw new VaultError('not_found', `Chave '${ref}' não encontrada no cofre.`);
    return this.decryptText(key, rec.iv, rec.ciphertext, `v1:${rec.ref}`, 'corrupted');
  }

  public async deleteKey(ref: string): Promise<void> { this.requireKey(); await this.storage.remove(ref); this.entries.delete(ref); this.emit(); }
  public async clear(): Promise<void> { this.key = undefined; this.entries.clear(); await this.storage.clear(); this.emit(); }

  public async rotatePassphrase(oldPassphrase: string, newPassphrase: string): Promise<void> {
    if (!newPassphrase || newPassphrase.length < 8) throw new VaultError('invalid_input', 'A nova senha mestra deve ter ao menos 8 caracteres.');
    await this.unlock(oldPassphrase);
    const oldKey = this.requireKey();
    const records = await this.storage.loadAll();
    const decrypted = await Promise.all(records.map(async (r) => ({ rec: r, secret: await this.decryptText(oldKey, r.iv, r.ciphertext, `v1:${r.ref}`, 'corrupted') })));
    const next = await this.createMasterKey(newPassphrase);
    const rotated = await Promise.all(decrypted.map(async ({ rec, secret }) => ({ ...rec, ...(await this.encryptText(next.key, secret, `v1:${rec.ref}`)), updatedAt: this.now() })));
    await this.storage.saveCheck(next.check);
    for (const r of rotated) await this.storage.save(r);
    this.key = next.key;
    await this.reloadMeta();
    this.emit();
  }

  private async createMasterKey(passphrase: string): Promise<{ key: CryptoKey; check: VaultCheckRecord }> {
    const salt = this.cryptoApi.getRandomValues(new Uint8Array(16));
    const key = await this.deriveKey(passphrase, toBuf(salt), this.iterations);
    const { iv, ciphertext } = await this.encryptText(key, CHECK_TEXT, CHECK_AAD);
    return { key, check: { v: 1, salt: toB64(salt), iterations: this.iterations, iv, verifier: ciphertext } };
  }

  private requireKey(): CryptoKey {
    if (!this.key) throw new VaultError('locked', 'Cofre bloqueado: desbloqueie com a senha mestra.');
    return this.key;
  }

  private async deriveKey(passphrase: string, salt: ArrayBuffer, iterations: number): Promise<CryptoKey> {
    const base = await this.cryptoApi.subtle.importKey('raw', toBuf(enc.encode(passphrase)), 'PBKDF2', false, ['deriveKey']);
    return this.cryptoApi.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  private async encryptText(key: CryptoKey, plaintext: string, aad: string): Promise<{ iv: string; ciphertext: string }> {
    const iv = this.cryptoApi.getRandomValues(new Uint8Array(12));
    const buf = await this.cryptoApi.subtle.encrypt({ name: 'AES-GCM', iv: toBuf(iv), additionalData: toBuf(enc.encode(aad)) }, key, toBuf(enc.encode(plaintext)));
    return { iv: toB64(iv), ciphertext: toB64(buf) };
  }

  private async decryptText(key: CryptoKey, ivB64: string, ctB64: string, aad: string, onFail: VaultErrorCode): Promise<string> {
    try {
      const buf = await this.cryptoApi.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(ivB64), additionalData: toBuf(enc.encode(aad)) }, key, fromB64(ctB64));
      return dec.decode(buf);
    } catch {
      throw new VaultError(onFail, onFail === 'wrong_passphrase' ? 'Senha mestra incorreta.' : 'Registro criptografado corrompido ou adulterado.');
    }
  }

  private async reloadMeta(): Promise<void> { this.entries = new Map((await this.storage.loadAll()).map((r) => [r.ref, toMeta(r)])); }
  private emit(): void {
    this.current = { unlocked: Boolean(this.key), entries: [...this.entries.values()].sort((a, b) => a.ref.localeCompare(b.ref)) };
    for (const l of this.listeners) l();
  }
}
