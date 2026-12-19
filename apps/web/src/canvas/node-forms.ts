import type {
  CacheNodeConfig,
  EvalNodeConfig,
  GatewayNodeConfig,
  PromptNodeConfig,
  RagNodeConfig,
} from "./domain.ts";

/**
 * Campo do formulário. `key` é chave da config do contrato do Luan (typo não compila); os limites
 * repetem os de `src/validation/schemas.ts`, e o node-forms.test confere os dois lados.
 */
export type Field<C = Record<string, unknown>> = {
  key: Extract<keyof C, string>;
  label: string;
  hint?: string;
  required?: boolean;
} & (
  | { kind: "text" | "textarea" | "template" | "list" }
  | { kind: "checkbox"; default: boolean }
  | { kind: "number"; min?: number; max?: number; step?: number }
  | { kind: "select" | "options"; options: Record<string, string> }
);

/** Rascunho do formulário: texto cru dos inputs, marcado/desmarcado e opções escolhidas. */
export type Draft = Record<string, string | boolean | string[]>;

const EVICT = { lru: "LRU", lfu: "LFU", fifo: "FIFO" };
const SEARCH = { dense: "Densa", sparse: "Esparsa", hybrid: "Híbrida" };
const KPIS = {
  faithfulness: "Fidelidade",
  relevance: "Relevância",
  latency: "Latência",
  accuracy: "Acurácia",
  cost: "Custo",
};

const NODE_DESCRIPTIONS: Record<string, string> = {
  prompt:
    "Monta o texto final enviado ao agente, combinando instruções fixas com variáveis dinâmicas no formato {{nome}}.",
  cache:
    "Evita chamadas repetidas ao LLM (Semantic Cache em Rust): compara o significado da pergunta em memória via vetores SIMD para responder em milissegundos e reduzir custos.",
  rag: "Busca trechos relevantes na sua base de conhecimento (PostgreSQL + pgvector) antes de responder, reduzindo alucinações e trazendo contexto factual.",
  gateway:
    "Proxy de alta concorrência (Go) que conecta o fluxo aos modelos da OpenRouter, controlando criatividade, tamanho, fallback automático e streaming SSE.",
  eval: "Verifica automaticamente a qualidade da resposta gerada após o LLM, medindo métricas de negócio e disparando alertas se a nota cair.",
};

