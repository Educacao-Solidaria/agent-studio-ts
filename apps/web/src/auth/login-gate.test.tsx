import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import {
  AUTH_SESSION_KEY,
  constantTimeEqual,
  parseAuthConfig,
  sha256Hex,
  verifyCredentials,
} from "./auth-gate.ts";
import { LoginGate } from "./login-gate.tsx";

function createMemoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

afterEach(() => {
  cleanup();
});

describe("auth-gate", () => {
  it("desativa quando não há hash SHA-256 válido", () => {
    expect(parseAuthConfig({})).toEqual({
      enabled: false,
      username: "admin",
      passwordHash: "",
    });
    expect(parseAuthConfig({ VITE_STUDIO_AUTH_HASH: "curto" }).enabled).toBe(false);
  });

  it("ativa com hash SHA-256 válido e faz trim do usuário", async () => {
    const hash = await sha256Hex("segredo-123");
    const cfg = parseAuthConfig({
      VITE_STUDIO_AUTH_USER: "  operador  ",
      VITE_STUDIO_AUTH_HASH: hash.toUpperCase(),
    });
    expect(cfg).toEqual({
      enabled: true,
      username: "operador",
      passwordHash: hash,
    });
  });

  it("compara hashes sem diferenciar maiúsculas e rejeita divergências", () => {
    expect(constantTimeEqual("AbCd", "abcd")).toBe(true);
    expect(constantTimeEqual("abcd", "abce")).toBe(false);
    expect(constantTimeEqual("abc", "abcd")).toBe(false);
  });

  it("valida usuário e senha contra o hash configurado", async () => {
    const hash = await sha256Hex("minha-senha");
    const cfg = parseAuthConfig({
      VITE_STUDIO_AUTH_USER: "admin",
      VITE_STUDIO_AUTH_HASH: hash,
    });
    expect(await verifyCredentials("admin", "minha-senha", cfg)).toBe(true);
    expect(await verifyCredentials("admin", "errada", cfg)).toBe(false);
    expect(await verifyCredentials("outro", "minha-senha", cfg)).toBe(false);
  });
});

describe("LoginGate", () => {
  it("renderiza o conteúdo diretamente quando desativado", () => {
    const cfg = parseAuthConfig({});
    render(
      <LoginGate config={cfg} storage={createMemoryStorage()}>
        {({ enabled }) => <div>aberto:{String(enabled)}</div>}
      </LoginGate>,
    );
    expect(screen.getByText("aberto:false")).toBeTruthy();
  });

  it("bloqueia acesso, exibe erro na senha errada, autentica e permite sair", async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorage();
    const hash = await sha256Hex("senha-correta");
    const cfg = parseAuthConfig({
      VITE_STUDIO_AUTH_USER: "admin",
      VITE_STUDIO_AUTH_HASH: hash,
    });

    render(
      <LoginGate config={cfg} storage={storage}>
        {({ username, logout }) => (
          <div>
            <span>painel:{username}</span>
            <button type="button" onClick={logout}>
              Sair
            </button>
          </div>
        )}
      </LoginGate>,
    );

    expect(screen.getByRole("heading", { name: "Agent Studio" })).toBeTruthy();
    expect(screen.queryByText("painel:admin")).toBeNull();

    await user.type(screen.getByLabelText("Senha"), "errada");
    await user.click(screen.getByRole("button", { name: "Entrar" }));
    expect((await screen.findByRole("alert")).textContent).toContain("inválidos");
    expect(storage.getItem(AUTH_SESSION_KEY)).toBeNull();

    await user.clear(screen.getByLabelText("Senha"));
    await user.type(screen.getByLabelText("Senha"), "senha-correta");
    await user.click(screen.getByRole("button", { name: "Entrar" }));

    await waitFor(() => {
      expect(screen.getByText("painel:admin")).toBeTruthy();
    });
    expect(storage.getItem(AUTH_SESSION_KEY)).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Sair" }));
    expect(screen.getByRole("button", { name: "Entrar" })).toBeTruthy();
    expect(storage.getItem(AUTH_SESSION_KEY)).toBeNull();
  });
});
