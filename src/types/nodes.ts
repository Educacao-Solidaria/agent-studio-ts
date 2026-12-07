/**
 * Configurações especializadas para os nós do ecossistema Agent Studio.
 */

export interface GatewayNodeConfig {
  model: string;
  temperature: number;
  maxTokens?: number;
  topP?: number;
  fallbackModels: string[];
  stream: boolean;
  systemPrompt?: string;
  timeoutMs: number;
  apiKeyRef?: string;
}

export interface CacheNodeConfig {
  similarityThreshold: number;
  maxEntries: number;
  ttlSeconds: number;
  evictPolicy: 'lru' | 'lfu' | 'fifo';
  bypass?: boolean;
}

export interface RagNodeConfig {
  collectionName: string;
  collections?: string[];
  topK: number;
  minScore: number;
  searchMode: 'dense' | 'sparse' | 'hybrid';
  rrfK?: number;
  rerank: boolean;
  rerankTopN?: number;
}

export interface PromptNodeConfig {
  template: string;
  variables: string[];
}

export type EvalMetricKey = 'faithfulness' | 'relevance' | 'latency' | 'accuracy' | 'cost';

export interface EvalNodeConfig {
  metrics: EvalMetricKey[];
  minPassScore: number;
  alertOnFailure: boolean;
}
