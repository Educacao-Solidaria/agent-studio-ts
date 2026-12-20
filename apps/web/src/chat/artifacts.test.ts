import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../../../../src/types/domain.ts";
import { extractArtifacts, looksLikeRawCode } from "./artifacts.ts";

const msg = (id: string, role: ChatMessage["role"], content: string): ChatMessage => ({
  id,
  role,
  content,
  timestamp: 1_700_000_000_000,
});

describe("extractArtifacts", () => {
  it("extrai nomes vindos de title, info string ou primeira linha de comentário", () => {
    const messages = [
      msg(
        "a1",
        "assistant",
        [
          '```ts title="app.tsx"',
          "export const App = () => null;",
          "```",
          "",
          "```ts",
          "// calculadora.ts",
          "export function soma(a: number, b: number) {",
          "  return a + b;",
          "}",
          "```",
        ].join("\n"),
      ),
    ];

    const list = extractArtifacts(messages);
    expect(list).toHaveLength(2);
    expect(list[0]?.filename).toBe("app.tsx");
    expect(list[0]?.id).toBe("a1-code-0");
    expect(list[1]?.filename).toBe("calculadora.ts");
    expect(list[1]?.lineCount).toBe(4);
    expect(list[1]?.source).toBe("assistant");
  });

  it("gera nomes sequenciais e desambigua arquivos repetidos", () => {
    const messages = [
      msg(
        "a1",
        "assistant",
        [
          "```ts",
          "const a = 1;",
          "```",
          "```ts",
          "const b = 2;",
          "```",
          '```json file="resposta.json"',
          '{"ok":true}',
          "```",
        ].join("\n"),
      ),
      msg("a2", "assistant", ['```json file="resposta.json"', '{"ok":false}', "```"].join("\n")),
    ];

    const list = extractArtifacts(messages);
    expect(list.map((a) => a.filename)).toEqual([
      "codigo-1.ts",
      "codigo-2.ts",
      "resposta.json",
      "resposta-2.json",
    ]);
  });

  it("detecta código colado sem cercas pelo usuário e ignora prosa normal", () => {
    const raw = [
      "switch (opcao) {",
      "  case 1:",
      "    soma();",
      "    break;",
      "  default:",
      "    fechar();",
      "}",
    ].join("\n");

    expect(looksLikeRawCode(raw)).toBe(true);
    expect(looksLikeRawCode("Olá, quero saber o horário de atendimento.")).toBe(false);

    const list = extractArtifacts([
      msg("u1", "user", "Explique o horário da clínica por favor."),
      msg("u2", "user", raw),
    ]);
    expect(list).toHaveLength(1);
    expect(list[0]?.source).toBe("user");
    expect(list[0]?.filename).toBe("codigo-enviado-1.js");
  });
});
