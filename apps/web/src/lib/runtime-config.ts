export type RuntimeEnvironment = "development" | "staging" | "production";

export type RuntimeConfig = {
  gatewayUrl: string;
  ragUrl: string;
  defaultModel: string;
  environment: RuntimeEnvironment;
  enableTelemetry: boolean;
};

declare global {
  interface Window {
    __AGENT_STUDIO_CONFIG__?: Record<string, unknown>;
  }
}

export const DEFAULT_RUNTIME_CONFIG: RuntimeConfig = {
  gatewayUrl: "",
  ragUrl: "",
  defaultModel: "openrouter/auto",
  environment: "production",
  enableTelemetry: true,
};

const CTRL_RE = /[\p{Cc}\p{Cf}]/gu;
const UNSAFE_SCHEME_RE = /^\s*(?:javascript|data|vbscript|file):/i;
const ENVS: readonly RuntimeEnvironment[] = ["development", "staging", "production"];

/** Valida e sanitiza URL de runtime (aceita caminho relativo `/...` ou `http:`/`https:` sem credenciais). */
export function sanitizeRuntimeUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.replace(CTRL_RE, "").trim();
  if (!cleaned) return "";
  if (UNSAFE_SCHEME_RE.test(cleaned) || cleaned.startsWith("//")) return undefined;
  if (cleaned.startsWith("/")) return cleaned;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    if (parsed.username || parsed.password) return undefined;
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return undefined;
  }
}

function parseBool(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const norm = value.trim().toLowerCase();
    if (norm === "true" || norm === "1") return true;
    if (norm === "false" || norm === "0") return false;
  }
  return undefined;
}

function parseEnvName(value: unknown): RuntimeEnvironment | undefined {
  if (typeof value !== "string") return undefined;
  const norm = value.trim().toLowerCase() as RuntimeEnvironment;
  return ENVS.includes(norm) ? norm : undefined;
}

function parseText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.replace(CTRL_RE, "").trim();
  return cleaned || undefined;
}

/** Resolve configurações com precedência: `window.__AGENT_STUDIO_CONFIG__` > `env` > defaults seguros. */
export function parseRuntimeConfig(
  winConfig: Record<string, unknown> = {},
  env: Record<string, unknown> = {},
): RuntimeConfig {
  const gatewayUrl =
    sanitizeRuntimeUrl(winConfig.gatewayUrl) ??
    sanitizeRuntimeUrl(env.VITE_GATEWAY_URL) ??
    DEFAULT_RUNTIME_CONFIG.gatewayUrl;
  const ragUrl =
    sanitizeRuntimeUrl(winConfig.ragUrl) ??
    sanitizeRuntimeUrl(env.VITE_RAG_URL) ??
    DEFAULT_RUNTIME_CONFIG.ragUrl;
  const defaultModel =
    parseText(winConfig.defaultModel) ??
    parseText(env.VITE_DEFAULT_MODEL) ??
    DEFAULT_RUNTIME_CONFIG.defaultModel;
  const environment =
    parseEnvName(winConfig.environment) ??
    parseEnvName(env.VITE_ENVIRONMENT) ??
    DEFAULT_RUNTIME_CONFIG.environment;
  const enableTelemetry =
    parseBool(winConfig.enableTelemetry) ??
    parseBool(env.VITE_ENABLE_TELEMETRY) ??
    DEFAULT_RUNTIME_CONFIG.enableTelemetry;

  return { gatewayUrl, ragUrl, defaultModel, environment, enableTelemetry };
}

/** Lê a configuração de runtime injetada em `window.__AGENT_STUDIO_CONFIG__` com fallback para `import.meta.env`. */
export function getRuntimeConfig(): RuntimeConfig {
  const win = typeof window !== "undefined" ? window.__AGENT_STUDIO_CONFIG__ : undefined;
  const env = (import.meta as { env?: Record<string, unknown> }).env ?? {};
  return parseRuntimeConfig(win ?? {}, env);
}

/** Serializa um arquivo `/env.js` externo seguro para CSP (`script-src 'self'`). */
export function renderEnvJs(config: Partial<RuntimeConfig>): string {
  const safe = parseRuntimeConfig(config as Record<string, unknown>);
  const json = JSON.stringify(safe).replace(/</g, "\\u003c");
  return `window.__AGENT_STUDIO_CONFIG__ = ${json};\n`;
}
