import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../test/render.tsx";
import type { PricingTable } from "./model-pricing.ts";
import {
  DEFAULT_MODELS,
  formatModelCost,
  formatPerMillion,
  ModelSelector,
  pricingTier,
} from "./model-selector.tsx";

describe("ModelSelector", () => {
  it("exibe DeepSeek V3, Qwen 2.5 e Llama 3 com badges de custo e seleciona por clique", async () => {
    const onChange = vi.fn();
    const load = vi.fn().mockResolvedValue(new Map());
    const { user } = renderWithProviders(
      <ModelSelector value="deepseek/deepseek-chat" onChange={onChange} load={load} />,
    );

    const trigger = screen.getByRole("button", { name: /Modelo: DeepSeek V3/ });
    await user.click(trigger);

    expect(screen.getByRole("menu")).toBeDefined();
    for (const label of ["DeepSeek V3", "Qwen 2.5 72B", "Llama 3 70B", "Claude 3.5 Sonnet"]) {
      expect(screen.getByRole("menuitemradio", { name: new RegExp(label) })).toBeDefined();
    }
    const active = screen.getByRole("menuitemradio", { name: /DeepSeek V3/ });
    expect(active.getAttribute("aria-checked")).toBe("true");
    expect(screen.getAllByText("Econômico").length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText("Avançado")).toBeDefined();

    await user.click(screen.getByRole("menuitemradio", { name: /Qwen 2.5 72B/ }));
    expect(onChange).toHaveBeenCalledWith("qwen/qwen-2.5-72b-instruct", DEFAULT_MODELS[1]?.pricing);
  });

  it("atualiza preços dinamicamente via API da OpenRouter e suporta navegação por teclado", async () => {
    const liveTable: PricingTable = new Map([
      ["meta-llama/llama-3.3-70b-instruct", { prompt: 0, completion: 0, contextLength: 131_072 }],
    ]);
    const onChange = vi.fn();
    const { user } = renderWithProviders(
      <ModelSelector
        value="deepseek/deepseek-chat"
        onChange={onChange}
        load={() => Promise.resolve(liveTable)}
      />,
    );

    await user.tab();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByText("Grátis").length).toBeGreaterThanOrEqual(2));

    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(onChange).toHaveBeenCalledWith(
      "meta-llama/llama-3.3-70b-instruct",
      liveTable.get("meta-llama/llama-3.3-70b-instruct"),
    );
  });

  it("formata preços por 1M tokens e mantém fallback para modelo desconhecido ou erro de rede", async () => {
    const { user } = renderWithProviders(
      <ModelSelector
        value="custom/modelo-local"
        onChange={() => {}}
        load={() => Promise.reject(new Error("offline"))}
      />,
    );
    expect(screen.getByRole("button", { name: /custom\/modelo-local/ })).toBeDefined();
    await user.click(screen.getByRole("button", { name: /custom\/modelo-local/ }));
    expect(screen.getByRole("menuitemradio", { name: /DeepSeek V3/ })).toBeDefined();

    expect(formatPerMillion(0)).toBe("Grátis");
    expect(formatPerMillion(-1)).toBe("—");
    expect(formatModelCost(undefined)).toBe("Preço sob consulta");
    expect(formatModelCost({ prompt: 0, completion: 0 })).toBe("Grátis");
    expect(pricingTier({ prompt: 0, completion: 0 })).toEqual({
      label: "Grátis",
      variant: "success",
    });
    expect(pricingTier({ prompt: 0.000001, completion: 0.000003 })).toEqual({
      label: "Equilibrado",
      variant: "primary",
    });
  });
});
