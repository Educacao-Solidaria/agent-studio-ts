import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  extractChunkHeading,
  MarkdownView,
  normalizeOrphanFences,
  stripMarkdown,
} from "./markdown-view.tsx";

describe("markdown-view helpers", () => {
  it("stripMarkdown remove marcadores de títulos, negrito, código e listas", () => {
    const raw = [
      "# Orientação a Objetos",
      "- **private**: apenas em `compile-time`",
      "```ts",
      "const x = 1;",
      "```",
    ].join("\n");
    expect(stripMarkdown(raw)).toBe(
      "Orientação a Objetos private: apenas em compile-time const x = 1;",
    );
  });

  it("extractChunkHeading retorna o primeiro título fora de cercas de código", () => {
    const raw = ["```bash", "# comentario no shell", "```", "## Classes abstratas"].join("\n");
    expect(extractChunkHeading(raw)).toBe("Classes abstratas");
  });

  it("normalizeOrphanFences protege chunks que começam no meio de um bloco de código", () => {
    const raw = [
      "U : T;",
      "type FirstArg<F> = F extends (arg: infer A) => unknown ? A : never;",
      "```",
      "",
      "## Template Literal Types",
      "",
      "Compõem strings em nível de tipo.",
    ].join("\n");
    expect(normalizeOrphanFences(raw)).toMatch(/^```ts\n/);
  });
});

describe("MarkdownView", () => {
  it("renderiza títulos, listas, negrito, código inline, citação e bloco cercado", () => {
    const md = [
      "# Título Principal",
      "",
      "## Seção Detalhada",
      "",
      "### Subseção",
      "",
      "Use **interface** com `implements` para contratos leves.",
      "",
      "- Primeiro item",
      "- Segundo item",
      "",
      "1. Passo um",
      "2. Passo dois",
      "",
      "> Dica prática de entrevista",
      "",
      "```ts",
      "interface Repo { save(): void }",
      "```",
    ].join("\n");

    const { container } = render(<MarkdownView content={md} />);
    expect(screen.getByRole("heading", { level: 3, name: "Título Principal" })).toBeDefined();
    expect(screen.getByRole("heading", { level: 4, name: "Seção Detalhada" })).toBeDefined();
    expect(screen.getByRole("heading", { level: 5, name: "Subseção" })).toBeDefined();
    expect(container.querySelector("strong")?.textContent).toBe("interface");
    expect(container.querySelector("p code")?.textContent).toBe("implements");
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelectorAll("ol li")).toHaveLength(2);
    expect(container.querySelector("blockquote")?.textContent).toContain("Dica prática");
    expect(container.querySelector("pre code")?.textContent).toContain("interface Repo");
    expect(container.textContent).not.toContain("## Seção");
    expect(container.textContent).not.toContain("**interface**");
  });

  it("renderiza título após cerca órfã sem engolir o restante do Markdown", () => {
    const orphanChunk = [
      "U : T;",
      "type FirstArg<F> = F extends (arg: infer A, ...rest: never[]) => unknown ? A : never;",
      "```",
      "",
      "## Template Literal Types",
      "",
      "Compõem strings em nível de tipo.",
    ].join("\n");

    const { container } = render(<MarkdownView content={orphanChunk} />);
    expect(screen.getByRole("heading", { level: 4, name: "Template Literal Types" })).toBeDefined();
    expect(container.querySelector("pre code")?.textContent).toContain("FirstArg");
    expect(container.querySelector("pre code")?.textContent).not.toContain("Template Literal");
  });

  it("neutraliza links javascript: mantendo apenas o texto", () => {
    const { container } = render(
      <MarkdownView content="Clique [aqui](javascript:alert(1)) ou [docs](https://example.com)." />,
    );
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute("href")).toBe("https://example.com/");
    expect(container.textContent).toContain("aqui");
  });
});
