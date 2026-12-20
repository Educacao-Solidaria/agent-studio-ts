import type { ChatArtifact } from "./artifacts.ts";

export type RunKind = "frontend" | "backend" | "http";

export type SandboxFile = {
  filename: string;
  lang: string;
  code: string;
};

export type PreviewResult = {
  id: string;
  url: string;
  warnings: string[];
};

export type HttpResponseSnapshot = {
  status: number;
  statusText: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
  truncated?: boolean;
};

export type BackendExecResult = {
  ok: boolean;
  exitCode: number;
  timedOut: boolean;
  runtime: string;
  durationMs: number;
  stdout: string;
  stderr: string;
  httpResponse?: HttpResponseSnapshot;
};

export type HttpRequestSpec = {
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  body?: string;
};

const DOM_CUE =
  /\b(?:document|window|HTMLElement|HTMLDialogElement|HTMLOutputElement|addEventListener|querySelector|showModal|customElements)\b|<\s*(?:div|form|button|dialog|section|main|h1|h2|p)\b/;
const HTTP_SERVER_CUE =
  /\b(?:createServer|HTTPServer|http\.server|BaseHTTPRequestHandler|serve)\s*\(|\.\s*listen\s*\(/;

/** Determina automaticamente se um arquivo deve rodar como Frontend, Backend CLI ou Backend HTTP. */
export function inferRunKind(active: ChatArtifact, all: readonly ChatArtifact[]): RunKind {
  const ext = active.ext.toLowerCase();
  if (ext === "html" || ext === "css") return "frontend";
  if (ext === "py" || ext === "sh" || ext === "sql") {
    return HTTP_SERVER_CUE.test(active.code) ? "http" : "backend";
  }
  if (ext === "json") return "backend";
  if (DOM_CUE.test(active.code)) return "frontend";
  if (HTTP_SERVER_CUE.test(active.code)) return "http";
  if (all.some((a) => a.ext === "html") && ["js", "ts", "jsx", "tsx"].includes(ext)) {
    return "frontend";
  }
  return "backend";
}

/** Cria um preview HTML isolado no sandbox para código Frontend (HTML/CSS/JS/TS). */
export async function createFrontendPreview(
  files: readonly SandboxFile[],
  entry: string,
): Promise<PreviewResult> {
  const response = await fetch("/sandbox/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ files, entry }),
  });
  const json = (await response.json().catch(() => null)) as
    | (PreviewResult & { error?: string })
    | null;
  if (!response.ok || !json?.url || !json.id) {
    throw new Error(json?.error ?? `Falha ao montar preview (HTTP ${response.status}).`);
  }
  return {
    id: json.id,
    url: json.url,
    warnings: Array.isArray(json.warnings) ? json.warnings : [],
  };
}

/** Executa código Backend (Node 22/TS, Python 3, SQLite, Shell ou servidor HTTP) no sandbox isolado. */
export async function runBackendCode(payload: {
  files: readonly SandboxFile[];
  entry: string;
  mode: "cli" | "http";
  httpRequest?: HttpRequestSpec;
}): Promise<BackendExecResult> {
  const response = await fetch("/sandbox/exec", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload),
  });
  const json = (await response.json().catch(() => null)) as
    | (BackendExecResult & { error?: string })
    | null;
  if (!response.ok || !json || typeof json.runtime !== "string") {
    throw new Error(json?.error ?? `Falha ao executar no sandbox (HTTP ${response.status}).`);
  }
  return json;
}
