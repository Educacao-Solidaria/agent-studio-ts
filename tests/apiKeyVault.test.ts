import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiKeyVault, isValidKeyRef, maskSecret, MemoryVaultStorage, VaultError } from '../src/credentials/vault.ts';

const SECRET = 'sk-or-v1-abc123def456ghi789jkl012';
const PASS = 'mestrado-seguro-2026';

test('maskSecret e isValidKeyRef protegem contra vazamento de chave bruta', () => {
  assert.equal(maskSecret(SECRET), 'sk-o••••l012');
  assert.equal(maskSecret('curta'), '[chave protegida]');
  assert.equal(isValidKeyRef('cofre/openrouter'), true);
  assert.equal(isValidKeyRef(SECRET), false);
  assert.equal(isValidKeyRef('Bearer token_secreto_123456'), false);
});

test('ApiKeyVault: criptografa AES-GCM, valida senha mestra, detecta adulteracao e rotaciona senha', async () => {
  const storage = new MemoryVaultStorage();
  const vault = new ApiKeyVault(storage, { iterations: 100_000, now: () => 5000 });

  await assert.rejects(() => vault.unlock('curta'), (e: VaultError) => e.code === 'invalid_input');
  await assert.rejects(() => vault.setKey('cofre/openrouter', SECRET), (e: VaultError) => e.code === 'locked');

  await vault.unlock(PASS);
  const meta = await vault.setKey('cofre/openrouter', SECRET, { provider: 'openrouter', label: 'OpenRouter Prod' });
  assert.equal(meta.maskedPreview, 'sk-o••••l012');
  assert.equal(JSON.stringify(storage.loadAll()).includes(SECRET), false);
  assert.equal(JSON.stringify(vault).includes(SECRET), false);
  assert.equal(await vault.getKey('cofre/openrouter'), SECRET);

  // Trocar ciphertext para outra ref falha por AAD mismatch (integridade AES-GCM).
  const rec = storage.loadAll()[0]!;
  storage.save({ ...rec, ref: 'cofre/clonada' });
  await assert.rejects(() => vault.getKey('cofre/clonada'), (e: VaultError) => e.code === 'corrupted');
  storage.remove('cofre/clonada');

  vault.lock();
  assert.equal(vault.listKeys().length, 1);
  assert.equal(vault.listKeys()[0]?.maskedPreview, 'sk-o••••l012');
  await assert.rejects(() => vault.getKey('cofre/openrouter'), (e: VaultError) => e.code === 'locked');
  await assert.rejects(() => vault.unlock('senha-errada-123'), (e: VaultError) => e.code === 'wrong_passphrase');

  await vault.rotatePassphrase(PASS, 'nova-senha-super-2026');
  vault.lock();
  await vault.unlock('nova-senha-super-2026');
  assert.equal(await vault.getKey('cofre/openrouter'), SECRET);
  await vault.deleteKey('cofre/openrouter');
  assert.equal(vault.hasKey('cofre/openrouter'), false);
  await vault.clear();
  assert.equal(storage.loadCheck(), null);
});
