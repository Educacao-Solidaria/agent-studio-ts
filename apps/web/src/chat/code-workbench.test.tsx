import { screen, waitFor, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../mocks/node.ts";
import { renderWithProviders } from "../test/render.tsx";
import type { ChatArtifact } from "./artifacts.ts";
import { inferRunKind } from "./code-runner.ts";
import { CodeWorkbench } from "./code-workbench.tsx";

const BASE_ARTIFACT: ChatArtifact = {
  id: "a1-code-0",
  filename: "calc.ts",
  lang: "ts",
  ext: "ts",
  code: "export function soma(a: number, b: number) {\n  return a + b;\n}",
  lineCount: 3,
  messageId: "a1",
  blockIndex: 0,
  source: "assistant",
  mimeType: "text/typescript;charset=utf-8",
};

const ARTIFACTS: ChatArtifact[] = [
  BASE_ARTIFACT,
  {
    id: "a1-code-1",
    filename: "guia.md",
    lang: "md",
    ext: "md",
    code: "# Guia Rápido\n\nUse **TypeScript** estrito.",
    lineCount: 3,
    messageId: "a1",
    blockIndex: 1,
    source: "assistant",
    mimeType: "text/markdown;charset=utf-8",
  },
  {
    id: "u1-code-0",
    filename: "codigo-enviado-1.js",
    lang: "js",
    ext: "js",
    code: "const x = 1;",
    lineCount: 1,
    messageId: "u1",
    blockIndex: 0,
    source: "user",
    mimeType: "text/javascript;charset=utf-8",
  },
];

describe("inferRunKind", () => {
  it("detecta frontend, backend CLI e servidor HTTP", () => {
    const domArt: ChatArtifact = {
      ...BASE_ARTIFACT,
      filename: "modal.ts",
      code: "const dlg = document.createElement('dialog'); dlg.showModal();",
    };
    const httpArt: ChatArtifact = {
      ...BASE_ARTIFACT,
      filename: "api.ts",
      code: "import http from 'node:http'; http.createServer(() => {}).listen(3000);",
    };
    const pyArt: ChatArtifact = {
      ...BASE_ARTIFACT,
      filename: "script.py",
      lang: "py",
      ext: "py",
      code: "print('oi')",
    };
    expect(inferRunKind(domArt, [domArt])).toBe("frontend");
    expect(inferRunKind(httpArt, [httpArt])).toBe("http");
    expect(inferRunKind(pyArt, [pyArt])).toBe("backend");
  });
});

describe("CodeWorkbench", () => {
  it("mostra estado vazio quando não há arquivos", () => {
    renderWithProviders(<CodeWorkbench artifacts={[]} activeId={null} onSelect={vi.fn()} />);
    expect(screen.getByText("Visualizador de Código e Arquivos")).toBeDefined();
  });

  it("alterna abas, exibe numeração de linhas e permite preview de Markdown", async () => {
    const onSelect = vi.fn();
    const { user, rerender, container } = renderWithProviders(
      <CodeWorkbench artifacts={ARTIFACTS} activeId="a1-code-0" onSelect={onSelect} />,
    );

    expect(screen.getByText("3 linhas")).toBeDefined();
    const editor = container.querySelector('[data-lang="typescript"]') as HTMLElement;
    expect(within(editor).getByText("1")).toBeDefined();
    expect(within(editor).getByText("3")).toBeDefined();
    expect(screen.getByText("Gerados pelo agente")).toBeDefined();
    expect(screen.getByText("Enviados no chat")).toBeDefined();

    await user.click(screen.getByRole("tab", { name: /guia\.md/ }));
    expect(onSelect).toHaveBeenCalledWith("a1-code-1");

    rerender(<CodeWorkbench artifacts={ARTIFACTS} activeId="a1-code-1" onSelect={onSelect} />);
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByRole("heading", { level: 3, name: "Guia Rápido" })).toBeDefined();

    const tree = screen.getByLabelText("Arquivos do Workspace");
    await user.click(within(tree).getByRole("button", { name: /codigo-enviado-1\.js/ }));
    expect(onSelect).toHaveBeenCalledWith("u1-code-0");
  });

  it("executa código frontend em iframe isolado sem allow-same-origin", async () => {
    server.use(
      http.post("/sandbox/preview", () =>
        HttpResponse.json({ id: "prev-1", url: "/sandbox/preview/prev-1", warnings: [] }),
      ),
    );
    const uiArt: ChatArtifact = {
      ...BASE_ARTIFACT,
      id: "ui-1",
      filename: "calc-ui.ts",
      code: "const el = document.createElement('button'); document.body.append(el);",
    };
    const { user } = renderWithProviders(
      <CodeWorkbench artifacts={[uiArt]} activeId="ui-1" onSelect={vi.fn()} />,
    );

    await user.click(screen.getByRole("button", { name: "Executar" }));
    const iframe = await screen.findByTitle("Preview de calc-ui.ts");
    expect(iframe.getAttribute("src")).toBe("/sandbox/preview/prev-1");
    expect(iframe.getAttribute("sandbox")).toBe("allow-scripts allow-modals allow-forms");
    expect(iframe.getAttribute("sandbox")).not.toContain("allow-same-origin");
  });

  it("permite editar arquivo e executar backend enviando o código editado", async () => {
    let seenCode = "";
    server.use(
      http.post("/sandbox/exec", async ({ request }) => {
        const body = (await request.json()) as { files: { code: string }[] };
        seenCode = body.files[0]?.code ?? "";
        return HttpResponse.json({
          ok: true,
          exitCode: 0,
          timedOut: false,
          runtime: "Node 22 + TypeScript",
          durationMs: 42,
          stdout: "resultado: 99\n",
          stderr: "",
        });
      }),
    );
    const { user } = renderWithProviders(
      <CodeWorkbench artifacts={[BASE_ARTIFACT]} activeId="a1-code-0" onSelect={vi.fn()} />,
    );

    await user.click(screen.getByRole("button", { name: "Editar" }));
    const area = screen.getByLabelText("Editar calc.ts");
    await user.clear(area);
    await user.type(area, "console.log('resultado: 99');");

    await user.click(screen.getByRole("button", { name: "Executar" }));
    const runner = await screen.findByLabelText("Execução ao vivo");
    await waitFor(() => expect(within(runner).getByText(/resultado: 99/)).toBeDefined());
    expect(seenCode).toBe("console.log('resultado: 99');");
    expect(within(runner).getByText("Node 22 + TypeScript")).toBeDefined();
    expect(within(runner).getByText("Sucesso · código 0")).toBeDefined();
  });
});
