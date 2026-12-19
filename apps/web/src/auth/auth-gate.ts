export const AUTH_SESSION_KEY = "agent-studio:auth:v1";

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

export type StudioAuthConfig = {
  enabled: boolean;
  username: string;
  passwordHash: string;
};

export type StudioAuthEnv = {
  VITE_STUDIO_AUTH_USER?: string;
  VITE_STUDIO_AUTH_HASH?: string;
};

type AuthSessionRecord = {
  username: string;
  hash: string;
};

export function parseAuthConfig(env: StudioAuthEnv = {}): StudioAuthConfig {
  const passwordHash = env.VITE_STUDIO_AUTH_HASH?.trim().toLowerCase() ?? "";
  const username = env.VITE_STUDIO_AUTH_USER?.trim() || "admin";
  return {
    enabled: SHA256_HEX_RE.test(passwordHash),
    username,
    passwordHash,
  };
}

export async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function constantTimeEqual(a: string, b: string): boolean {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  const maxLen = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < left.length ? left.charCodeAt(i) : 0;
    const cb = i < right.length ? right.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

export async function verifyCredentials(
  username: string,
  password: string,
  config: StudioAuthConfig,
): Promise<boolean> {
  if (!config.enabled) return false;
  const userMatches = constantTimeEqual(username.trim(), config.username);
  const passwordDigest = await sha256Hex(password);
  const passMatches = constantTimeEqual(passwordDigest, config.passwordHash);
  return userMatches && passMatches;
}

function getDefaultStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined {
  try {
    return typeof globalThis.sessionStorage !== "undefined" ? globalThis.sessionStorage : undefined;
  } catch {
    return undefined;
  }
}

export function readAuthSession(
  config: StudioAuthConfig,
  storage: Pick<Storage, "getItem"> | undefined = getDefaultStorage(),
): string | null {
  if (!config.enabled || !storage) return null;
  try {
    const raw = storage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSessionRecord>;
    if (typeof parsed.username !== "string" || typeof parsed.hash !== "string") return null;
    if (!constantTimeEqual(parsed.username, config.username)) return null;
    if (!constantTimeEqual(parsed.hash, config.passwordHash)) return null;
    return parsed.username;
  } catch {
    return null;
  }
}

export function writeAuthSession(
  config: StudioAuthConfig,
  storage: Pick<Storage, "setItem"> | undefined = getDefaultStorage(),
): void {
  if (!config.enabled || !storage) return;
  try {
    const payload: AuthSessionRecord = {
      username: config.username,
      hash: config.passwordHash,
    };
    storage.setItem(AUTH_SESSION_KEY, JSON.stringify(payload));
  } catch {
    /* Ignora falha de armazenamento (ex.: navegação privada restrita). */
  }
}

export function clearAuthSession(
  storage: Pick<Storage, "removeItem"> | undefined = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(AUTH_SESSION_KEY);
  } catch {
    /* Ignora falha de armazenamento. */
  }
}
