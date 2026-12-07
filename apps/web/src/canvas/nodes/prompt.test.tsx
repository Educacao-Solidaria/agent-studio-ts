import { screen, within } from "@testing-library/react";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { NodeStateMachine } from "../../../../../src/state/stateMachine.ts";
import { renderFlowInstance } from "../../test/flow.tsx";
import type { StudioNode } from "../domain.ts";
import { nodeTypes } from "../node-types.ts";
import {
  extractVariables,
  interpolateTemplate,
  summarizePromptConfig,
  tokenizeTemplate,
} from "../prompt-template.ts";
import { StudioCanvas } from "../studio-canvas.tsx";
import { PromptNode } from "./prompt.tsx";

const inner = (component: unknown) => (component as { type?: unknown }).type;
const promptNode = (data: Record<string, unknown>, id = "prompt"): StudioNode => ({
  id,
  type: "prompt",
  position: { x: 0, y: 0 },
  state: "idle",
  data,
});

describe("prompt-template", () => {
  it("tokeniza, extrai variáveis únicas na ordem e interpola com segurança", () => {
    const tpl = "Oi {{ nome }}, use {{contexto}} e {{ nome }} ({{constructor}}).";
    expect(tokenizeTemplate(tpl)).toEqual([
      { kind: "text", offset: 0, value: "Oi " },
      { kind: "variable", offset: 3, raw: "{{ nome }}", name: "nome" },
      { kind: "text", offset: 13, value: ", use " },
      { kind: "variable", offset: 19, raw: "{{contexto}}", name: "contexto" },
      { kind: "text", offset: 31, value: " e " },
      { kind: "variable", offset: 34, raw: "{{ nome }}", name: "nome" },
      { kind: "text", offset: 44, value: " (" },
      { kind: "variable", offset: 46, raw: "{{constructor}}", name: "constructor" },
      { kind: "text", offset: 61, value: ")." },
    ]);
    expect(extractVariables(tpl)).toEqual(["nome", "contexto", "constructor"]);
    expect(interpolateTemplate(tpl, { nome: "Ana" })).toBe(
      "Oi Ana, use {{contexto}} e Ana ({{constructor}}).",
    );
  });

  it("resume template vazio e combina variáveis detectadas e declaradas", () => {
    expect(summarizePromptConfig({})).toMatchObject({
      hasTemplate: false,
      tokens: [],
      detected: [],
      variables: [],
    });
    expect(
      summarizePromptConfig({
        template: "Pergunta: {{pergunta}}",
        variables: ["pergunta", "idioma", " "],
      }).variables,
    ).toEqual(["pergunta", "idioma"]);
  });
});

describe("PromptNode e editor com destaque de sintaxe", () => {
  it("é registrado automaticamente em nodeTypes com memo", () => {
    expect(inner(nodeTypes.prompt)).toBe(PromptNode);
  });

  it("destaca variáveis no editor, sincroniza no painel, atualiza o nó e reage à máquina", async () => {
    const machine = new NodeStateMachine();
    const { user } = renderFlowInstance(
      <StudioCanvas initialNodes={[promptNode({})]} execution={machine} />,
    );
    const node = screen.getByTestId("rf__node-prompt");
    const card = within(node);
    expect(card.getByText("Template vazio")).toBeDefined();
    expect(card.getByText("Sem variáveis")).toBeDefined();

    act(() => node.focus());
    await user.keyboard("{Enter}");
    const drawer = within(screen.getByRole("complementary", { name: "Prompt" }));
    const editor = drawer.getByLabelText("Template");
    // userEvent interpreta `{{` como escape de `{` (mas `}` sem `{` aberto é literal).
    await user.type(editor, "Resuma {{{{tema}} em {{{{idioma}}");

    // Backdrop de realce inline (<mark>) + chips de detecção + botão Sincronizar.
    const container = drawer.getByRole("textbox", { name: "Template" }).parentElement;
    const marks = [...(container?.querySelectorAll("mark") ?? [])];
    expect(marks.map((m) => m.textContent)).toEqual(["{{tema}}", "{{idioma}}"]);
    expect(drawer.getAllByText("{{tema}}")).toHaveLength(2);
    expect(drawer.getAllByText("{{idioma}}")).toHaveLength(2);

    await user.click(drawer.getByRole("button", { name: "Sincronizar" }));
    expect(drawer.getByLabelText("Variáveis (separadas por vírgula)")).toHaveProperty(
      "value",
      "tema, idioma",
    );
    await user.click(drawer.getByRole("button", { name: "Salvar" }));

    expect(card.getAllByText("{{tema}}").length).toBeGreaterThanOrEqual(2);
    expect(card.getAllByText("{{idioma}}").length).toBeGreaterThanOrEqual(2);

    act(() => void machine.transition("prompt", "running"));
    expect(card.getByText("Executando")).toBeDefined();
    act(() => void machine.transition("prompt", "error", "Template inválido"));
    expect(card.getByText("Erro")).toBeDefined();
    expect(card.getByText("Template inválido")).toBeDefined();
    expect(node.firstElementChild?.classList.contains("border-danger")).toBe(true);
  });
});