const FORM_BY_TYPE = {
  gateway: [
    {
      key: "model",
      label: "Modelo",
      hint: "ID ou alias -latest na OpenRouter (ex.: ~openai/gpt-luna-latest, ~anthropic/claude-haiku-latest, qwen/qwen4-35b-a3b).",
      kind: "text",
      required: true,
    },
    {
      key: "temperature",
      label: "Temperatura",
      hint: "Controla a aleatoriedade (0–2): 0 = respostas factuais/determinísticas, 0.7 = equilibrado, >1 = mais criativo.",
      kind: "number",
      min: 0,
      max: 2,
    },
    {
      key: "maxTokens",
      label: "Máximo de tokens",
      hint: "Limite máximo de tokens gerados na resposta. Controla custo direto e evita textos longos demais.",
      kind: "number",
      min: 1,
      step: 1,
    },
    {
      key: "topP",
      label: "Top-p",
      hint: "Nucleus sampling (0–1): considera apenas os tokens cuja probabilidade acumulada soma até p. Alternativa à temperatura (evite alterar os dois juntos).",
      kind: "number",
      min: 0,
      max: 1,
    },
    {
      key: "fallbackModels",
      label: "Modelos de reserva (separados por vírgula)",
      hint: "Lista acionada automaticamente em cascata se o modelo principal falhar, expirar ou sofrer rate limit (429/5xx).",
      kind: "list",
    },
    {
      key: "stream",
      label: "Resposta em streaming",
      hint: "Envia os tokens progressivamente via SSE conforme são gerados, reduzindo o tempo até o primeiro token percebido (TTFT).",
      kind: "checkbox",
      default: true,
    },
    {
      key: "systemPrompt",
      label: "Prompt de sistema",
      hint: "Instrução global de maior prioridade que define papel, tom, idioma e regras/limites do agente.",
      kind: "textarea",
    },
    {
      key: "timeoutMs",
      label: "Tempo limite (ms)",
      hint: "Prazo máximo em milissegundos antes de cancelar a chamada ao provedor (ex.: 30000 = 30 s).",
      kind: "number",
      min: 1,
    },
    {
      key: "apiKeyRef",
      label: "Chave de API (referência)",
      hint: "Apenas o nome de referência no cofre (ex.: cofre/openrouter). Nunca cole uma chave sk- bruta; vazio usa a chave protegida no servidor.",
      kind: "text",
    },
  ] satisfies Field<GatewayNodeConfig>[],
  cache: [
    {
      key: "similarityThreshold",
      label: "Limiar de similaridade",
      hint: "Corte de cosseno (0–1) para considerar duas perguntas equivalentes. 0.85 equilibra economia e precisão; ≥0.92 é mais estrito (menos falsos positivos).",
      kind: "number",
      min: 0,
      max: 1,
    },
    {
      key: "maxEntries",
      label: "Máximo de entradas",
      hint: "Quantidade máxima de respostas mantidas em memória antes de descartar itens pela política escolhida.",
      kind: "number",
      min: 1,
      step: 1,
    },
    {
      key: "ttlSeconds",
      label: "Validade (s)",
      hint: "Tempo de vida (TTL) de cada entrada em segundos (ex.: 3600 = 1 h). Use 0 para não expirar por tempo.",
      kind: "number",
      min: 0,
      step: 1,
    },
    {
      key: "evictPolicy",
      label: "Política de descarte",
      hint: "Regra aplicada quando o cache enche: LRU remove a menos recentemente usada; LFU a menos frequente; FIFO a mais antiga.",
      kind: "select",
      options: EVICT,
    },
    {
      key: "bypass",
      label: "Ignorar cache (bypass)",
      hint: "Quando marcado, força consulta direta ao LLM sem ler/gravar cache — útil para testes, debug e benchmarks.",
      kind: "checkbox",
      default: false,
    },
  ] satisfies Field<CacheNodeConfig>[],
  rag: [
    {
      key: "collectionName",
      label: "Coleção",
      hint: "Nome lógico da base/índice de documentos consultada por este nó no PostgreSQL/pgvector.",
      kind: "text",
      required: true,
    },
    {
      key: "collections",
      label: "Coleções adicionais (separadas por vírgula)",
      hint: "Outras coleções pesquisadas em paralelo junto à coleção principal para combinar fontes.",
      kind: "list",
    },
    {
      key: "topK",
      label: "Top-k",
      hint: "Quantos trechos (chunks) mais relevantes são enviados como contexto ao modelo (1–100). Valores altos aumentam contexto e custo de tokens.",
      kind: "number",
      min: 1,
      max: 100,
      step: 1,
    },
    {
      key: "minScore",
      label: "Score mínimo",
      hint: "Nota mínima de relevância (0–1) para aceitar um trecho. Filtra ruído quando a base não tem boa resposta.",
      kind: "number",
      min: 0,
      max: 1,
    },
    {
      key: "searchMode",
      label: "Modo de busca",
      hint: "Híbrida combina significado (Densa/pgvector) + palavras exatas (Esparsa/tsvector). Use Densa para sinônimos e Esparsa para códigos/termos literais.",
      kind: "select",
      options: SEARCH,
    },
    {
      key: "rrfK",
      label: "Constante RRF (k)",
      hint: "Fator de suavização da fusão Reciprocal Rank Fusion: score = Σ 1/(k + rank). O padrão 60 evita que um único ranking domine o resultado.",
      kind: "number",
      min: 1,
      step: 1,
    },
    {
      key: "rerank",
      label: "Reordenar resultados (rerank)",
      hint: "Aplica uma segunda passada de pontuação semântica mais precisa sobre os candidatos antes de enviar ao LLM.",
      kind: "checkbox",
      default: true,
    },
    {
      key: "rerankTopN",
      label: "Top-N do rerank",
      hint: "Quantidade final de trechos mantidos após o rerank (deve ser menor ou igual ao Top-k).",
      kind: "number",
      min: 1,
      step: 1,
    },
  ] satisfies Field<RagNodeConfig>[],
  prompt: [
    {
      key: "template",
      label: "Template",
      hint: "Molde da mensagem do usuário. Use chaves duplas como {{pergunta}} para injetar valores dinâmicos antes da execução.",
      kind: "template",
      required: true,
    },
    {
      key: "variables",
      label: "Variáveis (separadas por vírgula)",
      hint: "Nomes esperados pelo template (sincronizados automaticamente). Validam se nenhum dado obrigatório ficou faltando.",
      kind: "list",
    },
  ] satisfies Field<PromptNodeConfig>[],
  eval: [
    {
      key: "metrics",
      label: "Métricas",
      hint: "Dimensões medidas após gerar a resposta: Fidelidade (aderência ao RAG), Relevância, Latência, Acurácia e Custo.",
      kind: "options",
      required: true,
      options: KPIS,
    },
    {
      key: "minPassScore",
      label: "Nota mínima",
      hint: "Pontuação mínima (0–1) exigida para aprovar a resposta no gate de qualidade (ex.: 0.80).",
      kind: "number",
      min: 0,
      max: 1,
    },
    {
      key: "alertOnFailure",
      label: "Alertar quando falhar",
      hint: "Registra e dispara alerta de SLA/qualidade quando qualquer métrica ficar abaixo da nota mínima.",
      kind: "checkbox",
      default: true,
    },
  ] satisfies Field<EvalNodeConfig>[],
};

