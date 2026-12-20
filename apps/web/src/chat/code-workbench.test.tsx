import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../test/render.tsx";
import type { ChatArtifact } from "./artifacts.ts";
import { CodeWorkbench } from "./code-workbench.tsx";

const ARTIFACTS: ChatArtifact[] = [
  {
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
  },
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
});
