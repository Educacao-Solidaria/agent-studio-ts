import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { stripTypeScriptTypes } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const PORT = Number(process.env.SANDBOX_PORT || 3010);
const MAX_BODY_BYTES = 256 * 1024;
const MAX_OUTPUT_BYTES = 64 * 1024;
const DEFAULT_TIMEOUT_MS = 8000;
const MAX_TIMEOUT_MS = 8000;
const PREVIEW_TTL_MS = 15 * 60 * 1000;
const MAX_PREVIEWS = 32;

const PREVIEW_CSP = [
  "default-src 'self' 'unsafe-inline' data: blob:",
  "script-src 'self' 'unsafe-inline' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'none'",
  "frame-ancestors 'self'",
].join("; ");

const SAFE_FILENAME_RE = /^[A-Za-z0-9._-]+$/;
const JS_TS_EXTS = new Set(["js", "mjs", "cjs", "jsx", "ts", "mts", "cts", "tsx"]);
const TS_EXTS = new Set(["ts", "mts", "cts", "tsx"]);

const previews = new Map();

export function sanitizeFilename(raw) {
  if (typeof raw !== "string") {
    throw new Error("Nome de arquivo inválido.");
  }
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..") ||
    trimmed.includes("\0") ||
    !SAFE_FILENAME_RE.test(trimmed)
  ) {
    throw new Error(`Nome de arquivo não permitido: ${trimmed}`);
  }
  return trimmed;
}

function getExt(filename, lang = "") {
  const dot = filename.lastIndexOf(".");
  if (dot > 0) return filename.slice(dot + 1).toLowerCase();
  return String(lang || "")
    .toLowerCase()
    .trim();
}

function prunePreviews() {
  const now = Date.now();
  for (const [id, item] of previews.entries()) {
    if (item.expiresAt <= now) previews.delete(id);
  }
  while (previews.size >= MAX_PREVIEWS) {
    const oldestKey = previews.keys().next().value;
    if (oldestKey === undefined) break;
    previews.delete(oldestKey);
  }
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeScriptClose(code) {
  return String(code).replace(/<\/script/gi, "<\\/script");
}

function stripLocalImports(code) {
  // Remove multi-line or single-line relative imports so multi-file chat snippets share scope.
  return code
    .replace(
      /^\s*import\s+type\s+[\s\S]*?\s+from\s+["'][^"']+["']\s*;?\s*$/gm,
      "",
    )
    .replace(
      /^\s*import\s+(?:[\w*{}\s,]+from\s+)?["']\.{1,2}\/[^"']*["']\s*;?\s*$/gm,
      "",
    );
}

function rewriteExportsForBrowser(code) {
  const exported = [];
  let out = code;

  // export { a, b as c } from '...' (ignored for local relative bundles)
  out = out.replace(/^\s*export\s+\{[^}]*\}\s+from\s+["']\.{1,2}\/[^"']*["']\s*;?\s*$/gm, "");

  // export { a, b as c };
  out = out.replace(/^\s*export\s+\{([^}]+)\}\s*;?\s*$/gm, (_, list) => {
    for (const part of list.split(",")) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      const [local, alias] = cleaned.split(/\s+as\s+/i).map((s) => s.trim());
      if (local && /^[A-Za-z_$][\w$]*$/.test(local)) {
        const exportName = alias && /^[A-Za-z_$][\w$]*$/.test(alias) ? alias : local;
        exported.push({ exportName, localName: local });
      }
    }
    return "";
  });

  // export default function name(...) / export default class Name
  out = out.replace(
    /^(\s*)export\s+default\s+(async\s+)?(function|class)\s+([A-Za-z_$][\w$]*)/gm,
    (_, indent, asyncKw = "", kind, name) => {
      exported.push({ exportName: name, localName: name });
      exported.push({ exportName: "default", localName: name });
      return `${indent}${asyncKw}${kind} ${name}`;
    },
  );

  // export default <expression>
  out = out.replace(/^(\s*)export\s+default\s+/gm, (_, indent) => {
    exported.push({ exportName: "default", localName: "__studioDefault" });
    return `${indent}const __studioDefault = `;
  });

  // export async function name / export function name / export class name
  out = out.replace(
    /^(\s*)export\s+(async\s+)?(function|class)\s+([A-Za-z_$][\w$]*)/gm,
    (_, indent, asyncKw = "", kind, name) => {
      exported.push({ exportName: name, localName: name });
      return `${indent}${asyncKw}${kind} ${name}`;
    },
  );

  // export const/let/var name
  out = out.replace(
    /^(\s*)export\s+(const|let|var)\s+([A-Za-z_$][\w$]*)/gm,
    (_, indent, decl, name) => {
      exported.push({ exportName: name, localName: name });
      return `${indent}${decl} ${name}`;
    },
  );

  const registrations = exported
    .map(
      ({ exportName, localName }) =>
        `if (typeof ${localName} !== "undefined") window.__studioExports[${JSON.stringify(
          exportName,
        )}] = ${localName};`,
    )
    .join("\n");

  return registrations ? `${out}\n${registrations}\n` : out;
}

