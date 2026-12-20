import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setMediaQuery } from "../test/browser-mocks.ts";
import { renderInlineMarkdown, StreamingText } from "./streaming-text.tsx";

describe("StreamingText", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("revela o texto progressivamente com typewriter via requestAnimationFrame e mostra cursor", () => {
    vi.useFakeTimers();
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) =>
      window.setTimeout(() => {
        now += 50;
        cb(now);
      }, 50),
    );
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => window.clearTimeout(id));

    const { rerender, container } = render(
      <StreamingText text="Olá **mundo** streaming!" streaming charsPerSecond={40} />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute("aria-busy")).toBe("true");
    expect(root.querySelector('[data-cursor="active"]')).not.toBeNull();
    expect(root.textContent).toBe("");

    act(() => void vi.advanceTimersByTime(100));
    const mid = root.textContent ?? "";
    expect(mid.length).toBeGreaterThan(0);
    expect(mid.length).toBeLessThan("Olá mundo streaming!".length);

    // Ao concluir o stream (`streaming=false`), exibe todo o conteúdo restante e remove o cursor.
    rerender(<StreamingText text="Olá **mundo** streaming!" streaming={false} />);
    expect(root.getAttribute("aria-busy")).toBe("false");
    expect(root.querySelector('[data-cursor="active"]')).toBeNull();
    expect(screen.getByText("mundo").tagName).toBe("STRONG");
    expect(root.textContent).toBe("Olá mundo streaming!");
  });

  it("respeita prefers-reduced-motion revelando texto imediatamente sem laço rAF", () => {
    setMediaQuery("(prefers-reduced-motion: reduce)", true);
    const raf = vi.spyOn(window, "requestAnimationFrame");
    const { container } = render(<StreamingText text="Resposta imediata com `código`" streaming />);
    expect(raf).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Resposta imediata com código");
    expect(screen.getByText("código").tagName).toBe("CODE");
  });

  it("separa blocos de código com CodeBlock e bloqueia links XSS (javascript:/data:)", () => {
    const md = [
      "Veja [guia seguro](https://docs.test/rag) e [link bloqueado](javascript:alert(1)).",
      "",
      "```ts",
      "const ok = true;",
      "```",
    ].join("\n");

    const { container } = render(<StreamingText text={md} />);
    const link = screen.getByRole("link", { name: "guia seguro" });
    expect(link.getAttribute("href")).toBe("https://docs.test/rag");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.queryByRole("link", { name: "link bloqueado" })).toBeNull();
    expect(container.textContent).toContain("link bloqueado");
    expect(container.querySelector('pre[data-lang="typescript"]')).not.toBeNull();
    expect(container.innerHTML).not.toContain("javascript:");
  });

  it("renderInlineMarkdown trata itálico, links relativos e reset de prefixo durante streaming", () => {
    const { container } = render(
      <div>{renderInlineMarkdown("Texto *itálico* e [rel](/ajuda)")}</div>,
    );
    expect(screen.getByText("itálico").tagName).toBe("EM");
    expect(screen.getByRole("link", { name: "rel" }).getAttribute("href")).toBe("/ajuda");
    expect(container.querySelectorAll("a")).toHaveLength(1);
  });

  it("renderiza títulos, divisor, listas, tabelas e negrito com código inline aninhado", () => {
    const md = [
      "# Resumo",
      "",
      "## Passo a passo",
      "",
      "Pega o **texto HTML do `<a>` na posição `id`** da página.",
      "",
      "---",
      "",
      "- Item um",
      "- Item dois",
      "",
      "| Chave | Valor |",
      "| --- | --- |",
      "| `a` | **1** |",
    ].join("\n");

    const { container } = render(<StreamingText text={md} />);
    expect(screen.getByRole("heading", { level: 3, name: "Resumo" })).toBeDefined();
    expect(screen.getByRole("heading", { level: 4, name: "Passo a passo" })).toBeDefined();
    expect(container.querySelector("hr")).not.toBeNull();
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelectorAll("table tbody tr")).toHaveLength(1);
    const strong = container.querySelector("p strong");
    expect(strong?.querySelectorAll("code")).toHaveLength(2);
    expect(strong?.textContent).not.toContain("`");
    expect(container.textContent).not.toContain("## Passo");
    expect(container.textContent).not.toContain("---");
  });

  it("mantém ** literal dentro de código inline e dispara onOpenCode no bloco cercado", () => {
    const onOpenCode = vi.fn();
    const md = ["Use `a ** b` para potência.", "", "```ts", "const x = 1;", "```"].join("\n");
    const { container } = render(<StreamingText text={md} onOpenCode={onOpenCode} />);
    expect(container.querySelector("p code")?.textContent).toBe("a ** b");
    screen.getByRole("button", { name: "Abrir no editor" }).click();
    expect(onOpenCode).toHaveBeenCalledWith("const x = 1;", "ts", 0);
  });
});