/** Resumo do papel de cada tipo de nó exibido no topo do painel lateral. */
export function nodeDescriptionFor(type: string): string | undefined {
  return Object.hasOwn(NODE_DESCRIPTIONS, type) ? NODE_DESCRIPTIONS[type] : undefined;
}

/** Campos do tipo de nó; tipo sem config no contrato (ex.: `custom`) não tem formulário. */
export function formFor(type: string): Field[] {
  return Object.hasOwn(FORM_BY_TYPE, type)
    ? (FORM_BY_TYPE[type as keyof typeof FORM_BY_TYPE] as Field[])
    : [];
}

/** Config → rascunho. Booleano ausente vale o default do schema (o checkbox não tem "vazio"). */
export function toDraft(config: Record<string, unknown>, fields: Field[]): Draft {
  return Object.fromEntries(
    fields.map((field) => {
      const value = config[field.key];
      if (field.kind === "checkbox")
        return [field.key, typeof value === "boolean" ? value : field.default];
      if (field.kind === "options")
        return [field.key, Array.isArray(value) ? value.map(String) : []];
      if (field.kind === "list") return [field.key, Array.isArray(value) ? value.join(", ") : ""];
      return [field.key, String(value ?? "")];
    }),
  );
}

/** Rascunho → config. Campo opcional vazio sai como `undefined`, e o schema aplica o default. */
export function fromDraft(draft: Draft, fields: Field[]): Record<string, unknown> {
  return Object.fromEntries(
    fields.map((field) => {
      const value = draft[field.key];
      if (typeof value !== "string") return [field.key, value];
      if (field.kind === "list") {
        return [
          field.key,
          value
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean),
        ];
      }
      // Só o vazio de verdade: "  " passa no `required` e no min(1) do schema, e fica como está.
      if (value === "") return [field.key, undefined];
      return [field.key, field.kind === "number" ? Number(value) : value];
    }),
  );
}
