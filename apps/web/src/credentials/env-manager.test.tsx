import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as download from "../lib/download.ts";
import { renderWithProviders } from "../test/render.tsx";
import {
  EnvManager,
  type EnvVar,
  formatDotEnv,
  isValidEnvKey,
  looksLikeSecret,
  parseDotEnv,
} from "./env-manager.tsx";

const SAMPLE: EnvVar[] = [
  { key: "GATEWAY_URL", value: "http://localhost:8080", secret: false },
  { key: "OPENROUTER_API_KEY", value: "sk-or-v1-0123456789abcdefghijkl", secret: true },
];

describe("env-vars", () => {
  it("valida chaves, detecta segredos, faz parse e formata .env", () => {
    expect(isValidEnvKey("GATEWAY_URL")).toBe(true);
    expect(isValidEnvKey("1INVALID")).toBe(false);
    expect(looksLikeSecret("OPENROUTER_API_KEY", "abc")).toBe(true);
    expect(looksLikeSecret("CUSTOM_VAR", "sk-or-v1-0123456789abcdefghijkl")).toBe(true);
    expect(looksLikeSecret("LOG_LEVEL", "info")).toBe(false);
    const parsed = parseDotEnv(
      '# Comentário\nexport GATEWAY_URL=http://localhost:8080 # inline\nPROMPT_PREFIX="Olá mundo"\nBAD-LINE=123\nAPI_TOKEN=tok-secreto',
    );
    expect(parsed.invalidLines).toEqual([4]);
    expect(parsed.entries.map((e) => [e.key, e.value, e.secret])).toEqual([
      ["GATEWAY_URL", "http://localhost:8080", false],
      ["PROMPT_PREFIX", "Olá mundo", false],
      ["API_TOKEN", "tok-secreto", true],
    ]);
    expect(formatDotEnv(parsed.entries)).toBe(
      'GATEWAY_URL=http://localhost:8080\nPROMPT_PREFIX="Olá mundo"\nAPI_TOKEN=[REDACTED]',
    );
    expect(formatDotEnv(parsed.entries, { redactSecrets: false })).toContain(
      "API_TOKEN=tok-secreto",
    );
  });
});

describe("EnvManager", () => {
  it("mascara segredos, revela/oculta e filtra na busca", async () => {
    const { user } = renderWithProviders(<EnvManager initialEntries={SAMPLE} />);
    expect(screen.getByText("http://localhost:8080")).toBeDefined();
    expect(screen.queryByText("sk-or-v1-0123456789abcdefghijkl")).toBeNull();
    expect(screen.getByText("••••••••")).toBeDefined();
    const reveal = screen.getByRole("button", { name: "Revelar OPENROUTER_API_KEY" });
    expect(reveal.getAttribute("aria-pressed")).toBe("false");
    await user.click(reveal);
    expect(screen.getByText("sk-or-v1-0123456789abcdefghijkl")).toBeDefined();
    await user.type(screen.getByLabelText("Buscar variável"), "gateway");
    expect(screen.getByText("GATEWAY_URL")).toBeDefined();
    expect(screen.queryByText("OPENROUTER_API_KEY")).toBeNull();
  });

  it("valida chave, adiciona, edita pelo teclado e remove variável", async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(
      <EnvManager initialEntries={SAMPLE} onChange={onChange} />,
    );
    await user.type(screen.getByLabelText("Chave"), "1BAD");
    await user.click(screen.getByRole("button", { name: "Adicionar" }));
    expect(screen.getByRole("alert").textContent).toContain("Nome inválido");
    await user.clear(screen.getByLabelText("Chave"));
    await user.type(screen.getByLabelText("Chave"), "LOG_LEVEL");
    await user.type(screen.getByLabelText("Valor"), "debug");
    await user.click(screen.getByRole("button", { name: "Adicionar" }));
    expect(screen.getByText("LOG_LEVEL")).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Editar LOG_LEVEL" }));
    const edit = screen.getByLabelText("Editar valor de LOG_LEVEL");
    await user.clear(edit);
    await user.type(edit, "warn{Enter}");
    expect(screen.getByText("warn")).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Remover LOG_LEVEL" }));
    expect(screen.queryByText("LOG_LEVEL")).toBeNull();
    expect(onChange).toHaveBeenCalled();
  });

  it("importa .env com aviso de linha inválida e exporta com/sem redação", async () => {
    const spy = vi.spyOn(download, "downloadFile").mockImplementation(() => {});
    const { user } = renderWithProviders(<EnvManager initialEntries={SAMPLE} />);
    await user.click(screen.getByRole("button", { name: "Importar .env" }));
    await user.type(
      screen.getByLabelText("Cole o conteúdo do arquivo .env"),
      "CACHE_TTL=300\nINVALID-KEY=1",
    );
    await user.click(screen.getByRole("button", { name: "Aplicar .env" }));
    expect(screen.getByRole("alert").textContent).toContain("2");
    expect(
      within(screen.getByRole("list", { name: "Lista de variáveis de ambiente" })).getByText(
        "CACHE_TTL",
      ),
    ).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Exportar .env" }));
    expect(spy).toHaveBeenLastCalledWith(
      expect.stringMatching(/^agent-studio-env-\d{4}-\d{2}-\d{2}\.env$/),
      expect.stringContaining("OPENROUTER_API_KEY=[REDACTED]"),
      "text/plain",
    );
    await user.click(screen.getByLabelText("Ocultar segredos ao exportar"));
    await user.click(screen.getByRole("button", { name: "Exportar .env" }));
    expect(spy).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.stringContaining("OPENROUTER_API_KEY=sk-or-v1-0123456789abcdefghijkl"),
      "text/plain",
    );
    spy.mockRestore();
  });
});
