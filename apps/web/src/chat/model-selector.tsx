import { useEffect, useState } from "react";
import { Icon } from "../components/icons.tsx";
import { Badge, type BadgeProps } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu.tsx";
import { cn } from "../lib/cn.ts";
import { DEFAULT_LOCALE, EMPTY, formatCurrency, formatTokens } from "../lib/format.ts";
import { loadPricing, type ModelPricing, type PricingTable } from "./model-pricing.ts";

export type ModelOption = {
  id: string;
  label: string;
  provider: string;
  pricing?: ModelPricing;
};

/** Catálogo canônico OpenRouter do ecossistema com preços base por token (atualizados via API). */
export const DEFAULT_MODELS: readonly ModelOption[] = [
  {
    id: "deepseek/deepseek-chat",
    label: "DeepSeek V3",
    provider: "DeepSeek",
    pricing: { prompt: 0.00000027, completion: 0.0000011, contextLength: 128_000 },
  },
  {
    id: "qwen/qwen-2.5-72b-instruct",
    label: "Qwen 2.5 72B",
    provider: "Qwen",
    pricing: { prompt: 0.00000035, completion: 0.0000004, contextLength: 32_768 },
  },
  {
    id: "meta-llama/llama-3.3-70b-instruct",
    label: "Llama 3 70B",
    provider: "Meta",
    pricing: { prompt: 0.00000012, completion: 0.0000003, contextLength: 131_072 },
  },
  {
    id: "deepseek/deepseek-r1",
    label: "DeepSeek R1",
    provider: "DeepSeek",
    pricing: { prompt: 0.00000055, completion: 0.00000219, contextLength: 128_000 },
  },
  {
    id: "anthropic/claude-3.5-sonnet",
    label: "Claude 3.5 Sonnet",
    provider: "Anthropic",
    pricing: { prompt: 0.000003, completion: 0.000015, contextLength: 200_000 },
  },
];

/** Formata preço por token na escala legível por 1M de tokens (ou "Grátis"). */
export function formatPerMillion(perToken: number, locale = DEFAULT_LOCALE): string {
  if (!Number.isFinite(perToken) || perToken < 0) return EMPTY;
  if (perToken === 0) return "Grátis";
  return `${formatCurrency(perToken * 1_000_000, "USD", locale)}/1M`;
}

/** Resumo compacto dos custos de entrada e saída por 1M de tokens. */
export function formatModelCost(pricing?: ModelPricing, locale = DEFAULT_LOCALE): string {
  if (!pricing) return "Preço sob consulta";
  if (pricing.prompt === 0 && pricing.completion === 0) return "Grátis";
  return `Ent. ${formatPerMillion(pricing.prompt, locale)} · Saí. ${formatPerMillion(pricing.completion, locale)}`;
}

/** Faixa de custo do modelo com variantes de contraste AA nos dois temas. */
export function pricingTier(
  pricing?: ModelPricing,
): { label: string; variant: BadgeProps["variant"] } | null {
  if (!pricing) return null;
  if (pricing.prompt === 0 && pricing.completion === 0) {
    return { label: "Grátis", variant: "success" };
  }
  const outPerMillion = pricing.completion * 1_000_000;
  if (outPerMillion <= 1.5) return { label: "Econômico", variant: "success" };
  if (outPerMillion <= 5) return { label: "Equilibrado", variant: "primary" };
  return { label: "Avançado", variant: "warning" };
}

/** Atualiza os preços do catálogo a partir da tabela ao vivo da OpenRouter. */
export function mergeModelPricing(
  base: readonly ModelOption[],
  table?: PricingTable,
): ModelOption[] {
  return base.map((m) => ({ ...m, pricing: table?.get(m.id) ?? m.pricing }));
}

export type ModelSelectorProps = {
  value: string;
  onChange: (modelId: string, pricing?: ModelPricing) => void;
  models?: readonly ModelOption[];
  load?: () => Promise<PricingTable>;
  disabled?: boolean;
  defaultOpen?: boolean;
  className?: string;
};

/**
 * Seletor dinâmico de modelos OpenRouter com badges de custo por token, janela de contexto,
 * navegação por teclado (Radix DropdownMenu) e atualização assíncrona de preços.
 */
export function ModelSelector({
  value,
  onChange,
  models = DEFAULT_MODELS,
  load = loadPricing,
  disabled = false,
  defaultOpen = false,
  className,
}: ModelSelectorProps) {
  const [table, setTable] = useState<PricingTable>();

  useEffect(() => {
    let live = true;
    load().then(
      (next) => live && setTable(next),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [load]);

  const catalog = mergeModelPricing(models, table);
  const current = catalog.find((m) => m.id === value) ?? {
    id: value,
    label: value,
    provider: "OpenRouter",
    pricing: table?.get(value),
  };
  const currentCost = current.pricing ? formatPerMillion(current.pricing.completion) : null;

  return (
    <DropdownMenu defaultOpen={defaultOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled}
          className={cn("max-w-full gap-1.5 px-2.5 text-xs", className)}
        >
          <Icon name="agent" size={14} className="shrink-0 text-muted-foreground" />
          <span className="sr-only">Modelo:</span>{" "}
          <span className="truncate font-medium">{current.label}</span>
          {currentCost && (
            <>
              {" "}
              <Badge variant="neutral" className="hidden sm:inline-flex">
                {currentCost}
              </Badge>
            </>
          )}
          <Icon name="expand" size={14} className="shrink-0 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="start"
        className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-88 max-w-[calc(100vw-2rem)] overflow-y-auto"
      >
        <DropdownMenuLabel>Modelos OpenRouter (custo por 1M tokens)</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {catalog.map((option) => {
          const selected = option.id === value;
          const tier = pricingTier(option.pricing);
          const ctx = option.pricing?.contextLength;
          return (
            <DropdownMenuItem
              key={option.id}
              role="menuitemradio"
              aria-checked={selected}
              onSelect={() => onChange(option.id, option.pricing)}
              className="flex flex-col items-stretch gap-1 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 font-medium">
                  {selected && <Icon name="success" size={14} className="shrink-0 text-primary" />}
                  <span className="truncate">{option.label}</span>
                </span>
                {tier && <Badge variant={tier.variant}>{tier.label}</Badge>}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                <code className="truncate font-mono text-muted-foreground">{option.id}</code>
                {ctx && (
                  <span className="text-muted-foreground tabular-nums">{formatTokens(ctx)}</span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Badge variant="neutral">{formatModelCost(option.pricing)}</Badge>
              </div>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
