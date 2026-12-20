import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bundleFrontendPreview, executeBackend, sanitizeFilename } from "./server.mjs";

describe("sanitizeFilename", () => {
  it("aceita nomes simples e rejeita path traversal", () => {
    assert.equal(sanitizeFilename("calculadora.ts"), "calculadora.ts");
    assert.throws(() => sanitizeFilename("../etc/passwd"));
    assert.throws(() => sanitizeFilename("/etc/passwd"));
    assert.throws(() => sanitizeFilename("sub/arquivo.js"));
  });
});

describe("bundleFrontendPreview", () => {
  it("remove tipos TS e agrupa múltiplos arquivos para preview no navegador", () => {
    const files = [
      {
        filename: "codigo-1.ts",
        lang: "ts",
        code: `
export interface Operacao { nome: string; calcular(a: number, b: number): number; }
export const OPERACOES: Operacao[] = [
  { nome: "+", calcular: (a, b) => a + b },
];
`,
      },
      {
        filename: "codigo-2.ts",
        lang: "ts",
        code: `
import { OPERACOES } from "./codigo-1";
export function buscarOperacao(idx: number) { return OPERACOES[idx]; }
`,
      },
      {
        filename: "codigo-3.ts",
        lang: "ts",
        code: `
import { buscarOperacao } from "./codigo-2";
export function abrirCalculadora(): string {
  const op = buscarOperacao(0)!;
  return op.nome + " " + String(op.calcular(2, 3) as number);
}
`,
      },
    ];

    const { html, warnings } = bundleFrontendPreview({ files, entry: "codigo-3.ts" });
    assert.deepEqual(warnings, []);
    assert.doesNotMatch(html, /interface Operacao/);
    assert.doesNotMatch(html, /from "\.\/codigo-1"/);
    assert.match(html, /window\.__studioExports\["abrirCalculadora"\]/);
    assert.match(html, /window\.__studioExports\["OPERACOES"\]/);
  });
});

describe("executeBackend", () => {
  it("executa TypeScript em modo CLI", async () => {
    const res = await executeBackend({
      files: [
        {
          filename: "calc.ts",
          lang: "ts",
          code: `
const soma = (a: number, b: number): number => a + b;
console.log("resultado:", soma(4, 6));
`,
        },
      ],
      entry: "calc.ts",
      mode: "cli",
    });
    assert.equal(res.ok, true);
    assert.equal(res.exitCode, 0);
    assert.match(res.stdout, /resultado: 10/);
  });

  it("executa Python 3 e SQLite em memória", async () => {
    const py = await executeBackend({
      files: [{ filename: "hello.py", lang: "py", code: 'print("oi python", 2 + 3)' }],
      entry: "hello.py",
      mode: "cli",
    });
    assert.equal(py.ok, true);
    assert.match(py.stdout, /oi python 5/);

    const sql = await executeBackend({
      files: [
        {
          filename: "schema.sql",
          lang: "sql",
          code: `
CREATE TABLE alunos (id INT, nome TEXT);
INSERT INTO alunos VALUES (1, 'Ana'), (2, 'Bruno');
SELECT nome FROM alunos ORDER BY id;
`,
        },
      ],
      entry: "schema.sql",
      mode: "cli",
    });
    assert.equal(sql.ok, true);
    assert.match(sql.stdout, /Ana/);
    assert.match(sql.stdout, /Bruno/);
  });

  it("executa servidor HTTP TypeScript real e responde JSON", async () => {
    const res = await executeBackend({
      files: [
        {
          filename: "api.ts",
          lang: "ts",
          code: `
import http from "node:http";
const port = Number(process.env.PORT || 3000);
http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ ok: true, method: req.method, url: req.url }));
}).listen(port, "127.0.0.1");
`,
        },
      ],
      entry: "api.ts",
      mode: "http",
      httpRequest: { method: "GET", path: "/horarios" },
    });
    assert.equal(res.ok, true);
    assert.equal(res.httpResponse?.status, 200);
    const parsed = JSON.parse(res.httpResponse?.body || "{}");
    assert.deepEqual(parsed, { ok: true, method: "GET", url: "/horarios" });
  });

  it("encerra loop infinito por timeout", async () => {
    const res = await executeBackend({
      files: [{ filename: "loop.js", lang: "js", code: "while (true) {}" }],
      entry: "loop.js",
      mode: "cli",
      timeoutMs: 400,
    });
    assert.equal(res.ok, false);
    assert.equal(res.timedOut, true);
  });
});
