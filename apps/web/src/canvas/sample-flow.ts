import type { StudioEdge, StudioNode } from "./domain.ts";

/**
 * Fluxo de exemplo pré-configurado com o qual o Agent Studio abre, demonstrando
 * o pipeline completo: Prompt -> Cache semântico + RAG híbrido -> Gateway (OpenRouter) -> Avaliação.
 */
export const sampleNodes: StudioNode[] = [
  {
    id: "prompt",
    type: "prompt",
    position: { x: 0, y: 80 },
    state: "success",
    data: {
      template:
        "Responda de forma clara, objetiva e em português à pergunta do usuário usando o contexto recuperado:\n\n{{pergunta}}",
      variables: ["pergunta"],
    },
  },
  {
    id: "cache",
    type: "cache",
    position: { x: 280, y: 0 },
    state: "success",
    data: {
      similarityThreshold: 0.85,
      maxEntries: 5000,
      ttlSeconds: 3600,
      evictPolicy: "lru",
      bypass: false,
    },
  },
  {
    id: "rag",
    type: "rag",
    position: { x: 280, y: 160 },
    state: "success",
    data: {
      collectionName: "educacao-solidaria",
      topK: 5,
      minScore: 0.5,
      searchMode: "hybrid",
      rrfK: 60,
      rerank: true,
    },
  },
  {
    id: "gateway",
    type: "gateway",
    position: { x: 560, y: 80 },
    state: "running",
    data: {
      model: "~openai/gpt-luna-latest",
      fallbackModels: ["~anthropic/claude-haiku-latest", "~deepseek/deepseek-flash-latest"],
      temperature: 0.7,
      maxTokens: 1024,
      stream: true,
      systemPrompt:
        "Você é o assistente técnico do ecossistema Educação Solidária. Explique com clareza em português e cite trechos do contexto quando disponíveis.",
    },
  },
  {
    id: "eval",
    type: "eval",
    position: { x: 840, y: 80 },
    state: "queued",
    data: {
      metrics: ["faithfulness", "relevance"],
      minPassScore: 0.8,
      alertOnFailure: true,
    },
  },
];

/** Portas pelos ids de NODE_PORTS: o RAG entra no contexto do gateway, o cache no prompt. */
const link = (source: string, sourceHandle: string, target: string, targetHandle: string) => ({
  id: `${source}-${target}`,
  source,
  sourceHandle,
  target,
  targetHandle,
});

export const sampleEdges: StudioEdge[] = [
  link("prompt", "prompt", "cache", "query"),
  link("prompt", "prompt", "rag", "query"),
  link("cache", "response", "gateway", "prompt"),
  link("rag", "context", "gateway", "context"),
  link("gateway", "completion", "eval", "response"),
];