function transpileForBrowser(file, warnings) {
  const ext = getExt(file.filename, file.lang);
  let code = file.code.replaceAll("\r\n", "\n");
  if (TS_EXTS.has(ext)) {
    try {
      code = stripTypeScriptTypes(code, { mode: "transform" });
    } catch (err) {
      warnings.push(
        `Aviso ao remover tipos de ${file.filename}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  code = stripLocalImports(code);
  code = rewriteExportsForBrowser(code);
  return code;
}

function extractBodyContent(html) {
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  const headMatch = /<head[^>]*>([\s\S]*?)<\/head>/i.exec(html);
  return {
    headExtra: headMatch ? headMatch[1].replace(/<script[\s\S]*?<\/script>/gi, "") : "",
    body: bodyMatch ? bodyMatch[1] : html,
  };
}

export function bundleFrontendPreview({ files, entry, previewId = "local" }) {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error("Nenhum arquivo fornecido para preview.");
  }
  const safeFiles = files.map((f) => ({
    filename: sanitizeFilename(f.filename),
    lang: typeof f.lang === "string" ? f.lang : "",
    code: typeof f.code === "string" ? f.code : "",
  }));

  const warnings = [];
  const htmlFiles = safeFiles.filter((f) => getExt(f.filename, f.lang) === "html");
  const cssFiles = safeFiles.filter((f) => getExt(f.filename, f.lang) === "css");
  const scriptFiles = safeFiles.filter((f) => JS_TS_EXTS.has(getExt(f.filename, f.lang)));

  const orderedScripts = [...scriptFiles].sort((a, b) => {
    if (entry && a.filename === entry) return 1;
    if (entry && b.filename === entry) return -1;
    return 0;
  });

  const activeHtml =
    (entry && htmlFiles.find((f) => f.filename === entry)) || htmlFiles[0] || null;
  const { headExtra, body } = activeHtml
    ? extractBodyContent(activeHtml.code)
    : { headExtra: "", body: "" };

  const cssBlock = cssFiles.map((f) => `/* ${f.filename} */\n${f.code}`).join("\n\n");
  const jsBundle = orderedScripts
    .map((f) => `// --- ${f.filename} ---\n${transpileForBrowser(f, warnings)}`)
    .join("\n;\n");

  const safePreviewId = JSON.stringify(previewId);

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Preview — Agent Studio Sandbox</title>
  <style>
    :root { color-scheme: dark; font-family: Inter, ui-sans-serif, system-ui, sans-serif; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      background: #0f1117;
      color: #e6e9f2;
      min-height: 100vh;
      line-height: 1.5;
    }
    button, input, select, textarea {
      font: inherit;
      color: inherit;
      background: #1a1e2a;
      border: 1px solid #30364a;
      border-radius: 8px;
      padding: 7px 12px;
    }
    button {
      cursor: pointer;
      background: #2563eb;
      border-color: #3b82f6;
      color: #fff;
      font-weight: 500;
    }
    button:hover { background: #1d4ed8; }
    button[type="submit"], button[data-secondary] { background: #23283a; border-color: #3b4259; }
    dialog {
      background: #161923;
      color: #e6e9f2;
      border: 1px solid #30364a;
      border-radius: 12px;
      padding: 20px;
      min-width: min(360px, 90vw);
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
    }
    dialog::backdrop { background: rgba(6, 8, 13, 0.72); }
    dialog form { display: grid; gap: 12px; }
    dialog label { display: grid; gap: 4px; font-size: 13px; color: #b8c0d4; }
    dialog menu { display: flex; justify-content: flex-end; gap: 8px; margin: 4px 0 0; padding: 0; }
    output {
      display: block;
      padding: 8px 10px;
      border-radius: 8px;
      background: #0f1117;
      border: 1px solid #2b3145;
      font-family: "JetBrains Mono", ui-monospace, monospace;
      font-size: 13px;
      min-height: 36px;
    }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #30364a; padding: 6px 10px; text-align: left; }
    #__studio-launcher {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      margin-bottom: 14px;
      border-radius: 10px;
      border: 1px solid #2b3145;
      background: #161923;
      font-size: 12px;
      color: #b8c0d4;
    }
    #__studio-launcher button {
      padding: 5px 10px;
      font-size: 12px;
      font-family: "JetBrains Mono", ui-monospace, monospace;
    }
    ${cssBlock}
  </style>
  ${headExtra}
</head>
<body>
  <script>
    window.__studioExports = Object.create(null);
    (function () {
      const previewId = ${safePreviewId};
      const serialize = (val) => {
        if (val instanceof Error) return val.stack || val.message;
        if (typeof val === "string") return val;
        try { return JSON.stringify(val, null, 2); } catch { return String(val); }
      };
      const emit = (level, args) => {
        try {
          window.parent.postMessage(
            { source: "studio-sandbox", previewId, level, args: args.map(serialize) },
            "*",
          );
        } catch {}
      };
      for (const level of ["log", "info", "warn", "error"]) {
        const orig = console[level];
        console[level] = function (...args) {
          emit(level, args);
          if (typeof orig === "function") orig.apply(console, args);
        };
      }
      window.addEventListener("error", (ev) => {
        emit("error", [ev.message || "Erro em tempo de execução"]);
      });
      window.addEventListener("unhandledrejection", (ev) => {
        emit("error", ["Promise rejeitada:", ev.reason]);
      });
    })();
  </script>
  ${body}
  <script>
    ${escapeScriptClose(jsBundle)}
  </script>
  <script>
    (function () {
      const exportsObj = window.__studioExports || {};
      const fnNames = Object.keys(exportsObj).filter((k) => typeof exportsObj[k] === "function");
      const hasContent = Array.from(document.body.children).some(
        (el) => el.tagName !== "SCRIPT" && el.tagName !== "STYLE" && el.id !== "__studio-launcher",
      );
      if (fnNames.length > 0 && !hasContent) {
        const bar = document.createElement("div");
        bar.id = "__studio-launcher";
        const label = document.createElement("span");
        label.textContent = "Funções disponíveis:";
        bar.appendChild(label);
        const seen = new Set();
        for (const name of fnNames) {
          const fn = exportsObj[name];
          if (seen.has(fn) && name !== "default") continue;
          seen.add(fn);
          const btn = document.createElement("button");
          btn.type = "button";
          btn.textContent = "▶ " + name + "()";
          btn.addEventListener("click", () => {
            try {
              const res = fn();
              if (res !== undefined) console.log("→ " + name + "():", res);
            } catch (err) {
              console.error(err);
            }
          });
          bar.appendChild(btn);
        }
        document.body.prepend(bar);

        const auto = fnNames.find((n) =>
          /^(default|main|init|mount|render|start|abrir|open|createApp)/i.test(n),
        );
        if (auto) {
          try {
            const res = exportsObj[auto]();
            if (res !== undefined) console.log("→ " + auto + "():", res);
          } catch (err) {
            console.error(err);
          }
        }
      }
    })();
  </script>
</body>
</html>`;

  return { html, warnings };
}

function appendCapped(chunks, totalRef, chunk) {
  if (totalRef.bytes >= MAX_OUTPUT_BYTES) {
    totalRef.truncated = true;
    return;
  }
  const remaining = MAX_OUTPUT_BYTES - totalRef.bytes;
  if (chunk.length > remaining) {
    chunks.push(chunk.subarray(0, remaining));
    totalRef.bytes += remaining;
    totalRef.truncated = true;
  } else {
    chunks.push(chunk);
    totalRef.bytes += chunk.length;
  }
}

function killGroup(child) {
  if (!child || !child.pid) return;
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      // Already exited
    }
  }
}

function getRuntimeCommand(entryFilename, lang, tempDir) {
  const ext = getExt(entryFilename, lang);
  const fullPath = path.join(tempDir, entryFilename);
  if (TS_EXTS.has(ext)) {
    return {
      runtime: "Node 22 + TypeScript",
      cmd: "node",
      args: ["--no-warnings", "--experimental-strip-types", fullPath],
    };
  }
  if (["js", "mjs", "cjs", "jsx"].includes(ext)) {
    return {
      runtime: "Node 22 (JavaScript)",
      cmd: "node",
      args: ["--no-warnings", fullPath],
    };
  }
  if (ext === "py" || ext === "python") {
    return {
      runtime: "Python 3",
      cmd: "python3",
      args: ["-u", fullPath],
    };
  }
  if (ext === "sh" || ext === "bash" || ext === "shell") {
    return {
      runtime: "Shell (sh)",
      cmd: "sh",
      args: [fullPath],
    };
  }
  if (ext === "sql") {
    const pyRunner = `
import sqlite3, sys
sql = open(sys.argv[1], "r", encoding="utf-8").read()
conn = sqlite3.connect(":memory:")
cur = conn.cursor()
stmts = [s.strip() for s in sql.split(";") if s.strip()]
for stmt in stmts:
    cur.execute(stmt)
    if cur.description:
        cols = [d[0] for d in cur.description]
        rows = cur.fetchall()
        print(" | ".join(cols))
        print("-+-".join("-" * len(c) for c in cols))
        for r in rows:
            print(" | ".join("" if v is None else str(v) for v in r))
        print(f"({len(rows)} linha(s))\\n")
    elif cur.rowcount >= 0:
        print(f"OK — {cur.rowcount} linha(s) afetada(s).")
conn.commit()
`;
    return {
      runtime: "SQLite (in-memory)",
      cmd: "python3",
      args: ["-u", "-c", pyRunner, fullPath],
    };
  }
  return null;
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function waitForPort(port, child, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    let settled = false;
    const onExit = (code) => {
      if (settled) return;
      settled = true;
      reject(new Error(`Servidor encerrou antes de abrir a porta (código ${code ?? "?"}).`));
    };
    child.once("exit", onExit);

    const attempt = () => {
      if (settled) return;
      const socket = net.connect({ host: "127.0.0.1", port });
      socket.once("connect", () => {
        socket.destroy();
        if (settled) return;
        settled = true;
        child.removeListener("exit", onExit);
        resolve();
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() - started >= timeoutMs) {
          if (settled) return;
          settled = true;
          child.removeListener("exit", onExit);
          reject(new Error("Tempo esgotado aguardando servidor HTTP iniciar."));
          return;
        }
        setTimeout(attempt, 80);
      });
    };
    attempt();
  });
}

function sendLocalHttpRequest(port, reqSpec) {
  const method = String(reqSpec?.method || "GET").toUpperCase();
  const rawPath = typeof reqSpec?.path === "string" ? reqSpec.path.trim() : "/";
  const reqPath = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  const reqHeaders = {};
  if (reqSpec?.headers && typeof reqSpec.headers === "object") {
    for (const [k, v] of Object.entries(reqSpec.headers)) {
      if (typeof v === "string") reqHeaders[k] = v;
    }
  }
  const hasBody =
    typeof reqSpec?.body === "string" &&
    reqSpec.body.length > 0 &&
    !["GET", "HEAD"].includes(method);
  if (hasBody && !Object.keys(reqHeaders).some((k) => k.toLowerCase() === "content-type")) {
    reqHeaders["Content-Type"] = "application/json";
  }
  if (hasBody) {
    reqHeaders["Content-Length"] = String(Buffer.byteLength(reqSpec.body, "utf8"));
  }

  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, path: reqPath, method, headers: reqHeaders, timeout: 3000 },
      (res) => {
        const chunks = [];
        const total = { bytes: 0, truncated: false };
        res.on("data", (chunk) => appendCapped(chunks, total, chunk));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            statusText: res.statusMessage ?? "",
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
            truncated: total.truncated,
          });
        });
      },
    );
    req.on("timeout", () => {
      req.destroy(new Error("Tempo esgotado na requisição HTTP local."));
    });
    req.on("error", reject);
    if (hasBody) req.write(reqSpec.body);
    req.end();
  });
}

export async function executeBackend({
  files,
  entry,
  mode = "cli",
  httpRequest,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error("Nenhum arquivo fornecido para execução.");
  }
  const safeFiles = files.map((f) => ({
    filename: sanitizeFilename(f.filename),
    lang: typeof f.lang === "string" ? f.lang : "",
    code: typeof f.code === "string" ? f.code : "",
  }));
  const entryName = sanitizeFilename(entry || safeFiles[safeFiles.length - 1].filename);
  const entryFile = safeFiles.find((f) => f.filename === entryName) || safeFiles[safeFiles.length - 1];
  const ext = getExt(entryFile.filename, entryFile.lang);

  if (ext === "json" && mode === "cli") {
    const started = performance.now();
    try {
      const formatted = JSON.stringify(JSON.parse(entryFile.code), null, 2);
      return {
        ok: true,
        exitCode: 0,
        timedOut: false,
        runtime: "JSON Validator",
        durationMs: Math.round(performance.now() - started),
        stdout: formatted,
        stderr: "",
      };
    } catch (err) {
      return {
        ok: false,
        exitCode: 1,
        timedOut: false,
        runtime: "JSON Validator",
        durationMs: Math.round(performance.now() - started),
        stdout: "",
        stderr: err instanceof Error ? err.message : String(err),
      };
    }
  }

  const clampedTimeout = Math.max(100, Math.min(MAX_TIMEOUT_MS, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "studio-run-"));
  const started = performance.now();

  try {
    for (const f of safeFiles) {
      await writeFile(path.join(tempDir, f.filename), f.code, "utf8");
    }

    const spec = getRuntimeCommand(entryFile.filename, entryFile.lang, tempDir);
    if (!spec) {
      return {
        ok: false,
        exitCode: 1,
        timedOut: false,
        runtime: "Não suportado",
        durationMs: 0,
        stdout: "",
        stderr: `Extensão .${ext || "?"} não possui runtime configurado no sandbox.`,
      };
    }

    const env = {
      PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
      HOME: "/tmp",
      NODE_NO_WARNINGS: "1",
      PYTHONDONTWRITEBYTECODE: "1",
    };

    if (mode === "http") {
      const port = await findFreePort();
      const child = spawn(spec.cmd, spec.args, {
        cwd: tempDir,
        env: { ...env, PORT: String(port), HOST: "127.0.0.1" },
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const outChunks = [];
      const errChunks = [];
      const outTotal = { bytes: 0, truncated: false };
      const errTotal = { bytes: 0, truncated: false };
      child.stdout.on("data", (c) => appendCapped(outChunks, outTotal, c));
      child.stderr.on("data", (c) => appendCapped(errChunks, errTotal, c));

      try {
        await waitForPort(port, child, Math.min(4000, clampedTimeout));
        const httpResponse = await sendLocalHttpRequest(port, httpRequest);
        return {
          ok: httpResponse.status >= 200 && httpResponse.status < 500,
          exitCode: 0,
          timedOut: false,
          runtime: spec.runtime,
          durationMs: Math.round(performance.now() - started),
          stdout: Buffer.concat(outChunks).toString("utf8"),
          stderr: Buffer.concat(errChunks).toString("utf8"),
          httpResponse,
        };
      } catch (err) {
        return {
          ok: false,
          exitCode: child.exitCode ?? 1,
          timedOut: false,
          runtime: spec.runtime,
          durationMs: Math.round(performance.now() - started),
          stdout: Buffer.concat(outChunks).toString("utf8"),
          stderr:
            Buffer.concat(errChunks).toString("utf8") ||
            (err instanceof Error ? err.message : String(err)),
        };
      } finally {
        killGroup(child);
      }
    }

    return await new Promise((resolve) => {
      const child = spawn(spec.cmd, spec.args, {
        cwd: tempDir,
        env,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const outChunks = [];
      const errChunks = [];
      const outTotal = { bytes: 0, truncated: false };
      const errTotal = { bytes: 0, truncated: false };
      let timedOut = false;

      child.stdout.on("data", (c) => appendCapped(outChunks, outTotal, c));
      child.stderr.on("data", (c) => appendCapped(errChunks, errTotal, c));

      const timer = setTimeout(() => {
        timedOut = true;
        killGroup(child);
      }, clampedTimeout);

      child.on("close", (code) => {
        clearTimeout(timer);
        const stdout = Buffer.concat(outChunks).toString("utf8");
        const stderr = Buffer.concat(errChunks).toString("utf8");
        resolve({
          ok: !timedOut && code === 0,
          exitCode: code ?? (timedOut ? 124 : 1),
          timedOut,
          runtime: spec.runtime,
          durationMs: Math.round(performance.now() - started),
          stdout: outTotal.truncated ? `${stdout}\n... [saída truncada em 64 KiB]` : stdout,
          stderr: timedOut
            ? `${stderr ? `${stderr}\n` : ""}Execução interrompida após ${clampedTimeout} ms.`
            : errTotal.truncated
              ? `${stderr}\n... [stderr truncado em 64 KiB]`
              : stderr,
        });
      });

      child.on("error", (err) => {
        clearTimeout(timer);
        resolve({
          ok: false,
          exitCode: 1,
          timedOut: false,
          runtime: spec.runtime,
          durationMs: Math.round(performance.now() - started),
          stdout: "",
          stderr: err.message,
        });
      });
    });
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    req.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error("Payload excede o limite de 256 KiB."));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("JSON inválido."));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

export function createSandboxServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    const pathname = url.pathname;

    if (req.method === "GET" && pathname === "/sandbox/health") {
      sendJson(res, 200, {
        status: "ok",
        runtimes: ["node", "typescript", "python", "sql", "sh"],
      });
      return;
    }

    if (req.method === "POST" && pathname === "/sandbox/preview") {
      try {
        const payload = await readJsonBody(req);
        prunePreviews();
        const id = randomBytes(16).toString("hex");
        const { html, warnings } = bundleFrontendPreview({
          files: payload.files,
          entry: payload.entry,
          previewId: id,
        });
        previews.set(id, { html, expiresAt: Date.now() + PREVIEW_TTL_MS });
        sendJson(res, 200, { id, url: `/sandbox/preview/${id}`, warnings });
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (req.method === "GET" && pathname.startsWith("/sandbox/preview/")) {
      const id = pathname.slice("/sandbox/preview/".length);
      const item = previews.get(id);
      if (!item || item.expiresAt <= Date.now()) {
        if (item) previews.delete(id);
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Preview expirado ou não encontrado.");
        return;
      }
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy": PREVIEW_CSP,
        "X-Content-Type-Options": "nosniff",
      });
      res.end(item.html);
      return;
    }

    if (req.method === "POST" && pathname === "/sandbox/exec") {
      try {
        const payload = await readJsonBody(req);
        const result = await executeBackend({
          files: payload.files,
          entry: payload.entry,
          mode: payload.mode === "http" ? "http" : "cli",
          httpRequest: payload.httpRequest,
        });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    sendJson(res, 404, { error: "Rota não encontrada." });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createSandboxServer();
  server.listen(PORT, "0.0.0.0", () => {
    console.log(
      JSON.stringify({ msg: "studio sandbox listening", port: PORT, node: process.version }),
    );
  });
  for (const sig of ["SIGTERM", "SIGINT"]) {
    process.on(sig, () => {
      server.close(() => process.exit(0));
    });
  }
}
