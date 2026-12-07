import type { PromptNodeConfig } from "./domain.ts";

export type TemplateToken =
  | { kind: "text"; offset: number; value: string }
  | { kind: "variable"; offset: number; raw: string; name: string };

const VARIABLE_RE = /\{\{\s*([a-zA-Z_][\w.-]*)\s*\}\}/g;

/** Divide o template em trechos de texto literal e marcadores dinâmicos `{{variavel}}`. */
export function tokenizeTemplate(template: string): TemplateToken[] {
  if (!template) return [];
  const tokens: TemplateToken[] = [];
  let last = 0;
  for (const match of template.matchAll(VARIABLE_RE)) {
    const start = match.index ?? 0;
    if (start > last)
      tokens.push({ kind: "text", offset: last, value: template.slice(last, start) });
    const [raw, name = ""] = match;
    tokens.push({ kind: "variable", offset: start, raw, name });
    last = start + raw.length;
  }
  if (last < template.length)
    tokens.push({ kind: "text", offset: last, value: template.slice(last) });
  return tokens;
}

/** Extrai nomes únicos de variáveis `{{variavel}}` na ordem em que aparecem no template. */
export function extractVariables(template: string): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const token of tokenizeTemplate(template)) {
    if (token.kind === "variable" && !seen.has(token.name)) {
      seen.add(token.name);
      names.push(token.name);
    }
  }
  return names;
}

/** Interpola `{{variavel}}` com segurança (ignora chaves do protótipo e mantém ausentes). */
export function interpolateTemplate(
  template: string,
  values: Readonly<Record<string, string>>,
): string {
  return tokenizeTemplate(template)
    .map((token) =>
      token.kind === "variable" && Object.hasOwn(values, token.name)
        ? values[token.name]
        : token.kind === "variable"
          ? token.raw
          : token.value,
    )
    .join("");
}

/** Resume o texto, tokens destacados e lista deduplicada de variáveis do nó Prompt. */
export function summarizePromptConfig(config?: Partial<PromptNodeConfig>) {
  const template = typeof config?.template === "string" ? config.template : "";
  const tokens = tokenizeTemplate(template);
  const detected = extractVariables(template);
  const declared = Array.isArray(config?.variables)
    ? config.variables
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
  const seen = new Set<string>();
  const variables: string[] = [];
  for (const name of [...detected, ...declared]) {
    if (!seen.has(name)) {
      seen.add(name);
      variables.push(name);
    }
  }
  return {
    template,
    hasTemplate: template.trim().length > 0,
    tokens,
    detected,
    variables,
  };
}
